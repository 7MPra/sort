(function () {
  'use strict';

  const { ALGORITHMS, createInitialArray, generateSortSteps, isSorted } = window.SortAlgorithms;
  const soundEngine = new window.SoundEngine();

  // DOM Elements
  const controlsColumn = document.querySelector('.controls-column');
  const mainCanvas = document.getElementById('mainCanvas');
  const mainCtx = mainCanvas.getContext('2d', { alpha: false });
  const canvasWrapper = document.getElementById('canvasWrapper');
  const canvasDropOverlay = document.getElementById('canvasDropOverlay');
  const exportProgressOverlay = document.getElementById('exportProgressOverlay');
  const exportSortCanvas = document.getElementById('exportSortCanvas');
  const exportSortCtx = exportSortCanvas ? exportSortCanvas.getContext('2d') : null;
  const exportProgressPct = document.getElementById('exportProgressPct');

  const badgeResolution = document.getElementById('badgeResolution');
  const badgeFps = document.getElementById('badgeFps');
  const badgeSlices = document.getElementById('badgeSlices');
  const badgeAlgo = document.getElementById('badgeAlgo');
  const structureCanvas = document.getElementById('structureCanvas');
  const structureCtx = structureCanvas ? structureCanvas.getContext('2d') : null;
  const tabButtons = Array.from(document.querySelectorAll('.tab-btn'));
  const tabPanes = Array.from(document.querySelectorAll('.tab-pane'));

  const phasePill = document.getElementById('phasePill');
  const statText = document.getElementById('statText');
  const progressFill = document.getElementById('progressFill');

  const btnPlayPause = document.getElementById('btnPlayPause');
  const btnReset = document.getElementById('btnReset');
  const btnShuffle = document.getElementById('btnShuffle');
  const btnExport = document.getElementById('btnExport');

  const exportCard = document.getElementById('exportCard');
  const exportMeta = document.getElementById('exportMeta');
  const btnDownloadVideo = document.getElementById('btnDownloadVideo');
  const btnCloseExport = document.getElementById('btnCloseExport');
  const exportPreviewVideo = document.getElementById('exportPreviewVideo');

  // Image / Video controls
  const imageDropzone = document.getElementById('imageDropzone');
  const imageInput = document.getElementById('imageInput');
  const imageFileName = document.getElementById('imageFileName');
  const videoStartSection = document.getElementById('videoStartSection');
  const videoTimelineCanvas = document.getElementById('videoTimelineCanvas');
  const videoTimelineCtx = videoTimelineCanvas ? videoTimelineCanvas.getContext('2d') : null;
  const videoStartNumber = document.getElementById('videoStartNumber');
  const videoEndNumber = document.getElementById('videoEndNumber');
  const videoDurationNumber = document.getElementById('videoDurationNumber');
  const switchAfterSortCheck = document.getElementById('switchAfterSortCheck');
  const afterMediaSection = document.getElementById('afterMediaSection');
  const afterMediaDropzone = document.getElementById('afterMediaDropzone');
  const afterMediaInput = document.getElementById('afterMediaInput');
  const afterMediaFileName = document.getElementById('afterMediaFileName');
  const afterVideoTimelineSection = document.getElementById('afterVideoTimelineSection');
  const afterVideoTimelineCanvas = document.getElementById('afterVideoTimelineCanvas');
  const afterVideoTimelineCtx = afterVideoTimelineCanvas ? afterVideoTimelineCanvas.getContext('2d') : null;
  const afterVideoStartNumber = document.getElementById('afterVideoStartNumber');
  const afterVideoEndNumber = document.getElementById('afterVideoEndNumber');
  const afterVideoDurationNumber = document.getElementById('afterVideoDurationNumber');
  const imageFitSelect = document.getElementById('imageFitSelect');

  // Audio controls
  const audioDropzone = document.getElementById('audioDropzone');
  const audioInput = document.getElementById('audioInput');
  const audioFileName = document.getElementById('audioFileName');
  const waveformCanvas = document.getElementById('waveformCanvas');
  const audioDurationInfo = document.getElementById('audioDurationInfo');
  const btnPreviewAudio = document.getElementById('btnPreviewAudio');
  const btnClearAudio = document.getElementById('btnClearAudio');
  const audioLoadedSection = document.getElementById('audioLoadedSection');
  const trimStartInput = document.getElementById('trimStartInput');
  const trimEndInput = document.getElementById('trimEndInput');
  const slicePlayModeSelect = document.getElementById('slicePlayModeSelect');
  const soundModeSelect = document.getElementById('soundModeSelect');
  const volumeSlider = document.getElementById('volumeSlider');
  const volumeValue = document.getElementById('volumeValue');

  // Sort controls
  const algorithmSelect = document.getElementById('algorithmSelect');
  const sliceCountRange = document.getElementById('sliceCountRange');
  const sliceCountNumber = document.getElementById('sliceCountNumber');
  const shufflePatternSelect = document.getElementById('shufflePatternSelect');
  const speedModeSelect = document.getElementById('speedModeSelect');
  const targetDurationField = document.getElementById('targetDurationField');
  const targetDurationSlider = document.getElementById('targetDurationSlider');
  const targetDurationValue = document.getElementById('targetDurationValue');
  const stepsPerSecField = document.getElementById('stepsPerSecField');
  const stepsPerSecSlider = document.getElementById('stepsPerSecSlider');
  const stepsPerSecValue = document.getElementById('stepsPerSecValue');
  const includeCompareCheck = document.getElementById('includeCompareCheck');
  const sweepDurationSlider = document.getElementById('sweepDurationSlider');
  const sweepDurationValue = document.getElementById('sweepDurationValue');
  const syncSweepAudioCheck = document.getElementById('syncSweepAudioCheck');

  // Output controls
  const resolutionPresetSelect = document.getElementById('resolutionPresetSelect');
  const widthInput = document.getElementById('widthInput');
  const heightInput = document.getElementById('heightInput');
  const fpsSelect = document.getElementById('fpsSelect');
  const introDelayInput = document.getElementById('introDelayInput');
  const outroDelayInput = document.getElementById('outroDelayInput');
  const highlightOpacitySlider = document.getElementById('highlightOpacitySlider');
  const highlightOpacityValue = document.getElementById('highlightOpacityValue');
  const exportFormatSelect = document.getElementById('exportFormatSelect');
  const showGridCheck = document.getElementById('showGridCheck');

  // Offscreen canvases holding the stretched/fitted source & post-sort media at output resolution
  const preparedCanvas = document.createElement('canvas');
  const preparedCtx = preparedCanvas.getContext('2d', { alpha: false });
  const afterPreparedCanvas = document.createElement('canvas');
  const afterPreparedCtx = afterPreparedCanvas.getContext('2d', { alpha: false });

  // App state
  const state = {
    width: 1280,
    height: 720,
    fps: 60,
    sliceCount: 48,
    algorithmId: 'quick',
    shufflePattern: 'random',
    imageFit: 'stretch',
    speedMode: 'duration', // 'duration' | 'steps'
    targetDuration: 7.0,
    stepsPerSec: 120,
    includeCompare: true,
    sweepDuration: 1.6,
    syncSweepAudio: true,
    introDelay: 0.5,
    outroDelay: 0.9,
    highlightOpacity: 0.5,
    showGrid: false,
    exportFormat: 'mp4',

    sourceImage: null, // HTMLImageElement or captured-frame HTMLCanvasElement
    sourceVideo: null, // HTMLVideoElement when video input is loaded
    sourceVideoFile: null,
    sourceVideoUrl: null,
    videoStartTime: 0,
    videoEndTime: 0,
    videoDuration: 0,
    videoPlayDuration: 0,
    isScrubbingVideo: false,
    videoScrubMode: null, // 'start' | 'end' | 'range' | null
    videoEnded: false,
    sourceLabel: '',

    // Post-sort swap media (optional)
    switchAfterSort: false,
    afterImage: null,
    afterVideo: null,
    afterVideoFile: null,
    afterVideoUrl: null,
    afterVideoStartTime: 0,
    afterVideoEndTime: 0,
    afterVideoDuration: 0,
    afterVideoPlayDuration: 0,
    isScrubbingAfterVideo: false,
    afterVideoScrubMode: null,
    afterVideoEnded: false,
    afterMediaLabel: '',

    // Sort sequence state
    initialArray: [],
    currentArray: [],
    steps: [],
    stepIndex: 0,
    comparisons: 0,
    operations: 0,

    // Active highlight state
    activeCompare: [],
    activeWrite: [],

    // Playback state
    phase: 'idle', // 'idle' | 'intro' | 'sorting' | 'sweep' | 'fadeout' | 'video' | 'outro' | 'done'
    isPlaying: false,
    phaseElapsed: 0,
    stepAccumulator: 0,
    sweepIndex: 0,
    sweepTotalDuration: 1.6,
    fadeProgress: 0,

    // Export state
    isRecording: false,
    mediaRecorder: null,
    recordedChunks: [],
    recordingStartTime: 0,
    recordingUrl: null,
    recordingAborted: false,
    recordingMime: '',
    recordingExt: 'webm',
    exportProgressState: null,

    rafId: null,
    lastFrameTime: 0,
  };

  // =========================================================================
  // Media Preparation (Stretch / Cover / Contain)
  // =========================================================================
  function drawSourceToContext(ctx, source, srcW, srcH, dstW, dstH, fit) {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, dstW, dstH);
    if (!source || !srcW || !srcH) return;

    if (fit === 'stretch') {
      ctx.drawImage(source, 0, 0, dstW, dstH);
    } else if (fit === 'cover') {
      const scale = Math.max(dstW / srcW, dstH / srcH);
      const drawW = srcW * scale;
      const drawH = srcH * scale;
      ctx.drawImage(source, (dstW - drawW) / 2, (dstH - drawH) / 2, drawW, drawH);
    } else {
      const scale = Math.min(dstW / srcW, dstH / srcH);
      const drawW = srcW * scale;
      const drawH = srcH * scale;
      ctx.drawImage(source, (dstW - drawW) / 2, (dstH - drawH) / 2, drawW, drawH);
    }
  }

  function hasAfterSwap() {
    return Boolean(state.switchAfterSort && state.afterImage);
  }

  function getActivePostVideo() {
    if (state.switchAfterSort && state.afterImage) {
      if (state.afterVideo && state.afterVideoPlayDuration > 0) {
        return {
          video: state.afterVideo,
          file: state.afterVideoFile,
          url: state.afterVideoUrl,
          startTime: state.afterVideoStartTime,
          endTime: state.afterVideoEndTime,
          playDuration: state.afterVideoPlayDuration,
          isAfter: true,
        };
      }
      return null;
    }
    if (state.sourceVideo && state.videoPlayDuration > 0) {
      return {
        video: state.sourceVideo,
        file: state.sourceVideoFile,
        url: state.sourceVideoUrl,
        startTime: state.videoStartTime,
        endTime: state.videoEndTime,
        playDuration: state.videoPlayDuration,
        isAfter: false,
      };
    }
    return null;
  }

  function rebuildPreparedImage() {
    preparedCanvas.width = state.width;
    preparedCanvas.height = state.height;
    afterPreparedCanvas.width = state.width;
    afterPreparedCanvas.height = state.height;
    mainCanvas.width = state.width;
    mainCanvas.height = state.height;

    const w = state.width;
    const h = state.height;
    preparedCtx.fillStyle = '#000000';
    preparedCtx.fillRect(0, 0, w, h);
    afterPreparedCtx.fillStyle = '#000000';
    afterPreparedCtx.fillRect(0, 0, w, h);

    if (state.sourceImage) {
      const imgW = state.sourceImage.naturalWidth || state.sourceImage.width;
      const imgH = state.sourceImage.naturalHeight || state.sourceImage.height;
      drawSourceToContext(preparedCtx, state.sourceImage, imgW, imgH, w, h, state.imageFit);
    }

    if (state.afterImage) {
      const aW = state.afterImage.naturalWidth || state.afterImage.width;
      const aH = state.afterImage.naturalHeight || state.afterImage.height;
      drawSourceToContext(afterPreparedCtx, state.afterImage, aW, aH, w, h, state.imageFit);
    }
  }

  // =========================================================================
  // Sort Preparation & State Transitions
  // =========================================================================
  function regenerateShuffle(newShuffle = true) {
    stopPlayback();

    if (newShuffle || state.initialArray.length !== state.sliceCount) {
      state.initialArray = createInitialArray(state.sliceCount, state.shufflePattern);
    }

    const result = generateSortSteps(state.algorithmId, state.initialArray, {
      includeCompare: state.includeCompare,
    });
    state.steps = result.steps;
    resetToInitialState();
    soundEngine.drawWaveform(waveformCanvas, state.sliceCount);
  }

  function resetToInitialState() {
    state.currentArray = state.initialArray.slice();
    state.stepIndex = 0;
    state.comparisons = 0;
    state.operations = 0;
    state.activeCompare = [];
    state.activeWrite = [];
    state.phase = 'idle';
    state.phaseElapsed = 0;
    state.stepAccumulator = 0;
    state.sweepIndex = 0;
    state.fadeProgress = 0;
    state.videoEnded = false;
    state.afterVideoEnded = false;
    if (state.sourceVideo) {
      state.sourceVideo.pause();
      try {
        if (Math.abs(state.sourceVideo.currentTime - state.videoStartTime) > 0.005) {
          state.sourceVideo.currentTime = state.videoStartTime;
        }
      } catch (_) {
        // ignore
      }
    }
    if (state.afterVideo) {
      state.afterVideo.pause();
      try {
        if (Math.abs(state.afterVideo.currentTime - state.afterVideoStartTime) > 0.005) {
          state.afterVideo.currentTime = state.afterVideoStartTime;
        }
      } catch (_) {
        // ignore
      }
    }
    updateUIStatus();
    drawVideoTimeline();
    drawAfterVideoTimeline();
    render();
  }

  function getEffectiveStepsPerSec() {
    if (state.speedMode === 'steps') {
      return state.stepsPerSec;
    }
    const total = Math.max(1, state.steps.length);
    return Math.max(1, total / Math.max(0.5, state.targetDuration));
  }

  function getEffectiveSweepDuration() {
    if (
      state.syncSweepAudio &&
      soundEngine.mode === 'sample' &&
      soundEngine.hasSample()
    ) {
      return soundEngine.getTrimDuration();
    }
    return state.sweepDuration;
  }

  // =========================================================================
  // Playback & Animation Loop
  // =========================================================================
  function startPlayback() {
    if (!state.sourceImage) return;
    soundEngine.unlockSync();
    if (state.phase === 'done' || state.phase === 'idle') {
      resetToInitialState();
      state.phase = state.introDelay > 0 ? 'intro' : 'sorting';
      state.phaseElapsed = 0;
      // ソート後の再生はタップから離れて拒否されるので、タップ中に一度再生して許可を得ておく
      const post = getActivePostVideo();
      if (post && post.video && !state.isRecording) warmUpVideoForIOS(post.video, post.startTime);
    } else if (state.phase === 'sweep') {
      soundEngine.startSweep(state.currentArray, state.sliceCount, state.sweepTotalDuration, state.phaseElapsed);
    } else if (state.phase === 'video') {
      const post = getActivePostVideo();
      if (post && post.video) {
        post.video.play().catch((err) => exportLogger.issue('playback-failed', { err: String(err) }));
      }
    }
    state.isPlaying = true;
    state.lastFrameTime = performance.now();
    updatePlayButton();
    updateUIStatus();
    scheduleLoop();
  }

  function pausePlayback() {
    state.isPlaying = false;
    soundEngine.stopAll();
    if (state.sourceVideo && !state.sourceVideo.paused) {
      state.sourceVideo.pause();
    }
    if (state.afterVideo && !state.afterVideo.paused) {
      state.afterVideo.pause();
    }
    if (state.rafId) {
      cancelAnimationFrame(state.rafId);
      state.rafId = null;
    }
    updatePlayButton();
    updateUIStatus();
  }

  function stopPlayback() {
    if (state.isRecording) {
      abortRecording('stopPlayback', new Error().stack);
    }
    pausePlayback();
  }

  function scheduleLoop() {
    if (state.rafId) cancelAnimationFrame(state.rafId);
    state.rafId = requestAnimationFrame(tick);
  }

  function tick(now) {
    if (!state.isPlaying) return;

    const rawDt = (now - state.lastFrameTime) / 1000;
    if (state.isRecording && rawDt >= 0.5) {
      exportLogger.log('issue', 'mr-render-gap', { sec: +rawDt.toFixed(2), phase: state.phase, vis: document.visibilityState });
    }
    state.lastFrameTime = now;
    // タブ切り替え等のスパイクを抑える
    const dt = Math.min(Math.max(rawDt, 0), 0.1);

    advanceSimulation(dt);
    render();
    updateUIStatus();

    if (state.isRecording && state.mediaRecorder) {
      const pct = parseFloat(progressFill.style.width) || 0;
      updateExportSortProgress(pct / 100);
      if (state.lastMrPhase !== state.phase) {
        state.lastMrPhase = state.phase;
        exportLogger.log('mr-phase', `phase -> ${state.phase}`, { pct: +pct.toFixed(1), step: `${state.stepIndex}/${state.steps.length}` });
      }
      if (!state.lastMrLogAt || now - state.lastMrLogAt >= 1000) {
        state.lastMrLogAt = now;
        exportLogger.log('mr-tick', 'progress', {
          phase: state.phase,
          pct: +pct.toFixed(1),
          mrState: state.mediaRecorder.state,
          chunks: state.recordedChunks.length,
        });
      }
    }

    if (state.isPlaying) {
      state.rafId = requestAnimationFrame(tick);
    }
  }

  function advanceSimulation(dt) {
    const N = state.sliceCount;

    if (state.phase === 'intro') {
      state.phaseElapsed += dt;
      if (state.phaseElapsed >= state.introDelay) {
        state.phase = 'sorting';
        state.phaseElapsed = 0;
        state.stepAccumulator = 0;
      }
      return;
    }

    if (state.phase === 'sorting') {
      const rate = getEffectiveStepsPerSec();
      const stepDuration = 1 / Math.max(1, rate);
      state.stepAccumulator += dt * rate;
      const stepsToRun = Math.floor(state.stepAccumulator);
      state.stepAccumulator -= stepsToRun;

      if (stepsToRun > 0) {
        let lastCompare = [];
        let lastWrite = [];
        let soundVal = null;

        for (let k = 0; k < stepsToRun; k++) {
          if (state.stepIndex >= state.steps.length) break;
          const step = state.steps[state.stepIndex++];

          if (step.t === 'c') {
            state.comparisons++;
            lastCompare = [step.a, step.b];
            if (soundVal === null) {
              soundVal = state.currentArray[step.a];
            }
          } else if (step.t === 's') {
            state.operations++;
            const tmp = state.currentArray[step.a];
            state.currentArray[step.a] = state.currentArray[step.b];
            state.currentArray[step.b] = tmp;
            lastWrite = [step.a, step.b];
            soundVal = state.currentArray[step.a];
          } else if (step.t === 'w') {
            state.operations++;
            state.currentArray[step.a] = step.v;
            lastWrite = step.b >= 0 && step.b !== step.a ? [step.a, step.b] : [step.a];
            soundVal = step.v;
          }
        }

        state.activeCompare = lastCompare;
        state.activeWrite = lastWrite;

        if (soundVal !== null && soundVal !== undefined) {
          soundEngine.playCell(soundVal, N, {
            isSweep: false,
            stepDuration,
          });
        }
      }

      if (state.stepIndex >= state.steps.length) {
        state.activeCompare = [];
        state.activeWrite = [];
        if (isSorted(state.currentArray)) {
          // 完了スイープフェーズへ移行（始めから終わりまで順番にハイライト）
          state.phase = 'sweep';
          state.phaseElapsed = 0;
          state.sweepIndex = 0;
          state.sweepTotalDuration = Math.max(0.25, getEffectiveSweepDuration());
          soundEngine.startSweep(state.currentArray, N, state.sweepTotalDuration, 0);
        } else {
          // Bogo Sort のステップ上限到達時など
          state.phase = state.outroDelay > 0 ? 'outro' : 'done';
          state.phaseElapsed = 0;
          if (state.phase === 'done') {
            finishPlayback();
          }
        }
      }
      return;
    }

    if (state.phase === 'sweep') {
      state.phaseElapsed += dt;
      const sweepDur = state.sweepTotalDuration;

      state.sweepIndex = Math.min(N, Math.floor((state.phaseElapsed / sweepDur) * N) + 1);

      if (state.phaseElapsed >= sweepDur && state.sweepIndex >= N) {
        state.phase = 'fadeout';
        state.phaseElapsed = 0;
        state.fadeProgress = 0;
      }
      return;
    }

    if (state.phase === 'fadeout') {
      const post = getActivePostVideo();
      const fadeDur = post ? 0.25 : 0.35;
      state.phaseElapsed += dt;
      state.fadeProgress = Math.min(1, state.phaseElapsed / fadeDur);
      if (state.phaseElapsed >= fadeDur) {
        if (post) {
          startVideoPhase();
        } else {
          state.phase = state.outroDelay > 0 ? 'outro' : 'done';
          state.phaseElapsed = 0;
          if (state.phase === 'done') {
            finishPlayback();
          }
        }
      }
      return;
    }

    if (state.phase === 'video') {
      const post = getActivePostVideo();
      const v = post ? post.video : null;
      const endedFlag = post && post.isAfter ? state.afterVideoEnded : state.videoEnded;
      const targetEnd =
        v && post.playDuration > 0
          ? Math.min(v.duration || Infinity, post.startTime + post.playDuration)
          : v
          ? v.duration || Infinity
          : 0;
      const maxRemaining = v && Number.isFinite(targetEnd) ? Math.max(0.1, targetEnd - post.startTime) : 0;
      state.phaseElapsed += dt;
      const videoStalled = maxRemaining > 0 && state.phaseElapsed >= maxRemaining + 1.5;
      if (!v || endedFlag || v.ended || v.currentTime >= targetEnd - 0.015 || videoStalled) {
        if (v && !v.paused) {
          v.pause();
        }
        state.phase = state.outroDelay > 0 ? 'outro' : 'done';
        state.phaseElapsed = 0;
        if (state.phase === 'done') {
          finishPlayback();
        }
      }
      return;
    }

    if (state.phase === 'outro') {
      state.phaseElapsed += dt;
      if (state.phaseElapsed >= state.outroDelay) {
        state.phase = 'done';
        finishPlayback();
      }
    }
  }

  function startVideoPhase() {
    const post = getActivePostVideo();
    const v = post ? post.video : null;
    if (!v) {
      state.phase = 'done';
      finishPlayback();
      return;
    }
    state.phase = 'video';
    state.phaseElapsed = 0;
    if (post.isAfter) {
      state.afterVideoEnded = false;
    } else {
      state.videoEnded = false;
    }
    soundEngine.ensureContext();
    try {
      if (Math.abs(v.currentTime - post.startTime) > 0.02) {
        v.currentTime = post.startTime;
      }
    } catch (_) {
      // ignore
    }
    const playPromise = v.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch((err) => {
        console.warn('Video playback failed:', err);
        exportLogger.issue('playback-failed', { err: String(err) });
        if (post.isAfter) {
          state.afterVideoEnded = true;
        } else {
          state.videoEnded = true;
        }
      });
    }
  }

  function finishPlayback() {
    state.isPlaying = false;
    if (state.sourceVideo && !state.sourceVideo.paused) {
      state.sourceVideo.pause();
    }
    if (state.afterVideo && !state.afterVideo.paused) {
      state.afterVideo.pause();
    }
    if (state.rafId) {
      cancelAnimationFrame(state.rafId);
      state.rafId = null;
    }
    updatePlayButton();
    if (state.isRecording) {
      finalizeRecording();
    }
  }

  // =========================================================================
  // Canvas Rendering
  // =========================================================================
  function render() {
    const w = state.width;
    const h = state.height;
    const N = state.sliceCount;
    const arr = state.currentArray;

    mainCtx.fillStyle = '#111111';
    mainCtx.fillRect(0, 0, w, h);

    // 切替先動画のスクラブ中は切替先フレームを直接プレビュー
    if (state.isScrubbingAfterVideo && state.afterVideo && state.afterVideo.readyState >= 2) {
      drawSourceToContext(
        mainCtx,
        state.afterVideo,
        state.afterVideo.videoWidth,
        state.afterVideo.videoHeight,
        w,
        h,
        state.imageFit
      );
      renderStructureStrip();
      drawAfterVideoTimeline();
      return;
    }

    if (!state.sourceImage) {
      const scale = Math.max(0.55, Math.min(w, h) / 720);
      mainCtx.save();
      mainCtx.textAlign = 'center';
      mainCtx.textBaseline = 'middle';
      mainCtx.fillStyle = '#FFFFFF';
      mainCtx.font = `700 ${Math.round(28 * scale)}px "Outfit", "Zen Kaku Gothic New", sans-serif`;
      mainCtx.fillText('画像・動画を選ぶ', w / 2, h / 2);
      mainCtx.restore();
      renderStructureStrip();
      return;
    }

    // メイン動画スクラブ中はメイン動画フレームをプレビュー
    if (state.isScrubbingVideo && state.sourceVideo && state.sourceVideo.readyState >= 2) {
      drawSourceToContext(
        mainCtx,
        state.sourceVideo,
        state.sourceVideo.videoWidth,
        state.sourceVideo.videoHeight,
        w,
        h,
        state.imageFit
      );
      renderStructureStrip();
      drawVideoTimeline();
      return;
    }

    // 動画本編再生中・再生後の余韻/完了は対象動画のフレームを描画
    const activePostVideo = getActivePostVideo();
    if (
      activePostVideo &&
      (state.phase === 'video' || state.phase === 'outro' || state.phase === 'done') &&
      activePostVideo.video.readyState >= 2
    ) {
      drawSourceToContext(
        mainCtx,
        activePostVideo.video,
        activePostVideo.video.videoWidth,
        activePostVideo.video.videoHeight,
        w,
        h,
        state.imageFit
      );
      renderStructureStrip();
      if (activePostVideo.isAfter) {
        drawAfterVideoTimeline();
      } else {
        drawVideoTimeline();
      }
      return;
    }

    // 1. 縦スライス描画（切替先メディア設定時は左から緑ハイライト通過ごとにセル単位で入替）
    const swapActive = hasAfterSwap();
    for (let i = 0; i < N; i++) {
      const val = arr[i];
      const dstX = Math.round((i * w) / N);
      const dstX2 = Math.round(((i + 1) * w) / N);
      const dstW = dstX2 - dstX;

      const srcX = Math.round((val * w) / N);
      const srcX2 = Math.round(((val + 1) * w) / N);
      const srcW = srcX2 - srcX;

      if (dstW > 0 && srcW > 0) {
        const useAfter =
          swapActive &&
          ((state.phase === 'sweep' && i < state.sweepIndex) ||
            state.phase === 'fadeout' ||
            state.phase === 'outro' ||
            state.phase === 'done');
        const srcCanvas = useAfter ? afterPreparedCanvas : preparedCanvas;
        mainCtx.drawImage(srcCanvas, srcX, 0, srcW, h, dstX, 0, dstW, h);
      }
    }

    // 2. スライス境界線（任意）
    if (state.showGrid && N <= 160) {
      mainCtx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      mainCtx.lineWidth = 1;
      mainCtx.beginPath();
      for (let i = 1; i < N; i++) {
        const x = Math.round((i * w) / N) + 0.5;
        mainCtx.moveTo(x, 0);
        mainCtx.lineTo(x, h);
      }
      mainCtx.stroke();
    }

    // 3. ハイライトオーバーレイ
    const alpha = state.highlightOpacity;

    const highlightCell = (idx, fillStyle, borderStyle) => {
      if (idx < 0 || idx >= N) return;
      const x = Math.round((idx * w) / N);
      const x2 = Math.round(((idx + 1) * w) / N);
      const cw = Math.max(1, x2 - x);
      mainCtx.fillStyle = fillStyle;
      mainCtx.fillRect(x, 0, cw, h);
      if (borderStyle) {
        mainCtx.fillStyle = borderStyle;
        mainCtx.fillRect(x, 0, cw, Math.max(4, Math.round(h * 0.012)));
        mainCtx.fillRect(x, h - Math.max(4, Math.round(h * 0.012)), cw, Math.max(4, Math.round(h * 0.012)));
      }
    };

    if (state.phase === 'sorting') {
      // 比較セル（アンバー/イエロー）
      for (const idx of state.activeCompare) {
        if (!state.activeWrite.includes(idx)) {
          highlightCell(idx, `rgba(250, 204, 21, ${alpha * 0.65})`, null);
        }
      }
      // 操作（交換・書き込み）セル（鮮やかな赤）
      for (const idx of state.activeWrite) {
        highlightCell(
          idx,
          `rgba(239, 68, 68, ${alpha})`,
          `rgba(254, 202, 202, ${Math.min(1, alpha + 0.35)})`
        );
      }
    } else if (state.phase === 'sweep') {
      // 通過済みセルを左から右へ順番に緑ハイライト
      const head = state.sweepIndex - 1;
      for (let i = 0; i < state.sweepIndex; i++) {
        if (i === head) {
          highlightCell(
            i,
            `rgba(187, 247, 208, ${Math.min(0.92, alpha + 0.32)})`,
            '#ffffff'
          );
        } else {
          highlightCell(
            i,
            `rgba(34, 197, 94, ${alpha * 0.78})`,
            `rgba(134, 239, 172, ${Math.min(1, alpha + 0.2)})`
          );
        }
      }
    } else if (state.phase === 'fadeout') {
      const rem = 1 - state.fadeProgress;
      if (rem > 0.005) {
        mainCtx.fillStyle = `rgba(34, 197, 94, ${alpha * 0.78 * rem})`;
        mainCtx.fillRect(0, 0, w, h);
      }
    }

    // 4. UI上部のリアルタイム配列構造スリットを更新
    renderStructureStrip();
  }

  /**
   * 局所オーバーライド④：構造の主役化
   * 現在の配列順列をそのままフラットな垂直スリットバーとして描画する
   */
  function renderStructureStrip() {
    if (!structureCtx || !structureCanvas) return;
    const w = structureCanvas.width;
    const h = structureCanvas.height;
    const N = state.sliceCount;
    const arr = state.currentArray;

    structureCtx.clearRect(0, 0, w, h);

    if (!N || arr.length !== N) return;

    const gap = N <= 64 ? 1 : 0;
    for (let i = 0; i < N; i++) {
      const val = arr[i];
      const x = Math.round((i * w) / N);
      const x2 = Math.round(((i + 1) * w) / N);
      const bw = Math.max(1, x2 - x - gap);
      const ratio = (val + 1) / N;
      const bh = Math.max(3, Math.round(ratio * h));
      const y = h - bh;

      if (state.phase === 'sorting' && state.activeWrite.includes(i)) {
        structureCtx.fillStyle = '#E62B1E';
      } else if (state.phase === 'sorting' && state.activeCompare.includes(i)) {
        structureCtx.fillStyle = '#111111';
      } else if (state.phase === 'sweep' && i < state.sweepIndex) {
        structureCtx.fillStyle = i === state.sweepIndex - 1 ? '#E62B1E' : '#111111';
      } else {
        structureCtx.fillStyle = '#282828';
      }

      structureCtx.fillRect(x, y, bw, bh);
    }
  }

  // =========================================================================
  // Export Progress Visualizer (進捗をソートアルゴリズムの整列で表現)
  // =========================================================================
  function initExportSortProgress() {
    const count = 64;
    const algo = state.algorithmId === 'bogo' ? 'quick' : state.algorithmId;
    const initArr = createInitialArray(count, 'random');
    const res = generateSortSteps(algo, initArr, { includeCompare: true });
    state.exportProgressState = {
      count,
      array: initArr.slice(),
      steps: res.steps,
      stepIndex: 0,
      activeCompare: [],
      activeWrite: [],
      ratio: 0,
    };
    updateExportSortProgress(0);
  }

  function updateExportSortProgress(rawRatio) {
    const eps = state.exportProgressState;
    if (!eps) return;

    const ratio = Math.max(0, Math.min(1, rawRatio));
    eps.ratio = ratio;

    const targetStep = Math.min(eps.steps.length, Math.round(ratio * eps.steps.length));
    let lastCompare = [];
    let lastWrite = [];

    while (eps.stepIndex < targetStep) {
      const st = eps.steps[eps.stepIndex++];
      if (st.t === 'c') {
        lastCompare = [st.a, st.b];
      } else if (st.t === 's') {
        const tmp = eps.array[st.a];
        eps.array[st.a] = eps.array[st.b];
        eps.array[st.b] = tmp;
        lastWrite = [st.a, st.b];
      } else if (st.t === 'w') {
        eps.array[st.a] = st.v;
        lastWrite = st.b >= 0 && st.b !== st.a ? [st.a, st.b] : [st.a];
      }
    }

    if (ratio >= 1) {
      eps.activeCompare = [];
      eps.activeWrite = [];
    } else if (lastWrite.length || lastCompare.length) {
      eps.activeCompare = lastCompare;
      eps.activeWrite = lastWrite;
    }

    // 1. オーバーレイ中央のソート進捗 Canvas 描画
    if (exportSortCtx && exportSortCanvas) {
      const w = exportSortCanvas.width;
      const h = exportSortCanvas.height;
      const N = eps.count;
      exportSortCtx.clearRect(0, 0, w, h);

      const gap = 2;
      for (let i = 0; i < N; i++) {
        const val = eps.array[i];
        const x = Math.round((i * w) / N);
        const x2 = Math.round(((i + 1) * w) / N);
        const bw = Math.max(2, x2 - x - gap);
        const bh = Math.max(6, Math.round(((val + 1) / N) * h));
        const y = h - bh;

        if (eps.activeWrite.includes(i)) {
          exportSortCtx.fillStyle = '#E62B1E';
        } else if (eps.activeCompare.includes(i)) {
          exportSortCtx.fillStyle = '#7A7A7A';
        } else {
          exportSortCtx.fillStyle = '#FFFFFF';
        }
        exportSortCtx.fillRect(x, y, bw, bh);
      }
    }

    // 2. 右上の構造スリットバーも進捗ソートに同期
    if (structureCtx && structureCanvas) {
      const w = structureCanvas.width;
      const h = structureCanvas.height;
      const N = eps.count;
      structureCtx.clearRect(0, 0, w, h);
      for (let i = 0; i < N; i++) {
        const val = eps.array[i];
        const x = Math.round((i * w) / N);
        const x2 = Math.round(((i + 1) * w) / N);
        const bw = Math.max(1, x2 - x - 1);
        const bh = Math.max(3, Math.round(((val + 1) / N) * h));
        structureCtx.fillStyle = eps.activeWrite.includes(i) ? '#E62B1E' : '#282828';
        structureCtx.fillRect(x, h - bh, bw, bh);
      }
    }

    if (exportProgressPct) {
      exportProgressPct.textContent = `${Math.round(ratio * 100)}%`;
    }
    progressFill.style.width = `${(ratio * 100).toFixed(1)}%`;
  }

  // =========================================================================
  // Video Export (RECなし・WebCodecsオフライン書き出し + フォールバック)
  // =========================================================================
  // =========================================================================
  // Export Diagnostic Logger (CF Workers KV 自動送信 + Console + ハートビート監視)
  // =========================================================================
  const exportLogger = (() => {
    let sessionId = '';
    let startedAt = '';
    let status = 'idle';
    let configSnapshot = null;
    let lines = [];
    let startAt = 0;
    let lastLogAt = 0;
    let lastUploadAt = 0;
    let dirty = false;
    let heartbeatTimer = null;
    let uploadTimer = null;
    let uploadSeq = 0;
    let uploadFails = 0;
    let lastUploadErr = '';
    let failStreak = 0;
    let issues = []; // 問題コードの一覧。KV の metadata に載るので、本文を開かず異常を探せる
    let crumbs = []; // 書き出し前の操作履歴
    let issueReports = 0;

    // ページを開いた時刻。デプロイ前から開いたままの古いコードのログを見分けるため
    const pageAt = new Date(performance.timeOrigin).toISOString().slice(0, 19);

    const makeSessionId = () =>
      `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;

    const safeSerialize = (data) => {
      if (data === undefined || data === null) return '';
      if (typeof data === 'string') return data;
      try {
        return JSON.stringify(data, (_k, v) => {
          if (v instanceof Error) {
            return { name: v.name, message: v.message };
          }
          return v;
        });
      } catch (_) {
        return String(data);
      }
    };

    const buildPayload = () => {
      const make = (body) => JSON.stringify({
        sessionId,
        startedAt,
        status,
        safari: isSafariWebKit(),
        ua: navigator.userAgent || '',
        config: configSnapshot,
        pageAt,
        seq: uploadSeq,
        uploadFails,
        lastUploadErr,
        issues,
      lines: body,
        });
      try {
        let tail = 320;
        let payload = make(lines.length > 360 ? [...lines.slice(0, 40), ...lines.slice(-tail)] : lines);
        // worker は 64KB 超を拒否するので、収まるまで中間の行を落とす
        while (payload.length > 60000 && tail > 20) {
          tail = Math.floor(tail / 2);
          payload = make([...lines.slice(0, 40), ...lines.slice(-tail)]);
        }
        return payload;
      } catch (_) {
        return null;
      }
    };

    const upload = (useBeacon = false, final = false) => {
      if (!sessionId || lines.length === 0) return;
      if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
      uploadSeq += 1;
      const payload = buildPayload();
      if (!payload) return;
      dirty = false;
      lastUploadAt = performance.now();
      const sid = sessionId;
      // KV は同一キー 1 書き込み/秒のため、定期送信直後の最終ログが弾かれうる。時間を空けて送り直す
      const onFail = (msg, retry = true) => {
        if (sid !== sessionId) return;
        uploadFails += 1;
        failStreak += 1;
        lastUploadErr = msg;
        if (retry && failStreak <= 5) {
          dirty = true;
          scheduleUpload();
        }
      };

      if (useBeacon && navigator.sendBeacon) {
        try {
          const ok = navigator.sendBeacon(
            '/api/export-log',
            new Blob([payload], { type: 'application/json' })
          );
          if (ok) return;
        } catch (_) {
          // fallback to fetch
        }
      }

      try {
        fetch('/api/export-log', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: payload,
          // keepalive only on final flush: Chromium rejects keepalive once in-flight bodies exceed 64KB total
          keepalive: final && payload.length < 60000,
        })
          .then((res) => {
            if (res.ok) failStreak = 0;
            else onFail(`http ${res.status}`, res.status !== 413);
          })
          .catch((e) => onFail(String(e && e.message ? e.message : e).slice(0, 80)));
      } catch (_) {
        // ignore
      }
    };

    const scheduleUpload = () => {
      if (uploadTimer) return;
      const elapsed = performance.now() - lastUploadAt;
      const delay = elapsed >= 2500 ? 150 : Math.max(250, 2500 - elapsed);
      uploadTimer = setTimeout(() => {
        uploadTimer = null;
        if (dirty) upload(false);
      }, delay);
    };

    const log = (area, msg, data) => {
      const now = performance.now();
      if (!startAt) startAt = now;
      lastLogAt = now;
      const rel = ((now - startAt) / 1000).toFixed(3);
      const extra = data !== undefined ? ` ${safeSerialize(data)}` : '';
      const line = `[+${rel}s] [${area}] ${msg}${extra}`;
      if (area === 'issue' && !issues.includes(msg) && issues.length < 12) issues.push(msg);
      lines.push(line);
      if (lines.length > 400) {
        lines = [...lines.slice(0, 50), '... (truncated) ...', ...lines.slice(-340)];
      }
      dirty = true;
      window.__SORT_EXPORT_LOGS__ = lines;
      try {
        console.log('[SORT-EXPORT]', line);
      } catch (_) {
        // ignore
      }
      if (sessionId) {
        scheduleUpload();
      }
    };

    const setConfig = (cfg) => {
      configSnapshot = cfg;
      dirty = true;
      upload(false);
    };

    const setStatus = (nextStatus, flushNow = false, useBeacon = false) => {
      status = nextStatus;
      dirty = true;
      if (flushNow) {
        if (uploadTimer) {
          clearTimeout(uploadTimer);
          uploadTimer = null;
        }
        upload(useBeacon, true);
      } else {
        scheduleUpload();
      }
    };

    const stopHeartbeat = () => {
      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
    };

    const startHeartbeat = () => {
      stopHeartbeat();
      heartbeatTimer = setInterval(() => {
        if (!state.isRecording) {
          stopHeartbeat();
          return;
        }
        const idleMs = Math.round(performance.now() - lastLogAt);
        if (idleMs >= 2000 && !document.hidden) {
          status = 'stalled';
          log('issue', 'stall', {
            idleMs,
            phase: state.phase,
            isPlaying: state.isPlaying,
            hasMR: Boolean(state.mediaRecorder),
            mrState: state.mediaRecorder ? state.mediaRecorder.state : null,
            mrChunks: state.recordedChunks ? state.recordedChunks.length : 0,
            pct: progressFill ? progressFill.style.width : '',
            vis: document.visibilityState,
          });
          upload(false);
        }
      }, 2000);
    };

    const trace = (msg, data) => {
      crumbs.push(`${new Date().toISOString().slice(11, 19)} ${msg} ${safeSerialize(data)}`.trim());
      if (crumbs.length > 30) crumbs.shift();
    };

    /** 書き出し中はそのセッションに、それ以外は単発レコード（status: issue）として送る */
    const issue = (code, data) => {
      if (state.isRecording) {
        log('issue', code, data);
        return;
      }
      trace(`ISSUE ${code}`, data);
      // shortcut: 1 ページあたり 10 件まで。同じエラーの連発で KV を埋めないため
      if (issueReports >= 10 || !/^https?:$/.test(location.protocol)) return;
      issueReports += 1;
      fetch('/api/export-log', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          sessionId: makeSessionId(),
          startedAt: new Date().toISOString(),
          status: 'issue',
          safari: isSafariWebKit(),
          issues: [code],
          pageAt,
          lines: [...crumbs, `[issue] ${code} ${safeSerialize(data)}`],
        }),
      }).catch(() => {});
    };

    const reset = () => {
      stopHeartbeat();
      if (dirty && sessionId) upload(false, true); // 前回分の未送信ログ（検査結果など）を捨てない
      if (uploadTimer) {
        clearTimeout(uploadTimer);
        uploadTimer = null;
      }
      sessionId = makeSessionId();
      startedAt = new Date().toISOString();
      status = 'started';
      configSnapshot = null;
      lines = [];
      startAt = performance.now();
      lastLogAt = startAt;
      lastUploadAt = 0;
      uploadSeq = 0;
      uploadFails = 0;
      lastUploadErr = '';
      failStreak = 0;
      issues = [];
      dirty = false;
      window.__SORT_EXPORT_LOGS__ = lines;
    };

    const flushBeacon = () => {
      if (sessionId && (dirty || state.isRecording)) {
        upload(true, true);
      }
    };

    const getText = () => lines.join('\n');

    const getSessionId = () => sessionId;
    const getCrumbs = () => crumbs.slice();

    return { reset, log, trace, issue, setConfig, setStatus, startHeartbeat, stopHeartbeat, flushBeacon, getText, getSessionId, getCrumbs };
  })();

  function showExportResult(blob, ext, durationSec) {
    exportLogger.log('result', 'showExportResult', {
      ext,
      bytes: blob ? blob.size : 0,
      type: blob ? blob.type : '',
      durationSec: +durationSec.toFixed(2),
    });
    if (state.recordingUrl) {
      URL.revokeObjectURL(state.recordingUrl);
    }
    state.recordingUrl = URL.createObjectURL(blob);

    const safeAlgo = state.algorithmId;
    const filename = `sort-${safeAlgo}-${state.sliceCount}slices-${state.width}x${state.height}.${ext}`;
    btnDownloadVideo.href = state.recordingUrl;
    btnDownloadVideo.download = filename;

    const sizeMB = (blob.size / (1024 * 1024)).toFixed(2);
    exportMeta.textContent = `${ext.toUpperCase()}　${sizeMB} MB　${durationSec.toFixed(1)}s`;

    const sid = exportLogger.getSessionId();
    exportPreviewVideo.onerror = () => {
      if (sid !== exportLogger.getSessionId()) return;
      const err = exportPreviewVideo.error;
      exportLogger.log('issue', 'preview-error', { code: err ? err.code : null, msg: err ? err.message : '' });
    };
    exportPreviewVideo.onloadedmetadata = () => {
      if (sid !== exportLogger.getSessionId()) return;
      const dur = exportPreviewVideo.duration;
      const info = { dur, expected: +durationSec.toFixed(2), size: `${exportPreviewVideo.videoWidth}x${exportPreviewVideo.videoHeight}` };
      const bad = !exportPreviewVideo.videoWidth || (Number.isFinite(dur) && Math.abs(dur - durationSec) > 0.5 + durationSec * 0.05);
      exportLogger.log(bad ? 'issue' : 'result', bad ? 'preview-mismatch' : 'preview loaded', info);
    };
    exportPreviewVideo.src = state.recordingUrl;
    exportCard.classList.remove('hidden');
    exportCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  /** 完成した動画を裏で検査する。結果表示は待たせない */
  async function verifyExport(verify) {
    if (!verify) return;
    const sid = exportLogger.getSessionId();
    const isStale = () => sid !== exportLogger.getSessionId();
    exportLogger.log('verify', 'start');
    try {
      const res = await verify(isStale);
      if (isStale()) return;
      for (const code of res.problems) exportLogger.log('issue', code, res);
      exportLogger.log('verify', 'done', res);
    } catch (e) {
      if (!isStale()) exportLogger.log('issue', 'verify-threw', { err: String(e) });
    }
  }

  function isSafariWebKit() {
    const ua = navigator.userAgent || '';
    if (/iPhone|iPad|iPod/i.test(ua)) return true;
    return /AppleWebKit/i.test(ua) && !/Chrome|CriOS|FxiOS|EdgiOS|Edg|OPR|Android/i.test(ua);
  }

  function chooseMimeType(pref) {
    if (typeof MediaRecorder === 'undefined') return null;

    const safari = isSafariWebKit();
    const mp4Candidates = safari
      ? [
          { mime: 'video/mp4', ext: 'mp4' },
          { mime: 'video/mp4;codecs=avc1,mp4a.40.2', ext: 'mp4' },
          { mime: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4' },
        ]
      : [
          { mime: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4' },
          { mime: 'video/mp4;codecs=avc1,mp4a.40.2', ext: 'mp4' },
          { mime: 'video/mp4', ext: 'mp4' },
        ];
    const webmCandidates = [
      { mime: 'video/webm;codecs=vp9,opus', ext: 'webm' },
      { mime: 'video/webm;codecs=vp8,opus', ext: 'webm' },
      { mime: 'video/webm;codecs=vp9', ext: 'webm' },
      { mime: 'video/webm', ext: 'webm' },
    ];

    let list;
    if (pref === 'mp4') {
      list = [...mp4Candidates, ...webmCandidates];
    } else if (pref === 'webm') {
      list = [...webmCandidates, ...mp4Candidates];
    } else {
      list = [...mp4Candidates, ...webmCandidates];
    }

    for (const item of list) {
      if (MediaRecorder.isTypeSupported(item.mime)) {
        return item;
      }
    }
    return { mime: '', ext: 'webm' };
  }

  function warmUpVideoForIOS(video, startTime) {
    if (!video) return;
    try {
      const prevMuted = video.muted;
      video.muted = true;
      const p = video.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          video.pause();
          video.muted = prevMuted;
          try {
            video.currentTime = startTime || 0;
          } catch (_) {
            // ignore
          }
        }).catch(() => {
          video.muted = prevMuted;
        });
      } else {
        video.pause();
        video.muted = prevMuted;
      }
    } catch (_) {
      // ignore
    }
  }

  async function startExport() {
    if (!state.sourceImage) return;

    exportLogger.reset();
    exportLogger.log('env', 'startExport clicked', {
      ua: navigator.userAgent,
      safari: isSafariWebKit(),
      vp: `${window.innerWidth}x${window.innerHeight}@${window.devicePixelRatio || 1}`,
      vis: document.visibilityState,
      apis: {
        VE: typeof VideoEncoder !== 'undefined',
        VF: typeof VideoFrame !== 'undefined',
        AE: typeof AudioEncoder !== 'undefined',
        AD: typeof AudioData !== 'undefined',
        ADec: typeof AudioDecoder !== 'undefined',
        MR: typeof MediaRecorder !== 'undefined',
        OAC: typeof (window.OfflineAudioContext || window.webkitOfflineAudioContext) !== 'undefined',
      },
    });

    exportLogger.log('env', 'before export', exportLogger.getCrumbs());

    // iOS Safari 対策：await より前のクリック同期タイミング内で AudioContext をアンロックする
    const audioCtx = soundEngine.unlockSync();
    exportLogger.log('audio', 'unlockSync done', {
      state: audioCtx ? audioCtx.state : null,
      sampleRate: audioCtx ? audioCtx.sampleRate : null,
      mode: soundEngine.mode,
      vol: soundEngine.volume,
      hasSample: soundEngine.hasSample(),
    });

    stopPlayback();
    resetToInitialState();

    const post = getActivePostVideo();
    const preferOffline = window.VideoExporter && window.VideoExporter.isSupported();
    const exportCfg = {
      size: `${state.width}x${state.height}`,
      fps: state.fps,
      fmt: state.exportFormat,
      slices: state.sliceCount,
      algo: state.algorithmId,
      steps: state.steps.length,
      stepsPerSec: +getEffectiveStepsPerSec().toFixed(2),
      intro: state.introDelay,
      sweep: +Math.max(0.25, getEffectiveSweepDuration()).toFixed(2),
      outro: state.outroDelay,
      soundMode: soundEngine.mode,
      hasSample: soundEngine.hasSample(),
      hasPostVideo: Boolean(post),
      postDur: post ? +post.playDuration.toFixed(2) : 0,
      afterSwap: hasAfterSwap(),
      preferOffline: Boolean(preferOffline),
    };
    exportLogger.log('config', 'export params', exportCfg);
    exportLogger.setConfig(exportCfg);

    if (!preferOffline && post && post.video) {
      exportLogger.log('ios', 'warmUpVideoForIOS');
      warmUpVideoForIOS(post.video, post.startTime);
    }

    state.recordingAborted = false;
    state.isRecording = true;
    state.recordingStartedAt = performance.now();
    state.mediaRecorder = null;
    state.lastMrPhase = '';
    state.lastMrLogAt = 0;
    state.recordingStartTime = performance.now();
    exportCard.classList.add('hidden');

    initExportSortProgress();
    setRecordingUI(true);
    exportLogger.startHeartbeat();

    // WebCodecs（VideoEncoder + AudioEncoder）が使える環境では REC なしの高速オフライン書き出しを使用
    if (preferOffline) {
      try {
        exportLogger.log('offline', 'calling VideoExporter.exportOfflineVideo');
        const result = await window.VideoExporter.exportOfflineVideo({
          width: state.width,
          height: state.height,
          fps: state.fps,
          preferredFormat: state.exportFormat,
          sliceCount: state.sliceCount,
          initialArray: state.initialArray,
          steps: state.steps,
          stepsPerSec: getEffectiveStepsPerSec(),
          introDelay: state.introDelay,
          sweepDuration: Math.max(0.25, getEffectiveSweepDuration()),
          outroDelay: state.outroDelay,
          highlightOpacity: state.highlightOpacity,
          showGrid: state.showGrid,
          preparedCanvas,
          afterPreparedCanvas: hasAfterSwap() ? afterPreparedCanvas : null,
          imageFit: state.imageFit,
          drawSourceToContext,
          isSortedFn: isSorted,
          sourceVideoFile: post ? post.file : null,
          sourceVideoUrl: post ? post.url : null,
          videoStartTime: post ? post.startTime : 0,
          videoPlayDuration: post ? post.playDuration : 0,
          soundMode: soundEngine.mode,
          volume: soundEngine.volume,
          sampleBuffer: soundEngine.buffer,
          trimStart: soundEngine.trimStart,
          trimEnd: soundEngine.trimEnd,
          slicePlayMode: soundEngine.slicePlayMode,
          audioContext: audioCtx,
          onProgress: (p) => updateExportSortProgress(p),
          onLog: (area, msg, data) => exportLogger.log(area, msg, data),
          isAborted: () => state.recordingAborted,
        });

        exportLogger.log('offline', 'exportOfflineVideo resolved', {
          aborted: state.recordingAborted,
          ext: result ? result.ext : null,
          bytes: result && result.blob ? result.blob.size : 0,
        });
        state.isRecording = false;
        exportLogger.stopHeartbeat();
        setRecordingUI(false);
        if (!state.recordingAborted && result && result.blob) {
          showExportResult(result.blob, result.ext, result.durationSec);
          exportLogger.setStatus('completed', true);
          verifyExport(result.verify);
        } else {
          exportLogger.setStatus('aborted', true);
        }
        return;
      } catch (err) {
        exportLogger.log('offline', 'exportOfflineVideo threw', {
          name: err ? err.name : null,
          msg: err ? err.message : String(err),
        });
        if (err && err.message === 'SOURCE_VIDEO_UNREADABLE') {
          exportLogger.log('issue', 'source-video-unreadable');
          state.isRecording = false;
          exportLogger.stopHeartbeat();
          exportLogger.setStatus('error', true);
          setRecordingUI(false);
          alert('動画ファイルを読み込めなくなりました。動画を選び直してください。');
          return;
        }
        if (err && err.message === 'EXPORT_ABORTED') {
          state.isRecording = false;
          exportLogger.stopHeartbeat();
          exportLogger.setStatus('aborted', true);
          setRecordingUI(false);
          return;
        }
        exportLogger.log('issue', 'offline-failed', { msg: err ? err.message : String(err), stack: err && err.stack ? String(err.stack).slice(0, 300) : '' });
        exportLogger.setStatus('offline-fallback', true);
        console.warn('Offline WebCodecs export failed, falling back:', err);
      }
    }

    // フォールバック（iOS 17/18 Safari 等 AudioEncoder 非対応環境向け：軽量ビットレート・MP4優先）
    exportLogger.log('mr', 'entering MediaRecorder fallback');
    if (typeof MediaRecorder === 'undefined') {
      exportLogger.log('issue', 'unsupported-browser');
      state.isRecording = false;
      exportLogger.stopHeartbeat();
      exportLogger.setStatus('unsupported', true);
      setRecordingUI(false);
      alert('このブラウザは動画書き出しに対応していません。');
      return;
    }

    // AudioContext が完全に running に遷移してから MediaRecorder へ接続する（iOS Safari 無音・ノイズ対策）
    exportLogger.log('mr', 'ensureRunning start');
    const runningCtx = await soundEngine.ensureRunning();
    exportLogger.log('mr', 'ensureRunning done', { state: runningCtx ? runningCtx.state : null, sampleRate: runningCtx ? runningCtx.sampleRate : null });
    if (state.recordingAborted) {
      exportLogger.log('mr', 'aborted after ensureRunning');
      state.isRecording = false;
      exportLogger.stopHeartbeat();
      exportLogger.setStatus('aborted', true);
      setRecordingUI(false);
      return;
    }

    try {
      const safari = isSafariWebKit();
      const chosen = chooseMimeType(state.exportFormat);
      state.recordingMime = chosen.mime;
      state.recordingExt = chosen.ext;
      state.recordedChunks = [];
      exportLogger.log('mr', 'chooseMimeType', { chosen, safari });

      const audioStream = soundEngine.startRecordingStream();
      const videoStream = mainCanvas.captureStream(state.fps);
      const vTracks = videoStream.getVideoTracks();
      const aTracks = audioStream.getAudioTracks();
      exportLogger.log('mr', 'streams ready', {
        vTracks: vTracks.map((t) => ({ state: t.readyState, enabled: t.enabled })),
        aTracks: aTracks.map((t) => ({ state: t.readyState, enabled: t.enabled })),
      });
      const combinedStream = new MediaStream([...vTracks, ...aTracks]);

      const videoBitsPerSecond = window.VideoExporter
        ? window.VideoExporter.calcTargetVideoBitrate(state.width, state.height, state.fps)
        : 2_500_000;

      // iOS Safari では audioBitsPerSecond を強制指定すると CoreAudio と不整合を起こすことがあるため省略
      const recOptions = safari
        ? { videoBitsPerSecond }
        : { videoBitsPerSecond, audioBitsPerSecond: 192_000 };
      if (chosen.mime) {
        recOptions.mimeType = chosen.mime;
      }

      let recorder;
      try {
        recorder = new MediaRecorder(combinedStream, recOptions);
        exportLogger.log('mr', 'MediaRecorder created with options', { recOptions, actualMime: recorder.mimeType });
      } catch (e) {
        exportLogger.log('mr', 'MediaRecorder options rejected, retrying default', { err: String(e) });
        recorder = new MediaRecorder(combinedStream);
        exportLogger.log('mr', 'MediaRecorder created default', { actualMime: recorder.mimeType });
      }

      if (recorder.mimeType) {
        state.recordingMime = recorder.mimeType;
        if (recorder.mimeType.includes('mp4')) {
          state.recordingExt = 'mp4';
        } else if (recorder.mimeType.includes('webm')) {
          state.recordingExt = 'webm';
        }
      }

      let finalized = false;
      let totalMrBytes = 0;
      const completeRecorder = (reason = 'onstop') => {
        if (finalized) return;
        finalized = true;
        exportLogger.log('mr', `completeRecorder (${reason})`, {
          aborted: state.recordingAborted,
          chunks: state.recordedChunks.length,
          totalMrBytes,
          mime: state.recordingMime,
          ext: state.recordingExt,
        });
        if (state.recorderStopTimer) {
          clearTimeout(state.recorderStopTimer);
          state.recorderStopTimer = null;
        }
        soundEngine.stopRecordingStream();
        state.mediaRecorder = null;
        state.isRecording = false;
        exportLogger.stopHeartbeat();
        setRecordingUI(false);

        if (state.recordingAborted || state.recordedChunks.length === 0) {
          if (!state.recordingAborted) exportLogger.log('issue', 'mr-empty');
          exportLogger.setStatus(state.recordingAborted ? 'aborted' : 'mr-empty', true);
          if (!state.recordingAborted) alert('書き出しに失敗しました。もう一度お試しください。');
          return;
        }

        const blobType = state.recordingMime || (state.recordingExt === 'mp4' ? 'video/mp4' : 'video/webm');
        const blob = new Blob(state.recordedChunks, { type: blobType });
        const durSec = (performance.now() - state.recordingStartTime) / 1000;
        showExportResult(blob, state.recordingExt, durSec);
        exportLogger.setStatus('completed', true);
      };

      recorder.ondataavailable = (e) => {
        const sz = e.data ? e.data.size : 0;
        if (sz > 0) {
          state.recordedChunks.push(e.data);
          totalMrBytes += sz;
        }
        exportLogger.log('mr', 'ondataavailable', { size: sz, chunks: state.recordedChunks.length, totalMrBytes });
      };

      recorder.onstop = () => completeRecorder('onstop');
      recorder.onerror = (err) => {
        exportLogger.log('issue', 'mr-error', { err: err && err.error ? String(err.error) : String(err) });
        console.warn('MediaRecorder error:', err);
        completeRecorder('onerror');
      };

      state.mediaRecorder = recorder;
      state.completeRecorder = completeRecorder;
      state.recordingStartTime = performance.now();
      render();
      // iOS Safari の video/mp4 は timeslice 分割でチャンク破損・ノイズ化することがあるため一括書き出し
      if (safari) {
        exportLogger.log('mr', 'recorder.start() [single-shot]');
        recorder.start();
      } else {
        exportLogger.log('mr', 'recorder.start(1000)');
        recorder.start(1000);
      }
      exportLogger.log('mr', 'startPlayback()');
      startPlayback();
    } catch (recErr) {
      exportLogger.log('issue', 'mr-exception', { err: String(recErr) });
      console.warn('MediaRecorder fallback failed:', recErr);
      soundEngine.stopRecordingStream();
      state.mediaRecorder = null;
      state.isRecording = false;
      exportLogger.stopHeartbeat();
      exportLogger.setStatus('error', true);
      setRecordingUI(false);
    }
  }

  function finalizeRecording() {
    exportLogger.log('mr', 'finalizeRecording', {
      hasMR: Boolean(state.mediaRecorder),
      mrState: state.mediaRecorder ? state.mediaRecorder.state : null,
    });
    if (state.mediaRecorder && state.mediaRecorder.state !== 'inactive') {
      try {
        state.mediaRecorder.stop();
        exportLogger.log('mr', 'recorder.stop() called');
      } catch (e) {
        exportLogger.log('mr', 'recorder.stop() threw', { err: String(e) });
        if (state.completeRecorder) state.completeRecorder('stop-throw');
        return;
      }
      // Safari 等で onstop が発火しないまま固まるケースの安全タイマー
      if (state.recorderStopTimer) clearTimeout(state.recorderStopTimer);
      state.recorderStopTimer = setTimeout(() => {
        exportLogger.log('issue', 'mr-stop-timeout');
        if (state.completeRecorder) state.completeRecorder('stop-timeout');
      }, 5000);
    } else if (state.completeRecorder) {
      state.completeRecorder('already-inactive');
    } else {
      state.isRecording = false;
      exportLogger.stopHeartbeat();
      setRecordingUI(false);
    }
  }

  function abortRecording(reason = 'unknown', stack = '', ev = null) {
    exportLogger.log('abort', 'abortRecording called', {
      reason,
      sinceStartMs: Math.round(performance.now() - (state.recordingStartedAt || 0)),
      isTrusted: ev ? ev.isTrusted : null,
      pointerType: ev ? ev.pointerType || '' : '',
      stack: stack ? String(stack).split('\n').slice(1, 5).map((s) => s.trim()).join(' < ') : '',
      phase: state.phase,
      hasMR: Boolean(state.mediaRecorder),
      mrState: state.mediaRecorder ? state.mediaRecorder.state : null,
    });
    state.recordingAborted = true;
    if (state.recorderStopTimer) {
      clearTimeout(state.recorderStopTimer);
      state.recorderStopTimer = null;
    }
    if (state.mediaRecorder && state.mediaRecorder.state !== 'inactive') {
      try {
        state.mediaRecorder.stop();
      } catch (_) {
        // ignore
      }
      state.mediaRecorder = null;
    }
    state.completeRecorder = null;
    state.isRecording = false;
    exportLogger.stopHeartbeat();
    exportLogger.setStatus('aborted', true);
    pausePlayback();
    soundEngine.stopRecordingStream();
    setRecordingUI(false);
  }

  function syncActionAvailability() {
    const hasImg = Boolean(state.sourceImage);
    canvasWrapper.classList.toggle('is-empty', !hasImg);
    if (state.isRecording) {
      btnPlayPause.disabled = true;
      btnReset.disabled = true;
      btnShuffle.disabled = true;
      btnExport.disabled = false;
    } else {
      btnPlayPause.disabled = !hasImg;
      btnReset.disabled = !hasImg;
      btnShuffle.disabled = false;
      btnExport.disabled = !hasImg;
    }
  }

  function setRecordingUI(active) {
    exportProgressOverlay.classList.toggle('hidden', !active);
    progressFill.classList.toggle('is-recording', active);
    if (controlsColumn) {
      controlsColumn.classList.toggle('recording-locked', active);
    }
    btnExport.textContent = active ? '書き出し中止' : '動画を書き出す';
    if (active) {
      phasePill.className = 'phase-label recording';
      phasePill.textContent = '書き出し中';
      statText.textContent = '';
    } else {
      state.exportProgressState = null;
      updateUIStatus();
      render();
    }
    syncActionAvailability();
  }

  // =========================================================================
  // UI Status & Helpers
  // =========================================================================
  function updatePlayButton() {
    btnPlayPause.textContent = state.isPlaying ? '一時停止' : '再生';
  }

  function updateHeaderBadges() {
    badgeResolution.textContent = `${state.width}×${state.height}`;
    badgeFps.textContent = `${state.fps}FPS`;
    badgeSlices.textContent = `${state.sliceCount} SLICES`;
    if (badgeAlgo) {
      badgeAlgo.textContent = state.algorithmId.toUpperCase();
    }
  }

  function updateUIStatus() {
    if (state.isRecording && !state.mediaRecorder) return;
    if (!state.sourceImage) {
      phasePill.className = 'phase-label';
      phasePill.textContent = '';
      progressFill.style.width = '0%';
      statText.textContent = '';
      return;
    }

    const postVideo = getActivePostVideo();
    const hasVideo = Boolean(postVideo);
    const sortWeight = hasVideo ? 55 : 85;
    const sweepWeight = hasVideo ? 10 : 15;
    const totalSteps = Math.max(1, state.steps.length);
    let pct = 0;
    let label = '';
    let pillClass = 'phase-label';

    if (state.isRecording) {
      pillClass += ' recording';
    }

    switch (state.phase) {
      case 'idle':
      case 'intro':
        label = '';
        pct = 0;
        break;
      case 'sorting':
        label = 'ソート中';
        pct = (state.stepIndex / totalSteps) * sortWeight;
        break;
      case 'sweep':
        label = '完了ハイライト';
        pct = sortWeight + (state.sweepIndex / state.sliceCount) * sweepWeight;
        break;
      case 'fadeout':
        label = hasVideo ? '完了ハイライト' : '完了';
        pct = sortWeight + sweepWeight;
        break;
      case 'video': {
        label = '本編再生中';
        const v = postVideo ? postVideo.video : null;
        const startSec = postVideo ? postVideo.startTime : 0;
        const maxRemaining = v && v.duration > startSec ? v.duration - startSec : 0;
        const playable = postVideo && postVideo.playDuration > 0 ? Math.min(maxRemaining, postVideo.playDuration) : maxRemaining;
        const vRatio = playable > 0 && v ? Math.max(0, Math.min(1, (v.currentTime - startSec) / playable)) : 0;
        pct = sortWeight + sweepWeight + vRatio * (100 - sortWeight - sweepWeight);
        break;
      }
      case 'outro':
      case 'done':
        label = '完了';
        pct = 100;
        break;
    }

    phasePill.className = pillClass;
    phasePill.textContent = label;
    progressFill.style.width = `${Math.min(100, Math.max(0, pct)).toFixed(1)}%`;
    statText.textContent = `ステップ ${state.stepIndex}　比較 ${state.comparisons}　操作 ${state.operations}`;
  }

  function formatTimeMMSS(sec) {
    const s = Math.max(0, Math.floor(sec));
    const mm = String(Math.floor(s / 60)).padStart(2, '0');
    const ss = String(s % 60).padStart(2, '0');
    return `${mm}:${ss}`;
  }

  // =========================================================================
  // File Loading (Image, Video & Audio)
  // =========================================================================
  function clearSourceVideo() {
    soundEngine.disconnectVideoElement();
    if (state.sourceVideo) {
      try {
        state.sourceVideo.pause();
        state.sourceVideo.removeAttribute('src');
        state.sourceVideo.load();
      } catch (_) {
        // ignore
      }
      state.sourceVideo = null;
    }
    if (state.sourceVideoUrl) {
      URL.revokeObjectURL(state.sourceVideoUrl);
      state.sourceVideoUrl = null;
    }
    state.sourceVideoFile = null;
    state.videoStartTime = 0;
    state.videoEndTime = 0;
    state.videoDuration = 0;
    state.videoPlayDuration = 0;
    state.isScrubbingVideo = false;
    state.videoScrubMode = null;
    state.videoEnded = false;
    videoStartSection.classList.add('hidden');
  }

  function drawVideoTimeline() {
    if (!videoTimelineCtx || !videoTimelineCanvas) return;
    const ctx = videoTimelineCtx;
    const w = videoTimelineCanvas.width;
    const h = videoTimelineCanvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.fillStyle = '#C4C4C4';
    ctx.fillRect(0, 0, w, h);

    const dur = state.videoDuration;
    if (!state.sourceVideo || dur <= 0) return;

    const startX = (state.videoStartTime / dur) * w;
    const endX = (state.videoEndTime / dur) * w;

    // 選択区間を純白フラット面で明示
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(startX, 0, Math.max(1, endX - startX), h);

    // 控えめな時間目盛り
    const tickStep = dur <= 10 ? 1 : dur <= 30 ? 2 : dur <= 90 ? 5 : 10;
    ctx.fillStyle = '#E0E0E0';
    for (let t = tickStep; t < dur; t += tickStep) {
      const tx = Math.round((t / dur) * w);
      ctx.fillRect(tx, h - 8, 1, 8);
    }

    // 再生中・スクラブ中の現在位置ヘッド
    if (state.phase === 'video' || state.isScrubbingVideo) {
      const curX = Math.max(0, Math.min(w - 2, Math.round((state.sourceVideo.currentTime / dur) * w)));
      ctx.fillStyle = '#111111';
      ctx.fillRect(curX, 0, 2, h);
    }

    // 開始・終了ドラッグハンドル（音声波形と統一した #E62B1E）
    const sx = Math.max(0, Math.min(w - 2, Math.round(startX)));
    const ex = Math.max(2, Math.min(w, Math.round(endX)));
    ctx.fillStyle = '#E62B1E';
    ctx.fillRect(sx, 0, 2, h);
    ctx.fillRect(sx, 0, 7, 10);
    ctx.fillRect(ex - 2, 0, 2, h);
    ctx.fillRect(Math.max(0, ex - 7), 0, 7, 10);
  }

  function captureVideoFrame(video) {
    if (!video || !video.videoWidth || !video.videoHeight) return;
    let frameCanvas = state.sourceImage;
    if (!(frameCanvas instanceof HTMLCanvasElement) || frameCanvas.width !== video.videoWidth || frameCanvas.height !== video.videoHeight) {
      frameCanvas = document.createElement('canvas');
      frameCanvas.width = video.videoWidth;
      frameCanvas.height = video.videoHeight;
    }
    const fctx = frameCanvas.getContext('2d', { alpha: false });
    fctx.drawImage(video, 0, 0, video.videoWidth, video.videoHeight);
    state.sourceImage = frameCanvas;
    rebuildPreparedImage();
    render();
  }

  function applyVideoRange(rawStart, rawEnd, previewSec = null) {
    const v = state.sourceVideo;
    if (!v || state.videoDuration <= 0) return;

    if (state.isPlaying || state.isRecording) {
      stopPlayback();
    }
    if (state.phase !== 'idle') {
      resetToInitialState();
    }

    const dur = state.videoDuration;
    const minLen = Math.min(0.1, dur);
    const s = Math.max(0, Math.min(dur - minLen, Number.isFinite(rawStart) ? rawStart : 0));
    const e = Math.max(s + minLen, Math.min(dur, Number.isFinite(rawEnd) ? rawEnd : dur));

    state.videoStartTime = s;
    state.videoEndTime = e;
    state.videoPlayDuration = e - s;

    videoStartNumber.max = Math.max(0, dur - minLen).toFixed(2);
    videoEndNumber.max = dur.toFixed(2);
    videoDurationNumber.max = Math.max(minLen, dur - s).toFixed(2);

    videoStartNumber.value = s.toFixed(2);
    videoEndNumber.value = e.toFixed(2);
    videoDurationNumber.value = state.videoPlayDuration.toFixed(2);

    drawVideoTimeline();

    if (previewSec !== null && Number.isFinite(previewSec)) {
      const target = Math.max(0, Math.min(dur, previewSec));
      try {
        if (Math.abs(v.currentTime - target) > 0.005) {
          v.currentTime = target;
        } else if (state.videoScrubMode === 'end') {
          render();
        } else {
          captureVideoFrame(v);
        }
      } catch (_) {
        render();
      }
    }
  }

  /**
   * Android では選択したファイルの読み取り許可が後から切れ、書き出し時に開けなくなるため、選択時に複製する。
   * shortcut: メモリ不足を避けて 300MB まで。超えるファイルは従来どおり直接参照する
   */
  async function snapshotFile(file) {
    if (!/Android/i.test(navigator.userAgent) || file.size > 300 * 1024 * 1024) return file;
    try {
      return new File([await file.arrayBuffer()], file.name, { type: file.type });
    } catch (err) {
      exportLogger.issue('file-snapshot-failed', { ...fileInfo(file), err: String(err) });
      return file;
    }
  }

  // ファイル名は個人情報になりうるのでログに含めない
  function fileInfo(file) {
    return { type: file.type, ext: (file.name.match(/\.(\w{1,8})$/) || [])[1] || '', size: file.size };
  }

  // iOS「ファイル」アプリ等では MIME type が空文字になることがあるため拡張子からも判定する
  function inferMediaKind(file) {
    if (!file) return null;
    const type = file.type || '';
    if (type.startsWith('video/')) return 'video';
    if (type.startsWith('image/')) return 'image';
    if (!type || type === 'application/octet-stream') {
      const ext = ((file.name || '').match(/\.(\w{1,8})$/) || [])[1] || '';
      if (/^(mp4|mov|m4v|webm|ogv)$/i.test(ext)) return 'video';
      if (/^(png|jpe?g|webp|gif|bmp|avif|svg|heic|heif)$/i.test(ext)) return 'image';
    }
    return null;
  }

  function isHeicFile(file) {
    if (!file) return false;
    return /image\/hei[cf]/i.test(file.type || '') || /\.(heic|heif)$/i.test(file.name || '');
  }

  function alertImageLoadFailed(file) {
    if (isHeicFile(file)) {
      alert('このブラウザではHEIC/HEIF画像を直接読み込めません。JPEGまたはPNGで選択してください。');
    } else {
      alert('画像を読み込めませんでした。');
    }
  }

  function loadMediaFile(file) {
    if (!file) return;
    const kind = inferMediaKind(file);
    if (kind === 'video') {
      loadVideoFile(file);
    } else if (kind === 'image') {
      loadImageFile(file);
    } else {
      exportLogger.issue('unsupported-file', fileInfo(file));
      alert('対応していないファイル形式です。画像または動画ファイルを選択してください。');
    }
  }

  function loadImageFile(file) {
    if (inferMediaKind(file) !== 'image') return;
    stopPlayback();
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      exportLogger.trace('image loaded', { ...fileInfo(file), size: `${img.naturalWidth}x${img.naturalHeight}` });
      clearSourceVideo();
      state.sourceImage = img;
      state.sourceLabel = file.name;
      imageFileName.textContent = file.name;
      resetToInitialState();
      syncActionAvailability();
      rebuildPreparedImage();
      updateUIStatus();
      render();
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      exportLogger.issue('image-load-failed', fileInfo(file));
      alertImageLoadFailed(file);
    };
    img.src = url;
  }

  async function loadVideoFile(file) {
    if (inferMediaKind(file) !== 'video') return;
    stopPlayback();
    imageFileName.textContent = `${file.name} を読み込み中`;

    file = await snapshotFile(file);
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.playsInline = true;
    video.setAttribute('playsinline', '');
    video.setAttribute('webkit-playsinline', '');
    video.preload = 'auto';
    video.muted = true; // 初期フレームデコード用（完了後に解除）
    video.src = url;

    let initialized = false;
    // iOS で何も読み込まれないまま止まることがあり、選び直すと直る。一度だけ自動で読み直す
    setTimeout(() => {
      if (initialized || video.error || video.readyState > 0) return;
      exportLogger.trace('video load retry', fileInfo(file));
      video.load();
    }, 6000);
    setTimeout(() => {
      if (!initialized && !video.error) exportLogger.issue('video-load-slow', { ...fileInfo(file), readyState: video.readyState, size: `${video.videoWidth}x${video.videoHeight}` });
    }, 15000);

    const finalizeInitialLoad = () => {
      if (initialized) return;
      if (!video.videoWidth || !video.videoHeight) return;
      initialized = true;

      clearSourceVideo();
      video.muted = false;
      video.pause();

      const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
      exportLogger.trace('video loaded', { ...fileInfo(file), dur: +duration.toFixed(2), size: `${video.videoWidth}x${video.videoHeight}` });
      if (!duration) exportLogger.issue('video-no-duration', { ...fileInfo(file), dur: String(video.duration) });

      video.addEventListener('ended', () => {
        state.videoEnded = true;
      });

      video.addEventListener('seeked', () => {
        if (state.sourceVideo !== video) return;
        if (state.isScrubbingVideo && (state.videoScrubMode === 'end' || state.videoScrubMode === 'range')) {
          // 終了地点・範囲ドラッグ中はソート用開始フレームを保ったままプレビュー
          render();
          drawVideoTimeline();
        } else if (state.phase === 'idle' || state.isScrubbingVideo) {
          captureVideoFrame(video);
          drawVideoTimeline();
        }
      });

      state.sourceVideo = video;
      state.sourceVideoFile = file;
      state.sourceVideoUrl = url;
      state.videoDuration = duration;
      state.videoStartTime = 0;
      state.videoEndTime = duration;
      state.videoPlayDuration = duration;
      state.isScrubbingVideo = false;
      state.videoScrubMode = null;
      state.sourceLabel = file.name;
      imageFileName.textContent = file.name;

      videoStartNumber.max = Math.max(0, duration - 0.1).toFixed(2);
      videoEndNumber.max = duration.toFixed(2);
      videoDurationNumber.max = duration.toFixed(2);
      videoStartNumber.value = '0.00';
      videoEndNumber.value = duration.toFixed(2);
      videoDurationNumber.value = duration.toFixed(2);
      videoStartSection.classList.toggle('hidden', duration <= 0);

      soundEngine.connectVideoElement(video);
      captureVideoFrame(video);
      resetToInitialState();
      syncActionAvailability();
      updateUIStatus();
      drawVideoTimeline();
    };

    video.addEventListener('loadeddata', () => {
      if (video.currentTime === 0 && video.readyState >= 2) {
        finalizeInitialLoad();
      } else {
        try {
          video.currentTime = 0;
        } catch (_) {
          finalizeInitialLoad();
        }
      }
    }, { once: true });

    video.addEventListener('seeked', () => {
      finalizeInitialLoad();
    }, { once: true });

    video.addEventListener('error', () => {
      if (!initialized) {
        URL.revokeObjectURL(url);
        imageFileName.textContent = state.sourceLabel || '画像・動画を選ぶ';
        exportLogger.issue('video-load-failed', { ...fileInfo(file), code: video.error ? video.error.code : null, msg: video.error ? video.error.message : '' });
        alert('動画を読み込めませんでした。');
      }
    }, { once: true });

    video.load();
  }

  // =========================================================================
  // Post-Sort Swap Media (完了時にセル単位で入れ替える別画像・別動画)
  // =========================================================================
  function clearAfterVideo() {
    soundEngine.disconnectVideoElement('after');
    if (state.afterVideo) {
      try {
        state.afterVideo.pause();
        state.afterVideo.removeAttribute('src');
        state.afterVideo.load();
      } catch (_) {
        // ignore
      }
      state.afterVideo = null;
    }
    if (state.afterVideoUrl) {
      URL.revokeObjectURL(state.afterVideoUrl);
      state.afterVideoUrl = null;
    }
    state.afterVideoFile = null;
    state.afterVideoStartTime = 0;
    state.afterVideoEndTime = 0;
    state.afterVideoDuration = 0;
    state.afterVideoPlayDuration = 0;
    state.isScrubbingAfterVideo = false;
    state.afterVideoScrubMode = null;
    state.afterVideoEnded = false;
    afterVideoTimelineSection.classList.add('hidden');
  }

  function drawAfterVideoTimeline() {
    if (!afterVideoTimelineCtx || !afterVideoTimelineCanvas) return;
    const ctx = afterVideoTimelineCtx;
    const w = afterVideoTimelineCanvas.width;
    const h = afterVideoTimelineCanvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.fillStyle = '#C4C4C4';
    ctx.fillRect(0, 0, w, h);

    const dur = state.afterVideoDuration;
    if (!state.afterVideo || dur <= 0) return;

    const startX = (state.afterVideoStartTime / dur) * w;
    const endX = (state.afterVideoEndTime / dur) * w;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(startX, 0, Math.max(1, endX - startX), h);

    const tickStep = dur <= 10 ? 1 : dur <= 30 ? 2 : dur <= 90 ? 5 : 10;
    ctx.fillStyle = '#E0E0E0';
    for (let t = tickStep; t < dur; t += tickStep) {
      const tx = Math.round((t / dur) * w);
      ctx.fillRect(tx, h - 8, 1, 8);
    }

    const post = getActivePostVideo();
    if ((state.phase === 'video' && post && post.isAfter) || state.isScrubbingAfterVideo) {
      const curX = Math.max(0, Math.min(w - 2, Math.round((state.afterVideo.currentTime / dur) * w)));
      ctx.fillStyle = '#111111';
      ctx.fillRect(curX, 0, 2, h);
    }

    const sx = Math.max(0, Math.min(w - 2, Math.round(startX)));
    const ex = Math.max(2, Math.min(w, Math.round(endX)));
    ctx.fillStyle = '#E62B1E';
    ctx.fillRect(sx, 0, 2, h);
    ctx.fillRect(sx, 0, 7, 10);
    ctx.fillRect(ex - 2, 0, 2, h);
    ctx.fillRect(Math.max(0, ex - 7), 0, 7, 10);
  }

  function captureAfterVideoFrame(video) {
    if (!video || !video.videoWidth || !video.videoHeight) return;
    let frameCanvas = state.afterImage;
    if (
      !(frameCanvas instanceof HTMLCanvasElement) ||
      frameCanvas.width !== video.videoWidth ||
      frameCanvas.height !== video.videoHeight
    ) {
      frameCanvas = document.createElement('canvas');
      frameCanvas.width = video.videoWidth;
      frameCanvas.height = video.videoHeight;
    }
    const fctx = frameCanvas.getContext('2d', { alpha: false });
    fctx.drawImage(video, 0, 0, video.videoWidth, video.videoHeight);
    state.afterImage = frameCanvas;
    rebuildPreparedImage();
    render();
  }

  function applyAfterVideoRange(rawStart, rawEnd, previewSec = null) {
    const v = state.afterVideo;
    if (!v || state.afterVideoDuration <= 0) return;

    if (state.isPlaying || state.isRecording) {
      stopPlayback();
    }
    if (state.phase !== 'idle') {
      resetToInitialState();
    }

    const dur = state.afterVideoDuration;
    const minLen = Math.min(0.1, dur);
    const s = Math.max(0, Math.min(dur - minLen, Number.isFinite(rawStart) ? rawStart : 0));
    const e = Math.max(s + minLen, Math.min(dur, Number.isFinite(rawEnd) ? rawEnd : dur));

    state.afterVideoStartTime = s;
    state.afterVideoEndTime = e;
    state.afterVideoPlayDuration = e - s;

    afterVideoStartNumber.max = Math.max(0, dur - minLen).toFixed(2);
    afterVideoEndNumber.max = dur.toFixed(2);
    afterVideoDurationNumber.max = Math.max(minLen, dur - s).toFixed(2);

    afterVideoStartNumber.value = s.toFixed(2);
    afterVideoEndNumber.value = e.toFixed(2);
    afterVideoDurationNumber.value = state.afterVideoPlayDuration.toFixed(2);

    drawAfterVideoTimeline();

    if (previewSec !== null && Number.isFinite(previewSec)) {
      const target = Math.max(0, Math.min(dur, previewSec));
      try {
        if (Math.abs(v.currentTime - target) > 0.005) {
          v.currentTime = target;
        } else if (state.afterVideoScrubMode === 'end' || state.afterVideoScrubMode === 'range') {
          render();
        } else {
          captureAfterVideoFrame(v);
        }
      } catch (_) {
        render();
      }
    }
  }

  function loadAfterMediaFile(file) {
    if (!file) return;
    const kind = inferMediaKind(file);
    if (kind === 'video') {
      loadAfterVideoFile(file);
    } else if (kind === 'image') {
      loadAfterImageFile(file);
    } else {
      exportLogger.issue('unsupported-file', fileInfo(file));
      alert('対応していないファイル形式です。画像または動画ファイルを選択してください。');
    }
  }

  function loadAfterImageFile(file) {
    if (inferMediaKind(file) !== 'image') return;
    stopPlayback();
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      clearAfterVideo();
      state.afterImage = img;
      state.afterMediaLabel = file.name;
      afterMediaFileName.textContent = file.name;
      rebuildPreparedImage();
      updateUIStatus();
      render();
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      exportLogger.issue('image-load-failed', fileInfo(file));
      alertImageLoadFailed(file);
    };
    img.src = url;
  }

  async function loadAfterVideoFile(file) {
    if (inferMediaKind(file) !== 'video') return;
    stopPlayback();
    afterMediaFileName.textContent = `${file.name} を読み込み中`;

    file = await snapshotFile(file);
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.playsInline = true;
    video.setAttribute('playsinline', '');
    video.setAttribute('webkit-playsinline', '');
    video.preload = 'auto';
    video.muted = true;
    video.src = url;

    let initialized = false;
    // iOS で何も読み込まれないまま止まることがあり、選び直すと直る。一度だけ自動で読み直す
    setTimeout(() => {
      if (initialized || video.error || video.readyState > 0) return;
      exportLogger.trace('video load retry', fileInfo(file));
      video.load();
    }, 6000);
    setTimeout(() => {
      if (!initialized && !video.error) exportLogger.issue('video-load-slow', { ...fileInfo(file), readyState: video.readyState, size: `${video.videoWidth}x${video.videoHeight}` });
    }, 15000);

    const finalizeInitialLoad = () => {
      if (initialized) return;
      if (!video.videoWidth || !video.videoHeight) return;
      initialized = true;

      clearAfterVideo();
      video.muted = false;
      video.pause();

      const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
      exportLogger.trace('video loaded', { ...fileInfo(file), dur: +duration.toFixed(2), size: `${video.videoWidth}x${video.videoHeight}` });
      if (!duration) exportLogger.issue('video-no-duration', { ...fileInfo(file), dur: String(video.duration) });

      video.addEventListener('ended', () => {
        state.afterVideoEnded = true;
      });

      video.addEventListener('seeked', () => {
        if (state.afterVideo !== video) return;
        if (state.isScrubbingAfterVideo && (state.afterVideoScrubMode === 'end' || state.afterVideoScrubMode === 'range')) {
          render();
          drawAfterVideoTimeline();
        } else if (state.phase === 'idle' || state.isScrubbingAfterVideo) {
          captureAfterVideoFrame(video);
          drawAfterVideoTimeline();
        }
      });

      state.afterVideo = video;
      state.afterVideoFile = file;
      state.afterVideoUrl = url;
      state.afterVideoDuration = duration;
      state.afterVideoStartTime = 0;
      state.afterVideoEndTime = duration;
      state.afterVideoPlayDuration = duration;
      state.isScrubbingAfterVideo = false;
      state.afterVideoScrubMode = null;
      state.afterMediaLabel = file.name;
      afterMediaFileName.textContent = file.name;

      afterVideoStartNumber.max = Math.max(0, duration - 0.1).toFixed(2);
      afterVideoEndNumber.max = duration.toFixed(2);
      afterVideoDurationNumber.max = duration.toFixed(2);
      afterVideoStartNumber.value = '0.00';
      afterVideoEndNumber.value = duration.toFixed(2);
      afterVideoDurationNumber.value = duration.toFixed(2);
      afterVideoTimelineSection.classList.toggle('hidden', duration <= 0);

      soundEngine.connectVideoElement(video, 'after');
      captureAfterVideoFrame(video);
      updateUIStatus();
      drawAfterVideoTimeline();
    };

    video.addEventListener('loadeddata', () => {
      if (video.currentTime === 0 && video.readyState >= 2) {
        finalizeInitialLoad();
      } else {
        try {
          video.currentTime = 0;
        } catch (_) {
          finalizeInitialLoad();
        }
      }
    }, { once: true });

    video.addEventListener('seeked', () => {
      finalizeInitialLoad();
    }, { once: true });

    video.addEventListener('error', () => {
      if (!initialized) {
        URL.revokeObjectURL(url);
        afterMediaFileName.textContent = state.afterMediaLabel || '切替先を選ぶ';
        exportLogger.issue('video-load-failed', { ...fileInfo(file), code: video.error ? video.error.code : null, msg: video.error ? video.error.message : '' });
        alert('動画を読み込めませんでした。');
      }
    }, { once: true });

    video.load();
  }

  function updateAudioPreviewButton(playing) {
    btnPreviewAudio.textContent = playing ? '停止' : '試し聴き';
  }

  function applyAudioTrim(startSec, endSec) {
    if (!soundEngine.hasSample()) return;
    if (soundEngine.isPreviewing()) {
      soundEngine.stopPreview();
    }
    soundEngine.setTrim(startSec, endSec);
    trimStartInput.value = soundEngine.trimStart.toFixed(2);
    trimEndInput.value = soundEngine.trimEnd.toFixed(2);
    updateAudioDurationLabel();
    soundEngine.drawWaveform(waveformCanvas, state.sliceCount);
  }

  async function loadAudioFile(file) {
    if (!file) return;
    soundEngine.stopPreview();
    audioFileName.textContent = `${file.name} を読み込み中`;
    try {
      const info = await soundEngine.loadAudioFile(file);
      exportLogger.trace('audio loaded', { ...fileInfo(file), dur: +info.duration.toFixed(2) });
      audioFileName.textContent = info.name;

      trimStartInput.max = Math.max(0, info.duration - 0.05).toFixed(2);
      trimEndInput.max = info.duration.toFixed(2);
      trimStartInput.value = '0.00';
      trimEndInput.value = info.duration.toFixed(2);
      audioLoadedSection.classList.remove('hidden');

      const sampleOpt = soundModeSelect.querySelector('option[value="sample"]');
      if (sampleOpt) sampleOpt.disabled = false;
      soundModeSelect.value = 'sample';
      soundEngine.setMode('sample');

      updateAudioPreviewButton(false);
      updateAudioDurationLabel();
      soundEngine.drawWaveform(waveformCanvas, state.sliceCount);
    } catch (err) {
      console.error(err);
      audioFileName.textContent = '音声を選ぶ';
      exportLogger.issue('audio-load-failed', { ...fileInfo(file), err: String(err) });
      alert('音声を読み込めませんでした。');
    }
  }

  function updateAudioDurationLabel() {
    if (!soundEngine.hasSample()) {
      audioDurationInfo.textContent = '';
      return;
    }
    const dur = soundEngine.getTrimDuration();
    const perCellMs = (dur / state.sliceCount) * 1000;
    audioDurationInfo.textContent = `${dur.toFixed(2)}s　1セル ${perCellMs.toFixed(0)}ms`;
  }

  // =========================================================================
  // Event Listeners Setup
  // =========================================================================
  function initAlgorithmsSelect() {
    algorithmSelect.innerHTML = '';
    for (const algo of ALGORITHMS) {
      const opt = document.createElement('option');
      opt.value = algo.id;
      opt.textContent = algo.name;
      if (algo.id === state.algorithmId) opt.selected = true;
      algorithmSelect.appendChild(opt);
    }
  }

  function wireDropzone(el, inputEl, onFile) {
    el.addEventListener('click', () => inputEl.click());
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        inputEl.click();
      }
    });
    inputEl.addEventListener('change', (e) => {
      if (e.target.files && e.target.files[0]) {
        onFile(e.target.files[0]);
      }
      inputEl.value = '';
    });
    el.addEventListener('dragover', (e) => {
      e.preventDefault();
      el.classList.add('dragover');
    });
    el.addEventListener('dragleave', () => el.classList.remove('dragover'));
    el.addEventListener('drop', (e) => {
      e.preventDefault();
      el.classList.remove('dragover');
      if (e.dataTransfer.files && e.dataTransfer.files[0]) {
        onFile(e.dataTransfer.files[0]);
      }
    });
  }

  function bindEvents() {
    // Tabs
    for (const btn of tabButtons) {
      btn.addEventListener('click', () => {
        const target = btn.dataset.tab;
        for (const b of tabButtons) {
          const active = b.dataset.tab === target;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-selected', String(active));
        }
        for (const pane of tabPanes) {
          pane.classList.toggle('is-active', pane.id === `tab-${target}`);
        }
        if (target === 'basic') {
          soundEngine.drawWaveform(waveformCanvas, state.sliceCount);
          drawVideoTimeline();
          drawAfterVideoTimeline();
        }
      });
    }

    // Transport
    btnPlayPause.addEventListener('click', () => {
      if (state.isPlaying) {
        pausePlayback();
      } else {
        startPlayback();
      }
    });

    btnReset.addEventListener('click', () => {
      stopPlayback();
      resetToInitialState();
    });

    btnShuffle.addEventListener('click', () => {
      regenerateShuffle(true);
    });

    soundEngine.onIssue = (code, err) => exportLogger.issue(code, { err: String(err) });

    btnExport.addEventListener('click', (e) => {
      if (state.isRecording) {
        abortRecording('exportButton', '', e);
      } else {
        startExport();
      }
    });

    btnDownloadVideo.addEventListener('click', () => {
      exportLogger.log('result', 'download clicked');
    });

    btnCloseExport.addEventListener('click', () => {
      exportCard.classList.add('hidden');
      exportPreviewVideo.pause();
    });

    document.addEventListener('visibilitychange', () => {
      if (state.isRecording) {
        exportLogger.log('page', 'visibilitychange', { vis: document.visibilityState });
        if (document.visibilityState === 'hidden') {
          exportLogger.flushBeacon();
        }
      }
    });
    window.addEventListener('pagehide', () => {
      if (state.isRecording) {
        exportLogger.log('page', 'pagehide');
        exportLogger.setStatus('pagehide', true, true);
      }
    });
    window.addEventListener('error', (e) => {
      exportLogger.issue('js-error', { msg: e.message, file: e.filename, line: e.lineno });
      if (state.isRecording) exportLogger.setStatus('error', true);
    });
    window.addEventListener('unhandledrejection', (e) => {
      exportLogger.issue('unhandled-rejection', { reason: String(e.reason), stack: e.reason && e.reason.stack ? String(e.reason.stack).slice(0, 300) : '' });
      if (state.isRecording) exportLogger.setStatus('error', true);
    });

    // Canvas click (when empty) & global drop (image or audio)
    canvasWrapper.addEventListener('click', () => {
      if (!state.sourceImage && !state.isRecording) {
        imageInput.click();
      }
    });
    canvasWrapper.addEventListener('dragover', (e) => {
      e.preventDefault();
      canvasDropOverlay.classList.remove('hidden');
    });
    canvasWrapper.addEventListener('dragleave', (e) => {
      if (!canvasWrapper.contains(e.relatedTarget)) {
        canvasDropOverlay.classList.add('hidden');
      }
    });
    canvasWrapper.addEventListener('drop', (e) => {
      e.preventDefault();
      canvasDropOverlay.classList.add('hidden');
      const files = Array.from(e.dataTransfer.files || []);
      for (const f of files) {
        if (inferMediaKind(f)) {
          loadMediaFile(f);
        } else if ((f.type || '').startsWith('audio/') || /\.(mp3|wav|ogg|m4a|aac|flac|opus)$/i.test(f.name || '')) {
          loadAudioFile(f);
        }
      }
    });

    // Image / Video controls
    wireDropzone(imageDropzone, imageInput, loadMediaFile);

    // 動画タイムラインバー上での開始・終了ドラッグ選択
    let videoAnchorSec = 0;

    const getVideoTimelineMetrics = (e) => {
      const rect = videoTimelineCanvas.getBoundingClientRect();
      const width = Math.max(1, rect.width);
      const x = Math.max(0, Math.min(width, e.clientX - rect.left));
      const dur = state.videoDuration;
      const sec = (x / width) * dur;
      const startPx = dur > 0 ? (state.videoStartTime / dur) * width : 0;
      const endPx = dur > 0 ? (state.videoEndTime / dur) * width : width;
      return { x, sec, startPx, endPx, dur };
    };

    const endVideoTimelineDrag = () => {
      if (!state.isScrubbingVideo) return;
      const prevMode = state.videoScrubMode;
      state.isScrubbingVideo = false;
      state.videoScrubMode = null;

      const v = state.sourceVideo;
      if (!v) {
        render();
        return;
      }

      if (prevMode === 'end') {
        // 終了フレームプレビューから開始位置のシャッフル状態へ戻す
        try {
          if (Math.abs(v.currentTime - state.videoStartTime) > 0.005) {
            v.currentTime = state.videoStartTime;
          }
        } catch (_) {
          // ignore
        }
        render();
        drawVideoTimeline();
      } else {
        try {
          if (Math.abs(v.currentTime - state.videoStartTime) > 0.005) {
            v.currentTime = state.videoStartTime;
          } else if (v.readyState >= 2) {
            captureVideoFrame(v);
          } else {
            render();
          }
        } catch (_) {
          render();
        }
        drawVideoTimeline();
      }
    };

    videoTimelineCanvas.addEventListener('pointerdown', (e) => {
      if (!state.sourceVideo || state.videoDuration <= 0) return;
      const { x, sec, startPx, endPx } = getVideoTimelineMetrics(e);
      const hitThreshold = e.pointerType === 'touch' ? 22 : 11;
      const distStart = Math.abs(x - startPx);
      const distEnd = Math.abs(x - endPx);

      state.isScrubbingVideo = true;
      if (distStart <= hitThreshold && distStart <= distEnd) {
        state.videoScrubMode = 'start';
        applyVideoRange(sec, state.videoEndTime, sec);
      } else if (distEnd <= hitThreshold) {
        state.videoScrubMode = 'end';
        applyVideoRange(state.videoStartTime, sec, sec);
      } else {
        state.videoScrubMode = 'range';
        videoAnchorSec = sec;
        const v = state.sourceVideo;
        try {
          v.currentTime = sec;
        } catch (_) {
          // ignore
        }
        render();
        drawVideoTimeline();
      }

      if (videoTimelineCanvas.setPointerCapture) {
        videoTimelineCanvas.setPointerCapture(e.pointerId);
      }
      e.preventDefault();
    });

    videoTimelineCanvas.addEventListener('pointermove', (e) => {
      if (!state.sourceVideo || state.videoDuration <= 0) return;
      const { x, sec, startPx, endPx, dur } = getVideoTimelineMetrics(e);

      if (!state.videoScrubMode) {
        const nearHandle = Math.abs(x - startPx) <= 11 || Math.abs(x - endPx) <= 11;
        videoTimelineCanvas.style.cursor = nearHandle ? 'ew-resize' : 'crosshair';
        return;
      }

      const minLen = Math.min(0.1, dur);
      if (state.videoScrubMode === 'start') {
        const nextStart = Math.max(0, Math.min(state.videoEndTime - minLen, sec));
        applyVideoRange(nextStart, state.videoEndTime, nextStart);
      } else if (state.videoScrubMode === 'end') {
        const nextEnd = Math.min(dur, Math.max(state.videoStartTime + minLen, sec));
        applyVideoRange(state.videoStartTime, nextEnd, nextEnd);
      } else if (state.videoScrubMode === 'range') {
        const a = Math.min(videoAnchorSec, sec);
        const b = Math.max(videoAnchorSec, sec);
        if (b - a >= minLen) {
          applyVideoRange(a, b, sec);
        }
      }
    });

    videoTimelineCanvas.addEventListener('pointerup', endVideoTimelineDrag);
    videoTimelineCanvas.addEventListener('pointercancel', endVideoTimelineDrag);

    videoStartNumber.addEventListener('change', () => {
      state.isScrubbingVideo = false;
      state.videoScrubMode = null;
      const nextStart = parseFloat(videoStartNumber.value);
      const nextEnd = Math.max(nextStart + 0.1, state.videoEndTime);
      applyVideoRange(nextStart, nextEnd, nextStart);
    });

    videoEndNumber.addEventListener('change', () => {
      state.isScrubbingVideo = false;
      state.videoScrubMode = null;
      const nextEnd = parseFloat(videoEndNumber.value);
      applyVideoRange(state.videoStartTime, nextEnd, null);
    });

    videoDurationNumber.addEventListener('change', () => {
      state.isScrubbingVideo = false;
      state.videoScrubMode = null;
      const dur = parseFloat(videoDurationNumber.value);
      if (Number.isFinite(dur)) {
        applyVideoRange(state.videoStartTime, state.videoStartTime + dur, null);
      }
    });

    // Post-sort swap media controls
    switchAfterSortCheck.addEventListener('change', () => {
      state.switchAfterSort = switchAfterSortCheck.checked;
      afterMediaSection.classList.toggle('hidden', !state.switchAfterSort);
      if (state.switchAfterSort) {
        drawAfterVideoTimeline();
      }
      updateUIStatus();
      render();
    });

    wireDropzone(afterMediaDropzone, afterMediaInput, loadAfterMediaFile);

    let afterVideoAnchorSec = 0;

    const getAfterTimelineMetrics = (e) => {
      const rect = afterVideoTimelineCanvas.getBoundingClientRect();
      const width = Math.max(1, rect.width);
      const x = Math.max(0, Math.min(width, e.clientX - rect.left));
      const dur = state.afterVideoDuration;
      const sec = (x / width) * dur;
      const startPx = dur > 0 ? (state.afterVideoStartTime / dur) * width : 0;
      const endPx = dur > 0 ? (state.afterVideoEndTime / dur) * width : width;
      return { x, sec, startPx, endPx, dur };
    };

    const endAfterTimelineDrag = () => {
      if (!state.isScrubbingAfterVideo) return;
      const prevMode = state.afterVideoScrubMode;
      state.isScrubbingAfterVideo = false;
      state.afterVideoScrubMode = null;

      const v = state.afterVideo;
      if (!v) {
        render();
        return;
      }

      if (prevMode === 'end') {
        try {
          if (Math.abs(v.currentTime - state.afterVideoStartTime) > 0.005) {
            v.currentTime = state.afterVideoStartTime;
          }
        } catch (_) {
          // ignore
        }
        render();
        drawAfterVideoTimeline();
      } else {
        try {
          if (Math.abs(v.currentTime - state.afterVideoStartTime) > 0.005) {
            v.currentTime = state.afterVideoStartTime;
          } else if (v.readyState >= 2) {
            captureAfterVideoFrame(v);
          } else {
            render();
          }
        } catch (_) {
          render();
        }
        drawAfterVideoTimeline();
      }
    };

    afterVideoTimelineCanvas.addEventListener('pointerdown', (e) => {
      if (!state.afterVideo || state.afterVideoDuration <= 0) return;
      const { x, sec, startPx, endPx } = getAfterTimelineMetrics(e);
      const hitThreshold = e.pointerType === 'touch' ? 22 : 11;
      const distStart = Math.abs(x - startPx);
      const distEnd = Math.abs(x - endPx);

      state.isScrubbingAfterVideo = true;
      if (distStart <= hitThreshold && distStart <= distEnd) {
        state.afterVideoScrubMode = 'start';
        applyAfterVideoRange(sec, state.afterVideoEndTime, sec);
      } else if (distEnd <= hitThreshold) {
        state.afterVideoScrubMode = 'end';
        applyAfterVideoRange(state.afterVideoStartTime, sec, sec);
      } else {
        state.afterVideoScrubMode = 'range';
        afterVideoAnchorSec = sec;
        const v = state.afterVideo;
        try {
          v.currentTime = sec;
        } catch (_) {
          // ignore
        }
        render();
        drawAfterVideoTimeline();
      }

      if (afterVideoTimelineCanvas.setPointerCapture) {
        afterVideoTimelineCanvas.setPointerCapture(e.pointerId);
      }
      e.preventDefault();
    });

    afterVideoTimelineCanvas.addEventListener('pointermove', (e) => {
      if (!state.afterVideo || state.afterVideoDuration <= 0) return;
      const { x, sec, startPx, endPx, dur } = getAfterTimelineMetrics(e);

      if (!state.afterVideoScrubMode) {
        const nearHandle = Math.abs(x - startPx) <= 11 || Math.abs(x - endPx) <= 11;
        afterVideoTimelineCanvas.style.cursor = nearHandle ? 'ew-resize' : 'crosshair';
        return;
      }

      const minLen = Math.min(0.1, dur);
      if (state.afterVideoScrubMode === 'start') {
        const nextStart = Math.max(0, Math.min(state.afterVideoEndTime - minLen, sec));
        applyAfterVideoRange(nextStart, state.afterVideoEndTime, nextStart);
      } else if (state.afterVideoScrubMode === 'end') {
        const nextEnd = Math.min(dur, Math.max(state.afterVideoStartTime + minLen, sec));
        applyAfterVideoRange(state.afterVideoStartTime, nextEnd, nextEnd);
      } else if (state.afterVideoScrubMode === 'range') {
        const a = Math.min(afterVideoAnchorSec, sec);
        const b = Math.max(afterVideoAnchorSec, sec);
        if (b - a >= minLen) {
          applyAfterVideoRange(a, b, sec);
        }
      }
    });

    afterVideoTimelineCanvas.addEventListener('pointerup', endAfterTimelineDrag);
    afterVideoTimelineCanvas.addEventListener('pointercancel', endAfterTimelineDrag);

    afterVideoStartNumber.addEventListener('change', () => {
      state.isScrubbingAfterVideo = false;
      state.afterVideoScrubMode = null;
      const nextStart = parseFloat(afterVideoStartNumber.value);
      const nextEnd = Math.max(nextStart + 0.1, state.afterVideoEndTime);
      applyAfterVideoRange(nextStart, nextEnd, nextStart);
    });

    afterVideoEndNumber.addEventListener('change', () => {
      state.isScrubbingAfterVideo = false;
      state.afterVideoScrubMode = null;
      const nextEnd = parseFloat(afterVideoEndNumber.value);
      applyAfterVideoRange(state.afterVideoStartTime, nextEnd, null);
    });

    afterVideoDurationNumber.addEventListener('change', () => {
      state.isScrubbingAfterVideo = false;
      state.afterVideoScrubMode = null;
      const dur = parseFloat(afterVideoDurationNumber.value);
      if (Number.isFinite(dur)) {
        applyAfterVideoRange(state.afterVideoStartTime, state.afterVideoStartTime + dur, null);
      }
    });

    imageFitSelect.addEventListener('change', () => {
      state.imageFit = imageFitSelect.value;
      rebuildPreparedImage();
      render();
    });

    // Audio controls
    wireDropzone(audioDropzone, audioInput, loadAudioFile);

    btnPreviewAudio.addEventListener('click', () => {
      soundEngine.unlockSync();
      if (soundEngine.isPreviewing()) {
        soundEngine.stopPreview();
      } else {
        soundEngine.previewTrimmedSample(updateAudioPreviewButton);
      }
    });

    btnClearAudio.addEventListener('click', () => {
      soundEngine.clearSample();
      updateAudioPreviewButton(false);
      audioFileName.textContent = '音声を選ぶ';
      audioLoadedSection.classList.add('hidden');
      const sampleOpt = soundModeSelect.querySelector('option[value="sample"]');
      if (sampleOpt) sampleOpt.disabled = true;
      soundModeSelect.value = soundEngine.mode;
      updateAudioDurationLabel();
      soundEngine.drawWaveform(waveformCanvas, state.sliceCount);
    });

    const handleTrimChange = () => {
      const s = parseFloat(trimStartInput.value) || 0;
      const e = parseFloat(trimEndInput.value) || 0.1;
      applyAudioTrim(s, e);
    };
    trimStartInput.addEventListener('change', handleTrimChange);
    trimEndInput.addEventListener('change', handleTrimChange);

    // 波形上での開始・終点ドラッグ選択
    let waveDragMode = null; // 'start' | 'end' | 'range' | null
    let waveAnchorSec = 0;

    const getWaveMetrics = (e) => {
      const rect = waveformCanvas.getBoundingClientRect();
      const width = Math.max(1, rect.width);
      const x = Math.max(0, Math.min(width, e.clientX - rect.left));
      const dur = soundEngine.buffer ? soundEngine.buffer.duration : 0;
      const sec = (x / width) * dur;
      const startPx = dur > 0 ? (soundEngine.trimStart / dur) * width : 0;
      const endPx = dur > 0 ? (soundEngine.trimEnd / dur) * width : width;
      return { x, sec, startPx, endPx, dur };
    };

    waveformCanvas.addEventListener('pointerdown', (e) => {
      if (!soundEngine.hasSample()) return;
      const { x, sec, startPx, endPx } = getWaveMetrics(e);
      const hitThreshold = e.pointerType === 'touch' ? 22 : 11;
      const distStart = Math.abs(x - startPx);
      const distEnd = Math.abs(x - endPx);

      if (distStart <= hitThreshold && distStart <= distEnd) {
        waveDragMode = 'start';
      } else if (distEnd <= hitThreshold) {
        waveDragMode = 'end';
      } else {
        waveDragMode = 'range';
        waveAnchorSec = sec;
      }

      if (waveformCanvas.setPointerCapture) {
        waveformCanvas.setPointerCapture(e.pointerId);
      }
      e.preventDefault();
    });

    waveformCanvas.addEventListener('pointermove', (e) => {
      if (!soundEngine.hasSample()) return;
      const { x, sec, startPx, endPx, dur } = getWaveMetrics(e);

      if (!waveDragMode) {
        const nearHandle = Math.abs(x - startPx) <= 11 || Math.abs(x - endPx) <= 11;
        waveformCanvas.style.cursor = nearHandle ? 'ew-resize' : 'crosshair';
        return;
      }

      if (waveDragMode === 'start') {
        const nextStart = Math.max(0, Math.min(soundEngine.trimEnd - 0.05, sec));
        applyAudioTrim(nextStart, soundEngine.trimEnd);
      } else if (waveDragMode === 'end') {
        const nextEnd = Math.min(dur, Math.max(soundEngine.trimStart + 0.05, sec));
        applyAudioTrim(soundEngine.trimStart, nextEnd);
      } else if (waveDragMode === 'range') {
        const a = Math.min(waveAnchorSec, sec);
        const b = Math.max(waveAnchorSec, sec);
        if (b - a >= 0.05) {
          applyAudioTrim(a, b);
        }
      }
    });

    const endWaveDrag = () => {
      waveDragMode = null;
    };
    waveformCanvas.addEventListener('pointerup', endWaveDrag);
    waveformCanvas.addEventListener('pointercancel', endWaveDrag);

    slicePlayModeSelect.addEventListener('change', () => {
      soundEngine.setSlicePlayMode(slicePlayModeSelect.value);
    });

    soundModeSelect.addEventListener('change', () => {
      soundEngine.setMode(soundModeSelect.value);
    });

    volumeSlider.addEventListener('input', () => {
      const val = parseInt(volumeSlider.value, 10);
      volumeValue.textContent = `${val}%`;
      soundEngine.setVolume(val / 100);
    });

    // Sort controls
    algorithmSelect.addEventListener('change', () => {
      state.algorithmId = algorithmSelect.value;
      updateHeaderBadges();
      regenerateShuffle(false);
    });

    const applySliceCount = (rawVal) => {
      const clamped = Math.max(2, Math.min(512, parseInt(rawVal, 10) || 48));
      state.sliceCount = clamped;
      sliceCountRange.value = String(Math.min(256, clamped));
      sliceCountNumber.value = String(clamped);
      updateHeaderBadges();
      updateAudioDurationLabel();
      regenerateShuffle(true);
    };
    sliceCountRange.addEventListener('input', () => applySliceCount(sliceCountRange.value));
    sliceCountNumber.addEventListener('change', () => applySliceCount(sliceCountNumber.value));

    shufflePatternSelect.addEventListener('change', () => {
      state.shufflePattern = shufflePatternSelect.value;
      regenerateShuffle(true);
    });

    speedModeSelect.addEventListener('change', () => {
      state.speedMode = speedModeSelect.value;
      const isDuration = state.speedMode === 'duration';
      targetDurationField.classList.toggle('hidden', !isDuration);
      stepsPerSecField.classList.toggle('hidden', isDuration);
    });

    targetDurationSlider.addEventListener('input', () => {
      state.targetDuration = parseFloat(targetDurationSlider.value);
      targetDurationValue.textContent = state.targetDuration.toFixed(1);
    });

    stepsPerSecSlider.addEventListener('input', () => {
      state.stepsPerSec = parseInt(stepsPerSecSlider.value, 10);
      stepsPerSecValue.textContent = String(state.stepsPerSec);
    });

    includeCompareCheck.addEventListener('change', () => {
      state.includeCompare = includeCompareCheck.checked;
      regenerateShuffle(false);
    });

    sweepDurationSlider.addEventListener('input', () => {
      state.sweepDuration = parseFloat(sweepDurationSlider.value);
      sweepDurationValue.textContent = state.sweepDuration.toFixed(1);
    });

    syncSweepAudioCheck.addEventListener('change', () => {
      state.syncSweepAudio = syncSweepAudioCheck.checked;
    });

    // Output / Resolution controls
    const applyResolution = (w, h, syncPreset = true) => {
      if (state.isRecording) return;
      const cw = Math.max(160, Math.min(3840, Math.round(w / 2) * 2));
      const ch = Math.max(160, Math.min(2160, Math.round(h / 2) * 2));
      state.width = cw;
      state.height = ch;
      widthInput.value = String(cw);
      heightInput.value = String(ch);

      if (syncPreset) {
        const key = `${cw}x${ch}`;
        const exists = Array.from(resolutionPresetSelect.options).some((o) => o.value === key);
        resolutionPresetSelect.value = exists ? key : 'custom';
      }

      updateHeaderBadges();
      rebuildPreparedImage();
      render();
    };

    resolutionPresetSelect.addEventListener('change', () => {
      const val = resolutionPresetSelect.value;
      if (val === 'custom') return;
      const [w, h] = val.split('x').map((n) => parseInt(n, 10));
      applyResolution(w, h, false);
    });

    widthInput.addEventListener('change', () => {
      applyResolution(parseInt(widthInput.value, 10) || 1280, state.height, true);
    });
    heightInput.addEventListener('change', () => {
      applyResolution(state.width, parseInt(heightInput.value, 10) || 720, true);
    });

    fpsSelect.addEventListener('change', () => {
      state.fps = parseInt(fpsSelect.value, 10) || 60;
      updateHeaderBadges();
    });

    introDelayInput.addEventListener('change', () => {
      state.introDelay = Math.max(0, Math.min(5, parseFloat(introDelayInput.value) || 0));
      introDelayInput.value = state.introDelay.toFixed(1);
    });

    outroDelayInput.addEventListener('change', () => {
      state.outroDelay = Math.max(0, Math.min(5, parseFloat(outroDelayInput.value) || 0));
      outroDelayInput.value = state.outroDelay.toFixed(1);
    });

    highlightOpacitySlider.addEventListener('input', () => {
      const val = parseInt(highlightOpacitySlider.value, 10);
      highlightOpacityValue.textContent = String(val);
      state.highlightOpacity = val / 100;
      render();
    });

    exportFormatSelect.addEventListener('change', () => {
      state.exportFormat = exportFormatSelect.value;
    });

    showGridCheck.addEventListener('change', () => {
      state.showGrid = showGridCheck.checked;
      render();
    });

    // Keyboard shortcut: Space to Play/Pause
    window.addEventListener('keydown', (e) => {
      if (
        e.code === 'Space' &&
        !['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(document.activeElement?.tagName)
      ) {
        e.preventDefault();
        if (!state.isRecording) {
          btnPlayPause.click();
        }
      }
    });
  }

  // =========================================================================
  // Bootstrap
  // =========================================================================
  function init() {
    initAlgorithmsSelect();
    bindEvents();

    updateHeaderBadges();
    syncActionAvailability();
    rebuildPreparedImage();
    regenerateShuffle(true);
    soundEngine.drawWaveform(waveformCanvas, state.sliceCount);

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        if (!state.sourceImage) render();
      });
    }
  }

  init();
})();
