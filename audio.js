(function (root) {
  'use strict';

  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.masterGain = null;
      this.compressor = null;
      this.mediaDest = null;
      this.keepAliveSource = null;
      this.videoSlots = new Map(); // key -> { el, src, gain }

      this.buffer = null;
      this.fileName = '';
      this.trimStart = 0;
      this.trimEnd = 0;

      this.mode = 'square'; // 'sample' | 'square' | 'none'
      this.slicePlayMode = 'auto'; // 'auto' | 'exact'
      this.volume = 0.75;

      this.activeVoices = [];
      this.maxPolyphony = 6;
      this.lastPlayTime = 0;
      this.previewSource = null;
      this.sweepNode = null;
    }

    _issue(code, err) {
      if (this.onIssue) this.onIssue(code, err);
    }

    ensureContext() {
      if (typeof navigator !== 'undefined' && navigator.audioSession) {
        try {
          navigator.audioSession.type = 'playback';
        } catch (_) {
          // ignore
        }
      }
      if (!this.ctx) {
        const AudioCtx = root.AudioContext || root.webkitAudioContext;
        this.ctx = new AudioCtx();

        this.compressor = this.ctx.createDynamicsCompressor();
        this.compressor.threshold.value = -12;
        this.compressor.knee.value = 18;
        this.compressor.ratio.value = 8;
        this.compressor.attack.value = 0.002;
        this.compressor.release.value = 0.08;

        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.volume;

        this.compressor.connect(this.masterGain);
        this.masterGain.connect(this.ctx.destination);

        this.mediaDest = this.ctx.createMediaStreamDestination();
        this.masterGain.connect(this.mediaDest);
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch((err) => this._issue('audio-resume-failed', err));
      }
      this._attachPendingVideos();
      return this.ctx;
    }

    /**
     * iOS Safari 対策：クリック等のユーザージェスチャー内で同期的に AudioContext をアンロックする
     */
    unlockSync() {
      const ctx = this.ensureContext();
      if (ctx.state !== 'running') {
        try {
          const buf = ctx.createBuffer(1, 1, ctx.sampleRate || 48000);
          const src = ctx.createBufferSource();
          src.buffer = buf;
          src.connect(ctx.destination);
          src.start(0);
        } catch (_) {
          // ignore
        }
        ctx.resume().catch((err) => this._issue('audio-resume-failed', err));
      }
      return ctx;
    }

    async ensureRunning() {
      const ctx = this.ensureContext();
      if (ctx.state === 'suspended') {
        try {
          await Promise.race([
            ctx.resume(),
            new Promise((resolve) => setTimeout(resolve, 1500)),
          ]);
        } catch (_) {
          // ignore
        }
      }
      return ctx;
    }

    connectVideoElement(videoEl, key = 'main') {
      this.disconnectVideoElement(key);
      if (!videoEl) return;
      this.videoSlots.set(key, { el: videoEl, src: null, gain: null });
      if (this.ctx) {
        this._attachPendingVideos();
      }
    }

    _attachPendingVideos() {
      if (!this.ctx) return;
      for (const [, slot] of this.videoSlots.entries()) {
        if (!slot.el || slot.src) continue;
        try {
          const src = this.ctx.createMediaElementSource(slot.el);
          const gain = this.ctx.createGain();
          gain.gain.value = 1.0;
          src.connect(gain);
          gain.connect(this.masterGain);
          slot.src = src;
          slot.gain = gain;
        } catch (err) {
          console.warn('Video audio routing skipped:', err);
          this._issue('audio-routing-failed', err);
        }
      }
    }

    disconnectVideoElement(key = 'main') {
      const slot = this.videoSlots.get(key);
      if (!slot) return;
      if (slot.src) {
        try {
          slot.src.disconnect();
        } catch (_) {
          // ignore
        }
      }
      if (slot.gain) {
        try {
          slot.gain.disconnect();
        } catch (_) {
          // ignore
        }
      }
      this.videoSlots.delete(key);
    }

    setVolume(vol) {
      this.volume = Math.max(0, Math.min(1, vol));
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.01);
      }
    }

    setMode(mode) {
      this.mode = mode;
    }

    setSlicePlayMode(slicePlayMode) {
      this.slicePlayMode = slicePlayMode;
    }

    getTrimDuration() {
      if (!this.buffer) return 0;
      return Math.max(0.05, this.trimEnd - this.trimStart);
    }

    hasSample() {
      return Boolean(this.buffer);
    }

    async loadAudioFile(file) {
      const ctx = this.ensureContext();
      const arrayBuffer = await file.arrayBuffer();
      const decoded = await root.VideoExporter.decodeAudioFile(ctx, arrayBuffer);
      this.buffer = decoded;
      this.fileName = file.name;
      this.trimStart = 0;
      this.trimEnd = decoded.duration;
      return {
        duration: decoded.duration,
        sampleRate: decoded.sampleRate,
        channels: decoded.numberOfChannels,
        name: file.name,
      };
    }

    clearSample() {
      this.stopAll();
      this.buffer = null;
      this.fileName = '';
      this.trimStart = 0;
      this.trimEnd = 0;
      if (this.mode === 'sample') {
        this.mode = 'square';
      }
    }

    setTrim(startSec, endSec) {
      if (!this.buffer) return;
      const dur = this.buffer.duration;
      const s = Math.max(0, Math.min(dur - 0.05, startSec));
      const e = Math.max(s + 0.05, Math.min(dur, endSec));
      this.trimStart = s;
      this.trimEnd = e;
    }

    /**
     * 録画用の Audio MediaStream を返す。
     * iOS Safari の無音トラック最適化バグ対策として 0 ゲインの OscillatorNode でストリームをアクティブ維持する。
     */
    startRecordingStream() {
      const ctx = this.ensureContext();
      if (!this.keepAliveSource) {
        const silentGain = ctx.createGain();
        // -94dB（聴感上は完全無音、WebKit の無音トラック自動破棄バグを回避する非ゼロ信号）
        silentGain.gain.value = 0.00002;
        const src = ctx.createOscillator();
        src.frequency.value = 20;
        src.connect(silentGain);
        silentGain.connect(this.mediaDest);
        src.start();
        this.keepAliveSource = { src, silentGain };
      }
      return this.mediaDest.stream;
    }

    stopRecordingStream() {
      if (this.keepAliveSource) {
        try {
          this.keepAliveSource.src.stop();
          this.keepAliveSource.src.disconnect();
          this.keepAliveSource.silentGain.disconnect();
        } catch (_) {
          // ignore
        }
        this.keepAliveSource = null;
      }
    }

    stopAll() {
      for (const v of this.activeVoices) {
        try {
          v.stop();
        } catch (_) {
          // ignore
        }
      }
      this.activeVoices = [];
      this.stopSweep();
      this.stopPreview();
    }

    stopSweep() {
      if (this.sweepNode) {
        try {
          this.sweepNode.stop();
        } catch (_) {
          // ignore
        }
        this.sweepNode = null;
      }
    }

    /**
     * 答え合わせ（完了スウィープ）用サウンドを AudioContext の正確なクロックで連続再生する
     * - カスタム音声：トリム区間を1本の連続ソースで途切れなく再生（重なり・クリック・バズ変調なし）
     * - 矩形波：単一オシレーターで各セルの周波数を順次切り替え（重なりによるうなり・濁りなし）
     */
    startSweep(values, totalSlices, sweepDuration, startElapsed = 0) {
      if (this.mode === 'none' || this.volume <= 0.001) return;
      if (!totalSlices || sweepDuration <= 0) return;

      const ctx = this.ensureContext();
      this.stopAll();

      const remainingDur = sweepDuration - startElapsed;
      if (remainingDur <= 0.01) return;

      const now = ctx.currentTime;

      if (this.mode === 'sample' && this.buffer) {
        const trimDur = this.getTrimDuration();
        const rate = Math.max(0.25, Math.min(4, trimDur / sweepDuration));
        const progress = Math.max(0, Math.min(1, startElapsed / sweepDuration));
        const offset = this.trimStart + progress * trimDur;
        const bufferDur = Math.max(0.01, (1 - progress) * trimDur);
        const playDur = bufferDur / rate;

        const src = ctx.createBufferSource();
        src.buffer = this.buffer;
        src.playbackRate.setValueAtTime(rate, now);

        const gain = ctx.createGain();
        const edgeFade = Math.min(0.004, playDur * 0.15);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(1.0, now + edgeFade);
        if (playDur > edgeFade * 2) {
          gain.gain.setValueAtTime(1.0, now + playDur - edgeFade);
        }
        gain.gain.linearRampToValueAtTime(0.0001, now + playDur);

        src.connect(gain);
        gain.connect(this.masterGain);

        const handle = {
          stop: () => {
            src.onended = null;
            src.stop();
            src.disconnect();
            gain.disconnect();
          },
        };
        this.sweepNode = handle;
        src.onended = () => {
          if (this.sweepNode === handle) {
            this.sweepNode = null;
          }
          try {
            src.disconnect();
            gain.disconnect();
          } catch (_) {
            // ignore
          }
        };

        src.start(now, offset, bufferDur);
      } else {
        const sliceDur = sweepDuration / totalSlices;
        const startIdx = Math.max(0, Math.min(totalSlices - 1, Math.floor(startElapsed / sliceDur)));

        const osc = ctx.createOscillator();
        osc.type = 'square';

        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.16, now);

        for (let k = startIdx; k < totalSlices; k++) {
          const val = values[k] !== undefined ? values[k] : k;
          const clampedVal = Math.max(0, Math.min(totalSlices - 1, val));
          const ratio = totalSlices > 1 ? clampedVal / (totalSlices - 1) : 0.5;
          const freq = 130 * Math.pow(10, ratio);
          const t = k === startIdx ? now : now + (k * sliceDur - startElapsed);
          osc.frequency.setValueAtTime(freq, Math.max(now, t));
        }

        osc.connect(gain);
        gain.connect(this.masterGain);

        const handle = {
          stop: () => {
            osc.onended = null;
            osc.stop();
            osc.disconnect();
            gain.disconnect();
          },
        };
        this.sweepNode = handle;
        osc.onended = () => {
          if (this.sweepNode === handle) {
            this.sweepNode = null;
          }
          try {
            osc.disconnect();
            gain.disconnect();
          } catch (_) {
            // ignore
          }
        };

        osc.start(now);
        osc.stop(now + remainingDur);
      }
    }

    isPreviewing() {
      return Boolean(this.previewSource);
    }

    stopPreview() {
      const cb = this.previewOnStateChange;
      if (this.previewSource) {
        const src = this.previewSource;
        this.previewSource = null;
        this.previewOnStateChange = null;
        try {
          src.onended = null;
          src.stop();
          src.disconnect();
        } catch (_) {
          // ignore
        }
        if (cb) cb(false);
      }
    }

    previewTrimmedSample(onStateChange) {
      if (!this.buffer) return;
      const ctx = this.ensureContext();
      this.stopPreview();
      const src = ctx.createBufferSource();
      src.buffer = this.buffer;
      src.connect(this.compressor);
      const dur = this.getTrimDuration();
      this.previewSource = src;
      this.previewOnStateChange = onStateChange || null;
      if (this.previewOnStateChange) this.previewOnStateChange(true);
      src.onended = () => {
        if (this.previewSource === src) {
          const cb = this.previewOnStateChange;
          this.previewSource = null;
          this.previewOnStateChange = null;
          try {
            src.disconnect();
          } catch (_) {
            // ignore
          }
          if (cb) cb(false);
        }
      };
      src.start(ctx.currentTime, this.trimStart, dur);
    }

    /**
     * 指定セル値 (0..totalSlices-1) に対応する音を再生
     */
    playCell(value, totalSlices, options = {}) {
      if (this.mode === 'none' || this.volume <= 0.001) return;
      const ctx = this.ensureContext();
      const whenOffset = Math.max(0, options.whenOffset || 0);
      const now = ctx.currentTime + whenOffset;

      const isSweep = Boolean(options.isSweep);
      const stepDuration = options.stepDuration || 0.05;

      // 過密トリガーを軽く間引く（12ms以内は多重発音しない、スイープ時は除く）
      if (!isSweep && now - this.lastPlayTime < 0.012) {
        return;
      }
      this.lastPlayTime = now;

      // 同時発音数リミット
      const limit = isSweep ? Math.max(this.maxPolyphony, 10) : this.maxPolyphony;
      while (this.activeVoices.length >= limit) {
        const oldest = this.activeVoices.shift();
        try {
          oldest.fadeOutAndStop(ctx.currentTime);
        } catch (_) {
          // ignore
        }
      }

      const clampedVal = Math.max(0, Math.min(totalSlices - 1, value));

      if (this.mode === 'sample' && this.buffer) {
        this._playSampleSlice(ctx, now, clampedVal, totalSlices, isSweep, stepDuration);
      } else {
        this._playSynthTone(ctx, now, clampedVal, totalSlices, isSweep, stepDuration);
      }
    }

    _playSampleSlice(ctx, now, value, totalSlices, isSweep, stepDuration) {
      const trimDur = this.getTrimDuration();
      const sliceDur = trimDur / totalSlices;
      const offset = this.trimStart + value * sliceDur;
      const maxAvailable = Math.max(0.01, this.buffer.duration - offset);

      let playDur;
      if (isSweep) {
        // スイープ時は各スライスを綺麗につなげる
        playDur = Math.min(maxAvailable, Math.max(sliceDur, stepDuration * 1.06));
      } else if (this.slicePlayMode === 'exact') {
        playDur = Math.min(maxAvailable, Math.max(0.025, sliceDur));
      } else {
        // auto: テンポが速いソートでも濁らず聴き心地が良い長さ
        const target = Math.max(0.045, Math.min(0.18, Math.max(sliceDur, stepDuration * 1.4)));
        playDur = Math.min(maxAvailable, target);
      }

      const src = ctx.createBufferSource();
      src.buffer = this.buffer;

      const gain = ctx.createGain();
      const fadeIn = Math.min(0.004, playDur * 0.2);
      const fadeOut = Math.min(isSweep ? 0.006 : 0.014, playDur * 0.35);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(1.0, now + fadeIn);
      if (playDur > fadeIn + fadeOut) {
        gain.gain.setValueAtTime(1.0, now + playDur - fadeOut);
      }
      gain.gain.linearRampToValueAtTime(0.0001, now + playDur);

      src.connect(gain);
      gain.connect(this.compressor);

      const voice = {
        stop: () => {
          src.stop();
          src.disconnect();
          gain.disconnect();
        },
        fadeOutAndStop: (t) => {
          gain.gain.cancelScheduledValues(t);
          gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), t);
          gain.gain.linearRampToValueAtTime(0.0001, t + 0.008);
          src.stop(t + 0.01);
        },
      };

      this.activeVoices.push(voice);
      src.onended = () => {
        const idx = this.activeVoices.indexOf(voice);
        if (idx !== -1) this.activeVoices.splice(idx, 1);
        try {
          src.disconnect();
          gain.disconnect();
        } catch (_) {
          // ignore
        }
      };

      src.start(now, offset, playDur + 0.01);
    }

    _playSynthTone(ctx, now, value, totalSlices, isSweep, stepDuration) {
      const ratio = totalSlices > 1 ? value / (totalSlices - 1) : 0.5;
      // 130Hz (C3) 〜 1320Hz (E6) を対数スケールでマッピング
      const freq = 130 * Math.pow(10, ratio);

      const osc = ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.setValueAtTime(freq, now);

      const gain = ctx.createGain();
      const dur = isSweep
        ? Math.max(0.035, Math.min(0.14, stepDuration * 1.15))
        : Math.max(0.03, Math.min(0.085, stepDuration * 1.15));

      // トランジェントなしのフラットな一定音量
      gain.gain.setValueAtTime(0.16, now);

      osc.connect(gain);
      gain.connect(this.masterGain);

      const voice = {
        stop: () => {
          osc.stop();
          osc.disconnect();
          gain.disconnect();
        },
        fadeOutAndStop: (t) => {
          osc.stop(t);
        },
      };

      this.activeVoices.push(voice);
      osc.onended = () => {
        const idx = this.activeVoices.indexOf(voice);
        if (idx !== -1) this.activeVoices.splice(idx, 1);
        try {
          osc.disconnect();
          gain.disconnect();
        } catch (_) {
          // ignore
        }
      };

      osc.start(now);
      osc.stop(now + dur);
    }

    /**
     * 波形とトリム範囲＆スライス分割線を Canvas に描画（TMPlus フラット無彩色パレット）
     */
    drawWaveform(canvas, sliceCount) {
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      ctx.fillStyle = '#D6D6D6';
      ctx.fillRect(0, 0, w, h);

      if (!this.buffer) {
        return;
      }

      const data = this.buffer.getChannelData(0);
      const dur = this.buffer.duration;
      const startX = (this.trimStart / dur) * w;
      const endX = (this.trimEnd / dur) * w;

      // トリム内を純白フラット面、トリム外を中間グレー面で明度差をつくる
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(startX, 0, Math.max(1, endX - startX), h);

      // スライス分割線（最大96本まで）
      const drawDivs = Math.min(sliceCount, 96);
      if (drawDivs > 1) {
        ctx.strokeStyle = '#E5E5E5';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let i = 1; i < drawDivs; i++) {
          const x = Math.round(startX + ((endX - startX) * i) / drawDivs) + 0.5;
          ctx.moveTo(x, 0);
          ctx.lineTo(x, h);
        }
        ctx.stroke();
      }

      // 波形
      const step = Math.ceil(data.length / w);
      const amp = h / 2;
      for (let x = 0; x < w; x++) {
        let min = 1.0;
        let max = -1.0;
        const base = x * step;
        for (let j = 0; j < step && base + j < data.length; j++) {
          const v = data[base + j];
          if (v < min) min = v;
          if (v > max) max = v;
        }
        const inTrim = x >= startX && x <= endX;
        ctx.fillStyle = inTrim ? '#111111' : '#999999';
        const yTop = (1 - max) * amp;
        const barH = Math.max(1, (max - min) * amp);
        ctx.fillRect(x, yTop, 1, barH);
      }

      // トリム境界とドラッグハンドル（機能1色 #E62B1E）
      const sx = Math.max(0, Math.min(w - 2, Math.round(startX)));
      const ex = Math.max(2, Math.min(w, Math.round(endX)));
      ctx.fillStyle = '#E62B1E';
      ctx.fillRect(sx, 0, 2, h);
      ctx.fillRect(sx, 0, 7, 10);
      ctx.fillRect(ex - 2, 0, 2, h);
      ctx.fillRect(Math.max(0, ex - 7), 0, 7, 10);
    }
  }

  root.SoundEngine = SoundEngine;
})(typeof window !== 'undefined' ? window : globalThis);
