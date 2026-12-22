(function (root) {
  'use strict';

  // =========================================================================
  // Shared Byte Utilities
  // =========================================================================
  function concatBytes(parts) {
    let total = 0;
    for (const p of parts) total += p.byteLength;
    const out = new Uint8Array(total);
    let offset = 0;
    for (const p of parts) {
      out.set(p, offset);
      offset += p.byteLength;
    }
    return out;
  }

  function encodeAscii(str) {
    const bytes = new Uint8Array(str.length);
    for (let i = 0; i < str.length; i++) {
      bytes[i] = str.charCodeAt(i) & 0x7f;
    }
    return bytes;
  }

  function u16(v) {
    const b = new Uint8Array(2);
    new DataView(b.buffer).setUint16(0, v >>> 0, false);
    return b;
  }

  function u32(v) {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setUint32(0, v >>> 0, false);
    return b;
  }

  function i16(v) {
    const b = new Uint8Array(2);
    new DataView(b.buffer).setInt16(0, v | 0, false);
    return b;
  }

  // =========================================================================
  // Pure-JS MP4 (ISO BMFF, faststart) Muxer — H.264 (avc1) + AAC (mp4a)
  // Compatible with X (Twitter), iOS, Android, browsers, FFmpeg
  // =========================================================================
  function mp4Box(type, ...parts) {
    const body = concatBytes(parts);
    return concatBytes([u32(8 + body.byteLength), encodeAscii(type), body]);
  }

  function mp4FullBox(type, version, flags, ...parts) {
    const vf = new Uint8Array(4);
    vf[0] = version & 0xff;
    vf[1] = (flags >>> 16) & 0xff;
    vf[2] = (flags >>> 8) & 0xff;
    vf[3] = flags & 0xff;
    return mp4Box(type, vf, ...parts);
  }

  function encodeDescriptor(tag, payload) {
    const len = payload.byteLength;
    const lenBytes = [];
    let v = len;
    do {
      lenBytes.unshift(v & 0x7f);
      v >>>= 7;
    } while (v > 0);
    for (let i = 0; i < lenBytes.length - 1; i++) {
      lenBytes[i] |= 0x80;
    }
    return concatBytes([new Uint8Array([tag]), new Uint8Array(lenBytes), payload]);
  }

  function buildAudioSpecificConfig(sampleRate, channels) {
    const rates = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
    let idx = rates.indexOf(sampleRate);
    if (idx === -1) idx = 3; // 48000Hz
    const audioObjectType = 2; // AAC-LC
    const b0 = (audioObjectType << 3) | (idx >>> 1);
    const b1 = ((idx & 1) << 7) | ((channels & 0x0f) << 3);
    return new Uint8Array([b0, b1]);
  }

  function readDescriptorLength(bytes, offset) {
    let len = 0;
    let pos = offset;
    for (let i = 0; i < 4 && pos < bytes.byteLength; i++) {
      const b = bytes[pos++];
      len = (len << 7) | (b & 0x7f);
      if ((b & 0x80) === 0) {
        return { len, nextPos: pos };
      }
    }
    return null;
  }

  /**
   * WebKit Bug 302253 対策:
   * Safari の AAC AudioEncoder は ES_Descriptor (tag 0x03) ラッパーをそのまま
   * description に返すことがあるため、内部の tag 0x05 (DecoderSpecificInfo) を抽出する。
   */
  function extractAscFromEsDescriptor(bytes) {
    if (!bytes || bytes.byteLength < 6 || bytes[0] !== 0x03) return null;
    const esLen = readDescriptorLength(bytes, 1);
    if (!esLen) return null;
    let pos = esLen.nextPos;
    if (pos + 3 > bytes.byteLength) return null;
    const flags = bytes[pos + 2];
    pos += 3; // ES_ID (2) + flags (1)
    if (flags & 0x80) pos += 2; // streamDependenceFlag
    if (flags & 0x40) {
      if (pos >= bytes.byteLength) return null;
      pos += 1 + bytes[pos]; // URL_Flag
    }
    if (flags & 0x20) pos += 2; // OCRstreamFlag
    if (pos >= bytes.byteLength || bytes[pos] !== 0x04) return null;
    const decLen = readDescriptorLength(bytes, pos + 1);
    if (!decLen) return null;
    pos = decLen.nextPos + 13; // DecoderConfigDescriptor 固定ヘッダ 13B
    if (pos >= bytes.byteLength || bytes[pos] !== 0x05) return null;
    const ascLen = readDescriptorLength(bytes, pos + 1);
    if (!ascLen || ascLen.len < 2 || ascLen.nextPos + ascLen.len > bytes.byteLength) return null;
    return bytes.slice(ascLen.nextPos, ascLen.nextPos + ascLen.len);
  }

  function normalizeAudioSpecificConfig(desc, sampleRate, channels) {
    const fallback = buildAudioSpecificConfig(sampleRate, channels);
    if (!desc || desc.byteLength < 2) {
      return fallback;
    }
    let bytes = desc instanceof Uint8Array ? desc : new Uint8Array(desc);
    if (bytes[0] === 0x03 && bytes.byteLength > 2) {
      const extracted = extractAscFromEsDescriptor(bytes);
      if (extracted && extracted.byteLength >= 2) {
        bytes = extracted;
      }
    }
    // AAC-LC (audioObjectType === 2) かつ期待する sampleRate/channel ビットと一致するか検証
    if (bytes.byteLength >= 2 && bytes.byteLength <= 5 && bytes[0] === fallback[0] && (bytes[1] & 0xf8) === (fallback[1] & 0xf8)) {
      return bytes;
    }
    return fallback;
  }

  /**
   * 万が一 ADTS ヘッダ付きで AAC チャンクが返った場合に raw AAC へ変換する
   */
  function stripAdtsHeaderIfPresent(data) {
    if (!data || data.byteLength <= 7) return data;
    if (data[0] === 0xff && (data[1] & 0xf6) === 0xf0) {
      const frameLen = ((data[3] & 0x03) << 11) | (data[4] << 3) | ((data[5] & 0xe0) >>> 5);
      if (frameLen === data.byteLength) {
        const hasCrc = (data[1] & 0x01) === 0;
        const headerLen = hasCrc ? 9 : 7;
        if (data.byteLength > headerLen) {
          return data.subarray(headerLen);
        }
      }
    }
    return data;
  }

  function isAnnexBData(data) {
    if (!data || data.byteLength < 4) return false;
    return (
      (data[0] === 0 && data[1] === 0 && data[2] === 1) ||
      (data[0] === 0 && data[1] === 0 && data[2] === 0 && data[3] === 1)
    );
  }

  function splitAnnexBNals(data) {
    const nals = [];
    const len = data.byteLength;
    let i = 0;
    const findStart = (pos) => {
      for (let p = pos; p + 2 < len; p++) {
        if (data[p] === 0 && data[p + 1] === 0) {
          if (data[p + 2] === 1) return { pos: p, scLen: 3 };
          if (p + 3 < len && data[p + 2] === 0 && data[p + 3] === 1) return { pos: p, scLen: 4 };
        }
      }
      return null;
    };
    let cur = findStart(i);
    while (cur) {
      const nalStart = cur.pos + cur.scLen;
      const next = findStart(nalStart);
      const nalEnd = next ? next.pos : len;
      if (nalEnd > nalStart) {
        nals.push(data.subarray(nalStart, nalEnd));
      }
      cur = next;
    }
    return nals;
  }

  function buildAvcCFromNals(sps, pps) {
    if (!sps || !pps || sps.byteLength < 4) return null;
    return concatBytes([
      new Uint8Array([1, sps[1], sps[2], sps[3], 0xff, 0xe1]),
      u16(sps.byteLength),
      sps,
      new Uint8Array([1]),
      u16(pps.byteLength),
      pps,
    ]);
  }

  function convertAnnexBChunksToAvcc(videoChunks, existingAvcC) {
    // description があれば必ず AVCC。長さ 256〜511 の接頭辞 00 00 01 xx は Annex B 開始コードと同じ並びなので、中身で判定すると壊す
    if (existingAvcC && existingAvcC.byteLength > 0) return { videoChunks, avcC: existingAvcC };
    let avcC = null;
    let sps = null;
    let pps = null;
    const converted = videoChunks.map((c) => {
      if (!isAnnexBData(c.data)) return c;
      const nals = splitAnnexBNals(c.data);
      const parts = [];
      for (const nal of nals) {
        const nalType = nal[0] & 0x1f;
        if (nalType === 7) {
          sps = nal;
        } else if (nalType === 8) {
          pps = nal;
        } else {
          parts.push(u32(nal.byteLength), nal);
        }
      }
      if (!avcC && sps && pps) {
        avcC = buildAvcCFromNals(sps, pps);
      }
      return {
        ...c,
        data: parts.length > 0 ? concatBytes(parts) : c.data,
      };
    });
    return { videoChunks: converted, avcC };
  }

  function buildEsdsBox(audioSpecificConfig, bitrate = 192000) {
    const decSpec = encodeDescriptor(0x05, audioSpecificConfig);
    const decCfgBody = concatBytes([
      new Uint8Array([
        0x40, // objectTypeIndication: MPEG-4 Audio
        0x15, // streamType: AudioStream (5 << 2 | 1)
        0x00, 0x18, 0x00, // bufferSizeDB
      ]),
      u32(bitrate), // maxBitrate
      u32(bitrate), // avgBitrate
      decSpec,
    ]);
    const decCfg = encodeDescriptor(0x04, decCfgBody);
    const slCfg = encodeDescriptor(0x06, new Uint8Array([0x02]));
    const esDesc = encodeDescriptor(
      0x03,
      concatBytes([u16(2), new Uint8Array([0x00]), decCfg, slCfg])
    );
    return mp4FullBox('esds', 0, 0, esDesc);
  }

  function buildSttsBox(deltas) {
    const entries = [];
    for (const d of deltas) {
      const delta = Math.max(1, Math.round(d));
      if (entries.length > 0 && entries[entries.length - 1].delta === delta) {
        entries[entries.length - 1].count++;
      } else {
        entries.push({ count: 1, delta });
      }
    }
    const parts = [u32(entries.length)];
    for (const e of entries) {
      parts.push(u32(e.count), u32(e.delta));
    }
    return mp4FullBox('stts', 0, 0, ...parts);
  }

  function buildStscBox() {
    // 1 sample per chunk -> exact interleaved offset per sample in stco
    return mp4FullBox('stsc', 0, 0, u32(1), u32(1), u32(1), u32(1));
  }

  function buildStszBox(sizes) {
    const buf = new Uint8Array(8 + sizes.length * 4);
    const view = new DataView(buf.buffer);
    view.setUint32(0, 0, false); // variable sample size
    view.setUint32(4, sizes.length, false);
    for (let i = 0; i < sizes.length; i++) {
      view.setUint32(8 + i * 4, sizes[i] >>> 0, false);
    }
    return mp4FullBox('stsz', 0, 0, buf);
  }

  function buildStcoBox(offsets) {
    const buf = new Uint8Array(4 + offsets.length * 4);
    const view = new DataView(buf.buffer);
    view.setUint32(0, offsets.length, false);
    for (let i = 0; i < offsets.length; i++) {
      view.setUint32(4 + i * 4, offsets[i] >>> 0, false);
    }
    return mp4FullBox('stco', 0, 0, buf);
  }

  function buildStssBox(keyframeIndices1Based) {
    const buf = new Uint8Array(4 + keyframeIndices1Based.length * 4);
    const view = new DataView(buf.buffer);
    view.setUint32(0, keyframeIndices1Based.length, false);
    for (let i = 0; i < keyframeIndices1Based.length; i++) {
      view.setUint32(4 + i * 4, keyframeIndices1Based[i] >>> 0, false);
    }
    return mp4FullBox('stss', 0, 0, buf);
  }

  function buildUnityMatrix() {
    return concatBytes([
      u32(0x00010000), u32(0), u32(0),
      u32(0), u32(0x00010000), u32(0),
      u32(0), u32(0), u32(0x40000000),
    ]);
  }

  function buildDinfBox() {
    const urlBox = mp4FullBox('url ', 0, 1);
    const dref = mp4FullBox('dref', 0, 0, u32(1), urlBox);
    return mp4Box('dinf', dref);
  }

  /**
   * 動画(H.264 AVCC) + 音声(AAC)チャンクを faststart MP4 バイナリへマルチプレクス
   */
  function muxMP4({
    width,
    height,
    fps,
    videoChunks,      // [{ timestampUs, durationUs, isKeyframe, data: Uint8Array }]
    videoAvcC,        // Uint8Array (AVCDecoderConfigurationRecord)
    audioChunks,      // [{ timestampUs, durationUs, data: Uint8Array }]
    audioSampleRate = 48000,
    audioChannels = 2,
    audioSpecificConfig = null,
    audioBitrate = 192000,
    durationMs = 0,
  }) {
    const ftyp = mp4Box(
      'ftyp',
      encodeAscii('isom'),
      u32(0x00000200),
      encodeAscii('isom'),
      encodeAscii('iso2'),
      encodeAscii('avc1'),
      encodeAscii('mp41')
    );

    const validAudioChunks = Array.isArray(audioChunks)
      ? audioChunks.filter((c) => c && c.data && c.data.byteLength > 0)
      : [];
    const hasAudio = validAudioChunks.length > 0;

    // インターリーブ順（タイムスタンプ昇順）にサンプルを並べて mdat 内相対オフセットを計算
    const interleaved = [];
    for (let i = 0; i < videoChunks.length; i++) {
      interleaved.push({ kind: 'v', idx: i, ts: videoChunks[i].timestampUs, data: videoChunks[i].data });
    }
    if (hasAudio) {
      for (let i = 0; i < validAudioChunks.length; i++) {
        interleaved.push({ kind: 'a', idx: i, ts: validAudioChunks[i].timestampUs, data: validAudioChunks[i].data });
      }
    }
    interleaved.sort((a, b) => a.ts - b.ts || (a.kind === 'v' ? -1 : 1));

    const videoRelOffsets = new Array(videoChunks.length);
    const audioRelOffsets = hasAudio ? new Array(validAudioChunks.length) : [];
    const mdatParts = [];
    let relCursor = 0;

    for (const item of interleaved) {
      if (item.kind === 'v') {
        videoRelOffsets[item.idx] = relCursor;
      } else {
        audioRelOffsets[item.idx] = relCursor;
      }
      mdatParts.push(item.data);
      relCursor += item.data.byteLength;
    }

    // Video timing (90kHz timescale)
    const videoTimescale = 90000;
    const defaultVideoDelta = Math.max(1, Math.round(videoTimescale / fps));
    const videoDeltas = [];
    const videoSizes = [];
    const videoKeyframes = [];
    let videoTotalTicks = 0;

    for (let i = 0; i < videoChunks.length; i++) {
      const c = videoChunks[i];
      let delta;
      if (i + 1 < videoChunks.length) {
        const nextTs = videoChunks[i + 1].timestampUs;
        delta = Math.max(1, Math.round(((nextTs - c.timestampUs) * videoTimescale) / 1_000_000));
      } else if (c.durationUs && c.durationUs > 0) {
        delta = Math.max(1, Math.round((c.durationUs * videoTimescale) / 1_000_000));
      } else {
        delta = defaultVideoDelta;
      }
      videoDeltas.push(delta);
      videoTotalTicks += delta;
      videoSizes.push(c.data.byteLength);
      if (c.isKeyframe || i === 0) {
        videoKeyframes.push(i + 1);
      }
    }

    const videoDurationMs = Math.max(1, Math.round((videoTotalTicks / videoTimescale) * 1000));

    // Audio timing (sampleRate timescale, AAC-LC は常に 1024 samples/frame)
    const audioTimescale = audioSampleRate;
    const audioDeltas = [];
    const audioSizes = [];
    let audioTotalTicks = 0;
    if (hasAudio) {
      for (let i = 0; i < validAudioChunks.length; i++) {
        const c = validAudioChunks[i];
        const delta = 1024;
        audioDeltas.push(delta);
        audioTotalTicks += delta;
        audioSizes.push(c.data.byteLength);
      }
    }
    const audioDurationMs = hasAudio ? Math.max(1, Math.round((audioTotalTicks / audioTimescale) * 1000)) : 0;
    const movieDurationMs = Math.max(durationMs, videoDurationMs, audioDurationMs, 1);

    const avcCBox = mp4Box('avcC', videoAvcC);
    const colrBox = mp4Box(
      'colr',
      encodeAscii('nclx'),
      u16(1), // BT.709 primaries
      u16(1), // BT.709 transfer
      u16(1), // BT.709 matrix
      new Uint8Array([0x00]) // limited range
    );

    const avc1Entry = mp4Box(
      'avc1',
      new Uint8Array(6), // reserved
      u16(1),            // data_reference_index
      new Uint8Array(16), // pre_defined + reserved
      u16(width),
      u16(height),
      u32(0x00480000),   // horizresolution 72dpi
      u32(0x00480000),   // vertresolution 72dpi
      u32(0),            // reserved
      u16(1),            // frame_count
      new Uint8Array(32), // compressorname
      u16(0x0018),       // depth = 24
      i16(-1),           // pre_defined = -1
      avcCBox,
      colrBox
    );
    const videoStsd = mp4FullBox('stsd', 0, 0, u32(1), avc1Entry);
    const videoStts = buildSttsBox(videoDeltas);
    const videoStss = buildStssBox(videoKeyframes);
    const videoStsc = buildStscBox();
    const videoStsz = buildStszBox(videoSizes);

    let audioStsd = null;
    let audioStts = null;
    let audioStsc = null;
    let audioStsz = null;
    if (hasAudio) {
      const asc = normalizeAudioSpecificConfig(audioSpecificConfig, audioSampleRate, audioChannels);
      const mp4aEntry = mp4Box(
        'mp4a',
        new Uint8Array(6), // reserved
        u16(1),            // data_reference_index
        new Uint8Array(8), // reserved
        u16(audioChannels),
        u16(16),           // sampleSize
        u16(0),
        u16(0),
        u32((audioSampleRate & 0xffff) << 16),
        buildEsdsBox(asc, audioBitrate)
      );
      audioStsd = mp4FullBox('stsd', 0, 0, u32(1), mp4aEntry);
      audioStts = buildSttsBox(audioDeltas);
      audioStsc = buildStscBox();
      audioStsz = buildStszBox(audioSizes);
    }

    const buildMoov = (mdatDataStartOffset) => {
      const mvhd = mp4FullBox(
        'mvhd', 0, 0,
        u32(0), u32(0),        // creation/modification time
        u32(1000),             // timescale 1000 (1ms)
        u32(movieDurationMs),
        u32(0x00010000),       // rate 1.0
        u16(0x0100),           // volume 1.0
        new Uint8Array(10),    // reserved
        buildUnityMatrix(),
        new Uint8Array(24),    // pre_defined
        u32(hasAudio ? 3 : 2)  // next_track_ID
      );

      const vOffsets = videoRelOffsets.map((o) => mdatDataStartOffset + o);
      const vStbl = mp4Box('stbl', videoStsd, videoStts, videoStss, videoStsc, videoStsz, buildStcoBox(vOffsets));
      const vMinf = mp4Box('minf', mp4FullBox('vmhd', 0, 1, new Uint8Array(8)), buildDinfBox(), vStbl);
      const vMdhd = mp4FullBox('mdhd', 0, 0, u32(0), u32(0), u32(videoTimescale), u32(videoTotalTicks), u16(0x55c4), u16(0));
      const vHdlr = mp4FullBox('hdlr', 0, 0, u32(0), encodeAscii('vide'), new Uint8Array(12), encodeAscii('VideoHandler\0'));
      const vMdia = mp4Box('mdia', vMdhd, vHdlr, vMinf);
      const vTkhd = mp4FullBox(
        'tkhd', 0, 3,
        u32(0), u32(0),
        u32(1), u32(0),
        u32(videoDurationMs),
        new Uint8Array(8),
        u16(0), u16(0), u16(0), u16(0),
        buildUnityMatrix(),
        u32(width << 16),
        u32(height << 16)
      );
      const vTrak = mp4Box('trak', vTkhd, vMdia);

      const moovParts = [mvhd, vTrak];

      if (hasAudio) {
        const aOffsets = audioRelOffsets.map((o) => mdatDataStartOffset + o);
        const aStbl = mp4Box('stbl', audioStsd, audioStts, audioStsc, audioStsz, buildStcoBox(aOffsets));
        const aMinf = mp4Box('minf', mp4FullBox('smhd', 0, 0, new Uint8Array(4)), buildDinfBox(), aStbl);
        const aMdhd = mp4FullBox('mdhd', 0, 0, u32(0), u32(0), u32(audioTimescale), u32(audioTotalTicks), u16(0x55c4), u16(0));
        const aHdlr = mp4FullBox('hdlr', 0, 0, u32(0), encodeAscii('soun'), new Uint8Array(12), encodeAscii('SoundHandler\0'));
        const aMdia = mp4Box('mdia', aMdhd, aHdlr, aMinf);
        const aTkhd = mp4FullBox(
          'tkhd', 0, 3,
          u32(0), u32(0),
          u32(2), u32(0),
          u32(audioDurationMs),
          new Uint8Array(8),
          u16(0), u16(0), u16(0x0100), u16(0),
          buildUnityMatrix(),
          u32(0), u32(0)
        );
        const aTrak = mp4Box('trak', aTkhd, aMdia);
        moovParts.push(aTrak);
      }

      return mp4Box('moov', ...moovParts);
    };

    // 2パスで正確な faststart (ftyp + moov + mdat) オフセットを確定
    const dummyMoov = buildMoov(0);
    const mdatDataStart = ftyp.byteLength + dummyMoov.byteLength + 8;
    const finalMoov = buildMoov(mdatDataStart);
    const mdat = concatBytes([u32(8 + relCursor), encodeAscii('mdat'), ...mdatParts]);

    return concatBytes([ftyp, finalMoov, mdat]);
  }

  // =========================================================================
  // Minimal Pure-JS WebM (EBML / Matroska) Muxer — VP9/VP8 + Opus
  // =========================================================================
  function encodeVint(value) {
    let length = 1;
    while (length < 8 && value >= Math.pow(2, 7 * length) - 1) {
      length++;
    }
    const bytes = new Uint8Array(length);
    let v = value;
    for (let i = length - 1; i >= 0; i--) {
      bytes[i] = v & 0xff;
      v = Math.floor(v / 256);
    }
    bytes[0] |= 1 << (8 - length);
    return bytes;
  }

  function encodeId(id) {
    const out = [];
    let v = id;
    while (v > 0) {
      out.unshift(v & 0xff);
      v = Math.floor(v / 256);
    }
    return new Uint8Array(out);
  }

  function encodeUint(value) {
    if (value === 0) return new Uint8Array([0]);
    const out = [];
    let v = Math.floor(value);
    while (v > 0) {
      out.unshift(v & 0xff);
      v = Math.floor(v / 256);
    }
    return new Uint8Array(out);
  }

  function encodeFloat64(value) {
    const buf = new ArrayBuffer(8);
    new DataView(buf).setFloat64(0, value, false);
    return new Uint8Array(buf);
  }

  function ebmlElement(id, payload) {
    const idBytes = encodeId(id);
    const data = payload instanceof Uint8Array ? payload : concatBytes(payload);
    const sizeBytes = encodeVint(data.byteLength);
    return concatBytes([idBytes, sizeBytes, data]);
  }

  function buildOpusHead(channels, sampleRate, preSkip = 312) {
    const buf = new ArrayBuffer(19);
    const view = new DataView(buf);
    const bytes = new Uint8Array(buf);
    const magic = 'OpusHead';
    for (let i = 0; i < 8; i++) bytes[i] = magic.charCodeAt(i);
    view.setUint8(8, 1);
    view.setUint8(9, channels);
    view.setUint16(10, preSkip, true);
    view.setUint32(12, sampleRate, true);
    view.setInt16(16, 0, true);
    view.setUint8(18, 0);
    return bytes;
  }

  function buildSimpleBlock(trackNumber, relTimeMs, isKeyframe, data) {
    const header = new Uint8Array(4);
    header[0] = 0x80 | (trackNumber & 0x7f);
    const rt = Math.max(-32768, Math.min(32767, Math.round(relTimeMs)));
    header[1] = (rt >> 8) & 0xff;
    header[2] = rt & 0xff;
    header[3] = isKeyframe ? 0x80 : 0x00;
    return ebmlElement(0xa3, [header, data]);
  }

  function muxWebM({
    width,
    height,
    fps,
    videoCodecId,
    videoChunks,
    audioChunks,
    audioSampleRate = 48000,
    audioChannels = 2,
    audioCodecPrivate = null,
    durationMs = 0,
  }) {
    const ebmlHeader = ebmlElement(0x1a45dfa3, [
      ebmlElement(0x4286, encodeUint(1)),
      ebmlElement(0x42f7, encodeUint(1)),
      ebmlElement(0x42f2, encodeUint(4)),
      ebmlElement(0x42f3, encodeUint(8)),
      ebmlElement(0x4282, encodeAscii('webm')),
      ebmlElement(0x4287, encodeUint(4)),
      ebmlElement(0x4285, encodeUint(2)),
    ]);

    const allEvents = [];
    let maxMs = durationMs;

    for (const vc of videoChunks) {
      const ms = Math.max(0, Math.round(vc.timestampUs / 1000));
      if (ms > maxMs) maxMs = ms;
      allEvents.push({ track: 1, ms, key: Boolean(vc.isKeyframe), data: vc.data });
    }
    for (const ac of audioChunks || []) {
      const ms = Math.max(0, Math.round(ac.timestampUs / 1000));
      if (ms > maxMs) maxMs = ms;
      allEvents.push({ track: 2, ms, key: true, data: ac.data });
    }

    allEvents.sort((a, b) => a.ms - b.ms || a.track - b.track);

    const hasAudio = Boolean(audioChunks && audioChunks.length > 0);

    const info = ebmlElement(0x1549a966, [
      ebmlElement(0x2ad7b1, encodeUint(1000000)),
      ebmlElement(0x4489, encodeFloat64(Math.max(1, maxMs))),
      ebmlElement(0x4d80, encodeAscii('SORT')),
      ebmlElement(0x5741, encodeAscii('SORT')),
    ]);

    const trackEntries = [
      ebmlElement(0xae, [
        ebmlElement(0xd7, encodeUint(1)),
        ebmlElement(0x73c5, encodeUint(1)),
        ebmlElement(0x83, encodeUint(1)),
        ebmlElement(0x86, encodeAscii(videoCodecId || 'V_VP9')),
        ebmlElement(0x23e383, encodeUint(Math.round(1e9 / fps))),
        ebmlElement(0xe0, [
          ebmlElement(0xb0, encodeUint(width)),
          ebmlElement(0xba, encodeUint(height)),
        ]),
      ]),
    ];

    if (hasAudio) {
      const codecPrivate =
        audioCodecPrivate && audioCodecPrivate.byteLength > 0
          ? new Uint8Array(audioCodecPrivate)
          : buildOpusHead(audioChannels, audioSampleRate);
      trackEntries.push(
        ebmlElement(0xae, [
          ebmlElement(0xd7, encodeUint(2)),
          ebmlElement(0x73c5, encodeUint(2)),
          ebmlElement(0x83, encodeUint(2)),
          ebmlElement(0x86, encodeAscii('A_OPUS')),
          ebmlElement(0x63a2, codecPrivate),
          ebmlElement(0x56aa, encodeUint(6500000)),
          ebmlElement(0x56bb, encodeUint(80000000)),
          ebmlElement(0xe1, [
            ebmlElement(0xb5, encodeFloat64(audioSampleRate)),
            ebmlElement(0x9f, encodeUint(audioChannels)),
            ebmlElement(0x6264, encodeUint(16)),
          ]),
        ])
      );
    }

    const tracks = ebmlElement(0x1654ae6b, trackEntries);

    const clusters = [];
    let clusterStartMs = 0;
    let clusterBlocks = [];

    const flushCluster = () => {
      if (clusterBlocks.length === 0) return;
      clusters.push(
        ebmlElement(0x1f43b675, [
          ebmlElement(0xe7, encodeUint(clusterStartMs)),
          ...clusterBlocks,
        ])
      );
      clusterBlocks = [];
    };

    for (const ev of allEvents) {
      const needNew =
        clusterBlocks.length === 0 ||
        (ev.track === 1 && ev.key && ev.ms - clusterStartMs >= 1000) ||
        ev.ms - clusterStartMs >= 5000 ||
        ev.ms < clusterStartMs;

      if (needNew) {
        flushCluster();
        clusterStartMs = ev.ms;
      }

      clusterBlocks.push(buildSimpleBlock(ev.track, ev.ms - clusterStartMs, ev.key, ev.data));
    }
    flushCluster();

    const segment = ebmlElement(0x18538067, [info, tracks, ...clusters]);
    return concatBytes([ebmlHeader, segment]);
  }

  // =========================================================================
  // Offline Audio Rendering (OfflineAudioContext)
  // =========================================================================
  async function renderOfflineAudioBuffer({
    totalDuration,
    sampleRate,
    soundMode,
    volume,
    sampleBuffer,
    trimStart,
    trimEnd,
    slicePlayMode,
    sliceCount,
    sortAudioEvents,
    sweepInfo,
    videoAudioBuffer,
    videoStartOffset,
    videoPlayStart,
    videoPlayDuration,
    logFn = null,
  }) {
    const OfflineCtx = root.OfflineAudioContext || root.webkitOfflineAudioContext;
    if (!OfflineCtx || totalDuration <= 0) return null;

    const totalSamples = Math.max(1, Math.ceil((totalDuration + 0.05) * sampleRate));
    if (logFn) logFn('audio-render', 'create OfflineAudioContext', { totalSamples, sampleRate });
    const ctx = new OfflineCtx(2, totalSamples, sampleRate);

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -12;
    compressor.knee.value = 18;
    compressor.ratio.value = 8;
    compressor.attack.value = 0.002;
    compressor.release.value = 0.08;

    const masterGain = ctx.createGain();
    masterGain.gain.value = Math.max(0, Math.min(1, volume));

    compressor.connect(masterGain);
    masterGain.connect(ctx.destination);

    const trimDur = sampleBuffer ? Math.max(0.05, trimEnd - trimStart) : 0;

    if (soundMode !== 'none' && volume > 0.001) {
      let lastScheduledTime = -1;
      const squareVoices = [];
      let nextSquareVoice = 0;

      for (const ev of sortAudioEvents) {
        const now = ev.time;
        if (now - lastScheduledTime < 0.012) continue;
        lastScheduledTime = now;

        const clampedVal = Math.max(0, Math.min(sliceCount - 1, ev.value));

        if (soundMode === 'sample' && sampleBuffer) {
          const sliceDur = trimDur / sliceCount;
          const offset = trimStart + clampedVal * sliceDur;
          const maxAvailable = Math.max(0.01, sampleBuffer.duration - offset);
          let playDur;
          if (slicePlayMode === 'exact') {
            playDur = Math.min(maxAvailable, Math.max(0.025, sliceDur));
          } else {
            const target = Math.max(0.045, Math.min(0.18, Math.max(sliceDur, ev.stepDuration * 1.4)));
            playDur = Math.min(maxAvailable, target);
          }

          const src = ctx.createBufferSource();
          src.buffer = sampleBuffer;

          const gain = ctx.createGain();
          const fadeIn = Math.min(0.004, playDur * 0.2);
          const fadeOut = Math.min(0.014, playDur * 0.35);
          gain.gain.setValueAtTime(0.0001, now);
          gain.gain.linearRampToValueAtTime(1.0, now + fadeIn);
          if (playDur > fadeIn + fadeOut) {
            gain.gain.setValueAtTime(1.0, now + playDur - fadeOut);
          }
          gain.gain.linearRampToValueAtTime(0.0001, now + playDur);

          src.connect(gain);
          gain.connect(compressor);
          src.start(now, offset, playDur + 0.01);
        } else {
          const ratio = sliceCount > 1 ? clampedVal / (sliceCount - 1) : 0.5;
          const freq = 130 * Math.pow(10, ratio);
          const dur = Math.max(0.03, Math.min(0.085, ev.stepDuration * 1.15));

          // 数千個の OscillatorNode を張るとモバイル Chrome の OfflineAudioContext が 20 秒超ハングするため
          // 最大 8 ボイスのプールを使い回す（最小間隔 12ms × 8 = 96ms > 最大長 85ms のため同一ボイスで重ならない）
          let voice = squareVoices[nextSquareVoice];
          if (!voice) {
            const osc = ctx.createOscillator();
            osc.type = 'square';
            const gain = ctx.createGain();
            gain.gain.setValueAtTime(0, 0);
            osc.connect(gain);
            gain.connect(masterGain);
            voice = { osc, gain, firstStart: now, lastEnd: now + dur };
            squareVoices[nextSquareVoice] = voice;
          }
          voice.osc.frequency.setValueAtTime(freq, now);
          voice.gain.gain.setValueAtTime(0.16, now);
          voice.gain.gain.setValueAtTime(0, now + dur);
          voice.lastEnd = now + dur;
          nextSquareVoice = (nextSquareVoice + 1) % 8;
        }
      }

      for (const voice of squareVoices) {
        if (voice) {
          voice.osc.start(voice.firstStart);
          voice.osc.stop(voice.lastEnd);
        }
      }

      if (sweepInfo && sweepInfo.duration > 0) {
        const t0 = sweepInfo.startTime;
        const sweepDur = sweepInfo.duration;

        if (soundMode === 'sample' && sampleBuffer) {
          const rate = Math.max(0.25, Math.min(4, trimDur / sweepDur));
          const playDur = trimDur / rate;

          const src = ctx.createBufferSource();
          src.buffer = sampleBuffer;
          src.playbackRate.setValueAtTime(rate, t0);

          const gain = ctx.createGain();
          const edgeFade = Math.min(0.004, playDur * 0.15);
          gain.gain.setValueAtTime(0.0001, t0);
          gain.gain.linearRampToValueAtTime(1.0, t0 + edgeFade);
          if (playDur > edgeFade * 2) {
            gain.gain.setValueAtTime(1.0, t0 + playDur - edgeFade);
          }
          gain.gain.linearRampToValueAtTime(0.0001, t0 + playDur);

          src.connect(gain);
          gain.connect(masterGain);
          src.start(t0, trimStart, trimDur);
        } else {
          const sliceDur = sweepDur / sliceCount;
          const osc = ctx.createOscillator();
          osc.type = 'square';
          const gain = ctx.createGain();
          gain.gain.setValueAtTime(0.16, t0);

          for (let k = 0; k < sliceCount; k++) {
            const val = sweepInfo.values[k] !== undefined ? sweepInfo.values[k] : k;
            const clamped = Math.max(0, Math.min(sliceCount - 1, val));
            const ratio = sliceCount > 1 ? clamped / (sliceCount - 1) : 0.5;
            const freq = 130 * Math.pow(10, ratio);
            osc.frequency.setValueAtTime(freq, t0 + k * sliceDur);
          }

          osc.connect(gain);
          gain.connect(masterGain);
          osc.start(t0);
          osc.stop(t0 + sweepDur);
        }
      }
    }

    if (videoAudioBuffer && videoPlayDuration > 0 && volume > 0.001) {
      const avail = Math.max(0, videoAudioBuffer.duration - videoStartOffset);
      const dur = Math.min(avail, videoPlayDuration);
      if (dur > 0.01) {
        const src = ctx.createBufferSource();
        src.buffer = videoAudioBuffer;
        src.connect(masterGain);
        src.start(videoPlayStart, videoStartOffset, dur);
      }
    }

    if (logFn) logFn('audio-render', 'ctx.startRendering()');
    return await withTimeout(ctx.startRendering(), 20000, 'AUDIO_RENDER_TIMEOUT');
  }

  /** 出力チャンクのタイムスタンプから、連続して欠落した最大フレーム数を返す（先頭・末尾の欠落も含む） */
  function maxDroppedRun(chunks, totalFrames, fps) {
    const idx = chunks.map((c) => Math.round((c.timestampUs * fps) / 1_000_000)).sort((a, b) => a - b);
    let prev = -1;
    let max = 0;
    for (const i of [...idx, totalFrames]) {
      max = Math.max(max, i - prev - 1);
      prev = i;
    }
    return max;
  }

  /**
   * 完成品の検査。全サンプルの AVCC 構造を確認し、先頭 maxFrames 枚を実際にデコードする。
   * problems に問題コードを返す（空なら正常）。
   */
  async function verifyVideo({ chunks, description, codec, width, height, fps, isStale }) {
    const t0 = performance.now();
    const problems = [];
    let badSamples = 0;
    if (description) {
      for (const { data } of chunks) {
        const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
        let p = 0;
        while (p + 4 <= data.byteLength) p += 4 + view.getUint32(p);
        if (p !== data.byteLength || p === 0) badSamples++;
      }
    }
    if (badSamples) problems.push('bad-samples');
    const res = { problems, samples: chunks.length, badSamples };
    if (typeof VideoDecoder === 'undefined' || typeof EncodedVideoChunk === 'undefined') return { ...res, decode: 'no-decoder' };

    // shortcut: 長い動画は先頭 1800 枚（60fps で 30 秒）だけデコードする。後半だけ壊れる例が出たら広げる
    const target = chunks.slice(0, 1800);
    const config = { codec, codedWidth: width, codedHeight: height, ...(description ? { description } : {}) };
    let decoded = 0;
    let wrongSize = 0;
    let decErr = null;
    let decoder = null;
    try {
      const sup = await withTimeout(VideoDecoder.isConfigSupported(config), 3000, 'VERIFY_SUPPORT_TIMEOUT');
      if (!sup || !sup.supported) return { ...res, decode: 'unsupported' };
      decoder = new VideoDecoder({
        output: (f) => {
          decoded++;
          if (f.displayWidth !== width || f.displayHeight !== height) wrongSize++;
          f.close();
        },
        error: (err) => {
          decErr = err;
        },
      });
      decoder.configure(config);
      for (const c of target) {
        if (isStale() || performance.now() - t0 > 30000) break;
        while (!decErr && decoder.decodeQueueSize > 8 && performance.now() - t0 <= 30000) {
          await wait(4);
        }
        if (decErr) break;
        decoder.decode(new EncodedVideoChunk({ type: c.isKeyframe ? 'key' : 'delta', timestamp: c.timestampUs, duration: c.durationUs, data: c.data }));
      }
      if (!decErr) await withTimeout(decoder.flush(), 10000, 'VERIFY_FLUSH_TIMEOUT');
    } catch (err) {
      decErr = decErr || err;
    } finally {
      if (decoder && decoder.state !== 'closed') decoder.close();
    }
    const ms = Math.round(performance.now() - t0);
    if (decErr) problems.push(/TIMEOUT/.test(String(decErr)) ? 'verify-timeout' : 'decode-error');
    else if (ms > 30000) problems.push('verify-timeout');
    else if (decoded < target.length) problems.push('decode-missing');
    if (wrongSize) problems.push('decode-wrong-size');
    return { ...res, tested: target.length, decoded, wrongSize, err: decErr ? String(decErr) : '', ms };
  }

  /** 間引いて最大振幅を見る。書き出し音声が無音になっていないかの確認用 */
  function audioPeak(buffer) {
    let peak = 0;
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      const d = buffer.getChannelData(ch);
      const step = Math.max(1, Math.floor(d.length / 200000));
      for (let i = 0; i < d.length; i += step) {
        if (!Number.isFinite(d[i])) return NaN;
        const v = Math.abs(d[i]);
        if (v > peak) peak = v;
      }
    }
    return peak;
  }

  /**
   * MOV / MP4 から最初の AAC 音声トラックを取り出し、ADTS（単体の .aac）にして返す。無ければ null。
   * iOS の decodeAudioData は iPhone 撮影の .mov を扱えないため。
   * shortcut: 断片化 MP4 と AAC 以外は非対応。該当ファイルの失敗がログに出たら対応する
   */
  function extractAacAsAdts(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    const bytes = new Uint8Array(arrayBuffer);
    const boxes = (start, end) => {
      const out = {};
      const list = [];
      let p = start;
      while (p + 8 <= end) {
        let size = view.getUint32(p);
        let head = 8;
        if (size === 1 && p + 16 <= end) {
          size = Number(view.getBigUint64(p + 8));
          head = 16;
        } else if (size === 0) {
          size = end - p;
        }
        if (size < head || p + size > end) break;
        const type = String.fromCharCode(...bytes.subarray(p + 4, p + 8));
        const box = { type, start: p + head, end: p + size };
        list.push(box);
        if (!out[type]) out[type] = box;
        p += size;
      }
      out.list = list;
      return out;
    };

    const moov = boxes(0, bytes.length).moov;
    if (!moov) return null;
    for (const trak of boxes(moov.start, moov.end).list.filter((b) => b.type === 'trak')) {
      const mdia = boxes(trak.start, trak.end).mdia;
      const minf = mdia && boxes(mdia.start, mdia.end).minf;
      const stbl = minf && boxes(minf.start, minf.end).stbl;
      if (!stbl) continue;
      const t = boxes(stbl.start, stbl.end);
      const offsets = t.stco || t.co64;
      if (!t.stsd || !t.stsz || !t.stsc || !offsets) continue;
      const entry = boxes(t.stsd.start + 8, t.stsd.end).mp4a;
      if (!entry) continue;

      // MOV では esds が wave ボックスの中にあるため、階層を追わず名前で探す
      let asc = null;
      for (let p = entry.start; p + 12 < entry.end && !asc; p++) {
        if (bytes[p] === 0x65 && bytes[p + 1] === 0x73 && bytes[p + 2] === 0x64 && bytes[p + 3] === 0x73) {
          asc = extractAscFromEsDescriptor(bytes.subarray(p + 8, entry.end));
        }
      }
      if (!asc || asc.byteLength < 2) continue;
      const objectType = asc[0] >> 3;
      const freqIdx = ((asc[0] & 7) << 1) | (asc[1] >> 7);
      const channels = (asc[1] >> 3) & 15;
      if (objectType < 1 || objectType > 4 || freqIdx > 12 || channels < 1 || channels > 7) continue;

      const fixedSize = view.getUint32(t.stsz.start + 4);
      const sampleCount = view.getUint32(t.stsz.start + 8);
      const chunkCount = view.getUint32(offsets.start + 4);
      const runCount = view.getUint32(t.stsc.start + 4);
      const parts = [];
      let sample = 0;
      let run = 0;
      for (let c = 0; c < chunkCount && sample < sampleCount; c++) {
        while (run + 1 < runCount && view.getUint32(t.stsc.start + 8 + (run + 1) * 12) <= c + 1) run++;
        const perChunk = view.getUint32(t.stsc.start + 8 + run * 12 + 4);
        let pos = t.stco ? view.getUint32(offsets.start + 8 + c * 4) : Number(view.getBigUint64(offsets.start + 8 + c * 8));
        for (let i = 0; i < perChunk && sample < sampleCount; i++, sample++) {
          const size = fixedSize || view.getUint32(t.stsz.start + 12 + sample * 4);
          const len = size + 7;
          if (pos + size > bytes.length || len > 8191) return null;
          parts.push(
            new Uint8Array([
              0xff,
              0xf1,
              ((objectType - 1) << 6) | (freqIdx << 2) | (channels >> 2),
              ((channels & 3) << 6) | (len >> 11),
              (len >> 3) & 0xff,
              ((len & 7) << 5) | 0x1f,
              0xfc,
            ]),
            bytes.subarray(pos, pos + size)
          );
          pos += size;
        }
      }
      if (parts.length) return concatBytes(parts);
    }
    return null;
  }

  /** decodeAudioData が失敗したら AAC を抜き出して再挑戦する。それも無理なら元のエラーを投げる */
  async function decodeAudioFile(ctx, arrayBuffer) {
    try {
      return await ctx.decodeAudioData(arrayBuffer.slice(0));
    } catch (err) {
      let adts = null;
      try {
        adts = extractAacAsAdts(arrayBuffer);
      } catch (_) {
        // 壊れたファイル。元のエラーを返す
      }
      if (!adts) throw err;
      return ctx.decodeAudioData(adts.buffer);
    }
  }

  /**
   * 4.2 を超えるサイズ・fps に必要な H.264 レベル（16 進 2 桁）。4.2 に収まるなら null。
   * iOS は超過していても isConfigSupported で true を返し、エンコード時に初めて失敗する。
   */
  function h264LevelAbove42(width, height, fps) {
    const mbs = Math.ceil(width / 16) * Math.ceil(height / 16);
    const rate = mbs * fps;
    if (mbs <= 8704 && rate <= 522240) return null;
    if (mbs <= 22080 && rate <= 589824) return '32'; // 5.0
    if (mbs <= 36864 && rate <= 983040) return '33'; // 5.1
    return '34'; // 5.2
  }

  /** 裏のタブでは setTimeout が 1 秒間隔に絞られるため、対象外の MessageChannel で次のタスクへ譲る */
  function wait(ms) {
    return new Promise((resolve) => {
      if (typeof document === 'undefined' || !document.hidden) {
        setTimeout(resolve, ms);
        return;
      }
      const ch = new MessageChannel();
      ch.port1.onmessage = () => {
        ch.port1.close();
        resolve();
      };
      ch.port2.postMessage(0);
    });
  }

  function isSafariWebKit() {
    if (typeof navigator === 'undefined') return false;
    const ua = navigator.userAgent || '';
    if (/iPhone|iPad|iPod/i.test(ua)) return true;
    return /AppleWebKit/i.test(ua) && !/Chrome|CriOS|FxiOS|EdgiOS|Edg|OPR|Android/i.test(ua);
  }

  function withTimeout(promise, ms, errCode) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new Error(errCode || 'TIMEOUT'));
      }, ms);
      Promise.resolve(promise).then(
        (val) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(val);
        },
        (err) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          reject(err);
        }
      );
    });
  }

  /**
   * タブ非アクティブ化・画面暗転で requestAnimationFrame が止まっても書き出しが固まらないよう
   * setTimeout(40ms) と競合させる UI イールド。
   */
  function yieldToUI() {
    if (typeof document !== 'undefined' && document.hidden) return wait(0);
    return new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(done, 40);
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(done);
      }
    });
  }

  /**
   * VideoEncoder / AudioEncoder のキュー詰まり・ストールによる無限ハングを防ぐバックプレッシャ待機。
   * dequeue イベント＋タイマー監視で中止・エラー・ストール（無応答）を確実に検知する。
   */
  async function waitForEncoderQueue(encoder, maxQueue, checkAbort, getError, stallTimeoutMs = 8000, logFn = null, label = 'enc') {
    const startAt = performance.now();
    let lastSize = encoder.encodeQueueSize;
    let lastProgressAt = startAt;
    let lastStallLogAt = startAt;
    const initialSize = lastSize;

    // "wait enter" is not logged: it fires every frame and flushed the 360-line log window in ~5s

    while (encoder.encodeQueueSize > maxQueue) {
      if (checkAbort) checkAbort();
      const err = getError ? getError() : null;
      if (err) {
        if (logFn) logFn('queue', `${label} encoder error while waiting`, { err: String(err) });
        throw err;
      }
      if (encoder.state !== 'configured') {
        if (logFn) logFn('queue', `${label} encoder closed while waiting`, { state: encoder.state });
        throw new Error('ENCODER_CLOSED');
      }

      const now = performance.now();
      const curSize = encoder.encodeQueueSize;
      if (curSize < lastSize) {
        lastSize = curSize;
        lastProgressAt = now;
      } else {
        const stalledMs = Math.round(now - lastProgressAt);
        if (now - lastStallLogAt >= 2000) {
          lastStallLogAt = now;
          if (logFn) logFn('queue', `${label} still waiting`, { q: curSize, stalledMs, state: encoder.state });
        }
        if (stalledMs >= stallTimeoutMs) {
          if (logFn) logFn('queue', `${label} STALLED`, { q: curSize, stalledMs });
          throw new Error('ENCODER_STALLED');
        }
      }

      await new Promise((resolve) => {
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (encoder.removeEventListener) {
            try {
              encoder.removeEventListener('dequeue', done);
            } catch (_) {
              // ignore
            }
          }
          resolve();
        };
        const timer = setTimeout(done, 25);
        if (encoder.addEventListener) {
          try {
            encoder.addEventListener('dequeue', done, { once: true });
          } catch (_) {
            // ignore
          }
        }
      });
    }

    const waitedMs = Math.round(performance.now() - startAt);
    if (logFn && waitedMs >= 50) {
      logFn('queue', `${label} wait exit`, { qBefore: initialSize, qAfter: encoder.encodeQueueSize, waitedMs });
    }
  }

  function clampSample(v) {
    if (!Number.isFinite(v)) return 0;
    if (v > 0.98) return 0.98;
    if (v < -0.98) return -0.98;
    return v;
  }

  /**
   * チャンネル別 Float32Array から指定フォーマットの AudioData 用バッファを生成する。
   * NaN / Infinity / 過大ピークを [-0.98, 0.98] にクランプし、端数はゼロパディングする。
   */
  function packAudioSamples(ch0, ch1, offset, rawCount, count, channels, format) {
    if (format === 's16') {
      const buf = new Int16Array(count * channels);
      if (channels === 1) {
        for (let i = 0; i < rawCount; i++) {
          buf[i] = Math.round(clampSample(ch0[offset + i]) * 32767);
        }
      } else {
        for (let i = 0; i < rawCount; i++) {
          buf[i * 2] = Math.round(clampSample(ch0[offset + i]) * 32767);
          buf[i * 2 + 1] = Math.round(clampSample(ch1[offset + i]) * 32767);
        }
      }
      return buf;
    }

    if (format === 'f32') {
      const buf = new Float32Array(count * channels);
      if (channels === 1) {
        for (let i = 0; i < rawCount; i++) {
          buf[i] = clampSample(ch0[offset + i]);
        }
      } else {
        for (let i = 0; i < rawCount; i++) {
          buf[i * 2] = clampSample(ch0[offset + i]);
          buf[i * 2 + 1] = clampSample(ch1[offset + i]);
        }
      }
      return buf;
    }

    // default: 'f32-planar'
    const buf = new Float32Array(count * channels);
    for (let i = 0; i < rawCount; i++) {
      buf[i] = clampSample(ch0[offset + i]);
    }
    if (channels > 1) {
      for (let i = 0; i < rawCount; i++) {
        buf[count + i] = clampSample(ch1[offset + i]);
      }
    }
    return buf;
  }

  let cachedVerifiedAacConfig = undefined;

  /**
   * 440Hz サイン波を実際に AudioEncoder -> AudioDecoder でループバック検証し、
   * Safari / iOS でホワイトノイズ化・爆音化・無音化しない入力フォーマット（f32 / s16 / f32-planar）を自動選定する。
   */
  async function verifyAacEncoderFormat({ sampleRate, channels, bitrate, inputFormat, logFn = null }) {
    const log = (msg, data) => {
      if (logFn) logFn('aac-probe', msg, data);
    };
    const config = {
      codec: 'mp4a.40.2',
      sampleRate,
      numberOfChannels: channels,
      bitrate,
      aac: { format: 'aac' },
    };

    log('check support', { sampleRate, bitrate, inputFormat });
    let support = null;
    try {
      support = await withTimeout(AudioEncoder.isConfigSupported(config), 3000, 'PROBE_SUPPORT_TIMEOUT');
    } catch (e) {
      log('isConfigSupported error', { err: String(e) });
      support = null;
    }
    if (!support || !support.supported) {
      log('not supported', { sampleRate, bitrate, inputFormat });
      return null;
    }

    const blocks = 6;
    const totalFrames = blocks * 1024;
    const sine = new Float32Array(totalFrames);
    for (let i = 0; i < totalFrames; i++) {
      sine[i] = 0.25 * Math.sin((2 * Math.PI * 440 * i) / sampleRate);
    }

    const chunks = [];
    let descBytes = null;
    let outSampleRate = sampleRate;
    let outChannels = channels;
    let encErr = null;
    const defaultDurUs = Math.round((1024 / sampleRate) * 1_000_000);

    const encoder = new AudioEncoder({
      output: (chunk, meta) => {
        if (meta && meta.decoderConfig) {
          if (meta.decoderConfig.sampleRate) outSampleRate = meta.decoderConfig.sampleRate;
          if (meta.decoderConfig.numberOfChannels) outChannels = meta.decoderConfig.numberOfChannels;
          if (!descBytes && meta.decoderConfig.description) {
            const d = meta.decoderConfig.description;
            descBytes =
              d instanceof ArrayBuffer
                ? new Uint8Array(d)
                : new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
          }
        }
        if (!chunk.byteLength) return;
        let data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        data = stripAdtsHeaderIfPresent(data);
        if (data.byteLength > 0) {
          chunks.push({
            timestampUs:
              Number.isFinite(chunk.timestamp) && chunk.timestamp >= 0
                ? chunk.timestamp
                : chunks.length * defaultDurUs,
            durationUs:
              Number.isFinite(chunk.duration) && chunk.duration > 0
                ? chunk.duration
                : defaultDurUs,
            data,
          });
        }
      },
      error: (err) => {
        encErr = err;
        log('encoder error cb', { err: String(err) });
      },
    });

    try {
      encoder.configure(config);
      for (let b = 0; b < blocks; b++) {
        if (encErr) throw encErr;
        const offset = b * 1024;
        const packed = packAudioSamples(sine, sine, offset, 1024, 1024, channels, inputFormat);
        const ad = new AudioData({
          format: inputFormat,
          sampleRate,
          numberOfFrames: 1024,
          numberOfChannels: channels,
          timestamp: Math.round((offset / sampleRate) * 1_000_000),
          data: packed,
        });
        encoder.encode(ad);
        ad.close();
      }
      log('encoder.flush start', { inputFormat, q: encoder.encodeQueueSize });
      await withTimeout(encoder.flush(), 3000, 'PROBE_ENC_FLUSH_TIMEOUT');
      log('encoder.flush done', { chunks: chunks.length, descLen: descBytes ? descBytes.byteLength : 0, outSampleRate, outChannels });
    } catch (e) {
      log('encode fail', { inputFormat, err: String(e) });
      try {
        if (encoder.state !== 'closed') encoder.close();
      } catch (_) {}
      return null;
    }
    try {
      if (encoder.state !== 'closed') encoder.close();
    } catch (_) {}

    if (encErr || chunks.length < 3) {
      log('encode insufficient chunks', { chunks: chunks.length, err: encErr ? String(encErr) : null });
      return null;
    }

    // AudioDecoder が使えない環境ではエンコード成功をもって OK とする
    if (typeof AudioDecoder === 'undefined' || typeof EncodedAudioChunk === 'undefined') {
      log('no AudioDecoder, accepting', { inputFormat });
      return { sampleRate: outSampleRate, channels: outChannels, bitrate, inputFormat };
    }

    const asc = normalizeAudioSpecificConfig(descBytes, outSampleRate, outChannels);
    const decConfig = {
      codec: 'mp4a.40.2',
      sampleRate: outSampleRate,
      numberOfChannels: outChannels,
      description: asc,
    };

    try {
      const decSup = await withTimeout(AudioDecoder.isConfigSupported(decConfig), 3000, 'PROBE_DEC_SUPPORT_TIMEOUT');
      if (!decSup || !decSup.supported) {
        log('AudioDecoder unsupported, accepting', { inputFormat });
        return { sampleRate: outSampleRate, channels: outChannels, bitrate, inputFormat };
      }
    } catch (e) {
      log('AudioDecoder.isConfigSupported err, accepting', { err: String(e) });
      return { sampleRate: outSampleRate, channels: outChannels, bitrate, inputFormat };
    }

    const decodedParts = [];
    let decodedTotal = 0;
    let decErr = null;

    const decoder = new AudioDecoder({
      output: (audioData) => {
        try {
          const n = audioData.numberOfFrames;
          const ch = Math.max(1, audioData.numberOfChannels || 1);
          const fmt = audioData.format || 'f32-planar';
          if (n > 0) {
            // WebKit Bug 302521 回避: copyTo でフォーマット変換を要求せずネイティブ形式で読み出す
            const plane = new Float32Array(n);
            if (fmt === 'f32-planar') {
              audioData.copyTo(plane, { planeIndex: 0 });
            } else if (fmt === 'f32') {
              const tmp = new Float32Array(n * ch);
              audioData.copyTo(tmp, { planeIndex: 0 });
              for (let i = 0; i < n; i++) plane[i] = tmp[i * ch];
            } else if (fmt === 's16-planar') {
              const tmp = new Int16Array(n);
              audioData.copyTo(tmp, { planeIndex: 0 });
              for (let i = 0; i < n; i++) plane[i] = tmp[i] / 32768;
            } else if (fmt === 's16') {
              const tmp = new Int16Array(n * ch);
              audioData.copyTo(tmp, { planeIndex: 0 });
              for (let i = 0; i < n; i++) plane[i] = tmp[i * ch] / 32768;
            } else {
              audioData.copyTo(plane, { planeIndex: 0, format: 'f32-planar' });
            }
            decodedParts.push(plane);
            decodedTotal += n;
          }
        } catch (err) {
          decErr = err;
          log('decoder output copy err', { err: String(err) });
        } finally {
          audioData.close();
        }
      },
      error: (err) => {
        decErr = err;
        log('decoder error cb', { err: String(err) });
      },
    });

    try {
      decoder.configure(decConfig);
      for (const c of chunks) {
        if (decErr) throw decErr;
        decoder.decode(
          new EncodedAudioChunk({
            type: 'key',
            timestamp: c.timestampUs,
            duration: c.durationUs,
            data: c.data,
          })
        );
      }
      log('decoder.flush start', { chunks: chunks.length });
      await withTimeout(decoder.flush(), 3000, 'PROBE_DEC_FLUSH_TIMEOUT');
      log('decoder.flush done', { decodedTotal });
    } catch (e) {
      log('decode fail', { inputFormat, err: String(e) });
      try {
        if (decoder.state !== 'closed') decoder.close();
      } catch (_) {}
      return null;
    }
    try {
      if (decoder.state !== 'closed') decoder.close();
    } catch (_) {}

    if (decErr || decodedTotal < 1024) {
      log('decode too short', { decodedTotal, err: decErr ? String(decErr) : null });
      return null;
    }

    const flat = new Float32Array(decodedTotal);
    let pos = 0;
    for (const part of decodedParts) {
      flat.set(part, pos);
      pos += part.length;
    }

    // プライミング遅延・先頭無音（WebKit Bug 328491）を飛ばして定常区間の RMS / ピーク / ゼロ交差率を検証
    const start = Math.min(Math.floor(decodedTotal * 0.45), Math.max(0, decodedTotal - 1024));
    const end = Math.min(decodedTotal, start + 2048);
    const len = end - start;
    if (len < 256) return null;

    let sumSq = 0;
    let peak = 0;
    let crossings = 0;
    let prev = flat[start];
    for (let i = start; i < end; i++) {
      const v = flat[i];
      if (!Number.isFinite(v)) return null;
      const av = Math.abs(v);
      if (av > peak) peak = av;
      sumSq += v * v;
      if (i > start && ((prev < 0 && v >= 0) || (prev >= 0 && v < 0))) {
        crossings++;
      }
      prev = v;
    }
    const rms = Math.sqrt(sumSq / len);
    const zcr = crossings / len;

    // 440Hz サイン波 (amp=0.25) の期待値: rms≒0.177, peak≒0.25, zcr≒0.018〜0.020
    // ホワイトノイズ (zcr≒0.50) や爆音クリップ (peak>0.65 / rms>0.40) や無音 (rms<0.04) を確実に弾く
    const pass = !(rms < 0.04 || rms > 0.40 || peak > 0.65 || zcr < 0.004 || zcr > 0.08);
    log(pass ? 'PASS' : 'REJECT waveform', {
      inputFormat,
      rms: +rms.toFixed(4),
      peak: +peak.toFixed(4),
      zcr: +zcr.toFixed(5),
    });
    if (!pass) {
      return null;
    }

    return { sampleRate: outSampleRate, channels: outChannels, bitrate, inputFormat };
  }

  async function encodeAudioBuffer(audioBuffer, codec, bitrate, onAbortCheck, inputFormat = 'f32-planar', logFn = null) {
    const log = (msg, data) => {
      if (logFn) logFn('audio-enc', msg, data);
    };
    if (!audioBuffer || typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') {
      log('skipped (no buffer or API)');
      return { chunks: [], codecPrivate: null, supported: false };
    }

    const t0 = performance.now();
    const sampleRate = audioBuffer.sampleRate;
    const channels = Math.min(2, audioBuffer.numberOfChannels);
    const isAac = codec === 'mp4a.40.2';
    const config = {
      codec,
      sampleRate,
      numberOfChannels: channels,
      bitrate,
    };
    if (isAac) {
      config.aac = { format: 'aac' };
    }

    log('start', { codec, sampleRate, channels, bitrate, inputFormat, length: audioBuffer.length });

    let support = null;
    try {
      support = await withTimeout(AudioEncoder.isConfigSupported(config), 3000, 'AUDIO_SUPPORT_TIMEOUT');
    } catch (e) {
      log('isConfigSupported error', { err: String(e) });
      support = null;
    }
    if (!support || !support.supported) {
      log('config not supported');
      return { chunks: [], codecPrivate: null, supported: false };
    }

    const chunks = [];
    let codecPrivate = null;
    let outSampleRate = sampleRate;
    let outChannels = channels;
    let encoderError = null;
    let loggedFirstOut = false;
    let totalBytes = 0;
    const defaultChunkDurUs = isAac ? Math.round((1024 / sampleRate) * 1_000_000) : 20000;

    const encoder = new AudioEncoder({
      output: (chunk, meta) => {
        if (meta && meta.decoderConfig) {
          if (meta.decoderConfig.sampleRate) outSampleRate = meta.decoderConfig.sampleRate;
          if (meta.decoderConfig.numberOfChannels) outChannels = meta.decoderConfig.numberOfChannels;
          if (!codecPrivate && meta.decoderConfig.description) {
            const desc = meta.decoderConfig.description;
            codecPrivate =
              desc instanceof ArrayBuffer
                ? new Uint8Array(desc)
                : new Uint8Array(desc.buffer, desc.byteOffset, desc.byteLength);
          }
        }
        if (!chunk.byteLength) return;
        let data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        if (isAac) {
          data = stripAdtsHeaderIfPresent(data);
        }
        if (!data || data.byteLength === 0) return;
        totalBytes += data.byteLength;
        const ts =
          Number.isFinite(chunk.timestamp) && chunk.timestamp >= 0
            ? chunk.timestamp
            : chunks.length * defaultChunkDurUs;
        const dur =
          Number.isFinite(chunk.duration) && chunk.duration > 0
            ? chunk.duration
            : defaultChunkDurUs;
        chunks.push({
          timestampUs: ts,
          durationUs: dur,
          data,
        });
        if (!loggedFirstOut) {
          loggedFirstOut = true;
          log('first chunk out', { bytes: data.byteLength, descLen: codecPrivate ? codecPrivate.byteLength : 0, outSampleRate, outChannels, ts, dur });
        }
      },
      error: (err) => {
        encoderError = err;
        log('encoder error cb', { err: String(err) });
      },
    });

    encoder.configure(config);
    log('configured');

    const ch0 = audioBuffer.getChannelData(0);
    const ch1 = channels > 1 ? audioBuffer.getChannelData(1) : ch0;
    const totalFrames = audioBuffer.length;
    const frameBlock = isAac ? 1024 : 4800;
    const totalBlocks = Math.ceil(totalFrames / frameBlock);
    let nextMilestone = 0.25;

    const checkAbort = () => {
      if (onAbortCheck && onAbortCheck()) {
        throw new Error('EXPORT_ABORTED');
      }
    };

    try {
      let blockIdx = 0;
      for (let offset = 0; offset < totalFrames; offset += frameBlock) {
        checkAbort();
        if (encoderError) throw encoderError;

        const rawCount = Math.min(frameBlock, totalFrames - offset);
        // AAC では Safari WebCodecs のアライメント要件に合わせて 1024 サンプルにゼロパディング
        const count = isAac ? 1024 : rawCount;
        const packed = packAudioSamples(ch0, ch1, offset, rawCount, count, channels, inputFormat);

        const audioData = new AudioData({
          format: inputFormat,
          sampleRate,
          numberOfFrames: count,
          numberOfChannels: channels,
          timestamp: Math.round((offset / sampleRate) * 1_000_000),
          data: packed,
        });

        encoder.encode(audioData);
        audioData.close();
        blockIdx++;

        if (encoder.encodeQueueSize > 8) {
          await waitForEncoderQueue(encoder, 8, checkAbort, () => encoderError, 8000, logFn, 'audio');
        }

        const ratio = blockIdx / Math.max(1, totalBlocks);
        if (ratio >= nextMilestone) {
          log('progress', { block: `${blockIdx}/${totalBlocks}`, q: encoder.encodeQueueSize, chunksOut: chunks.length });
          nextMilestone += 0.25;
        }
      }

      log('flush start', { q: encoder.encodeQueueSize, chunksOut: chunks.length });
      await withTimeout(encoder.flush(), 15000, 'AUDIO_FLUSH_TIMEOUT');
      log('flush done', { chunks: chunks.length, totalBytes, ms: Math.round(performance.now() - t0) });
      if (encoderError) throw encoderError;
    } finally {
      if (encoder.state !== 'closed') {
        try {
          encoder.close();
        } catch (_) {
          // ignore
        }
      }
    }

    return {
      chunks,
      codecPrivate,
      sampleRate: outSampleRate,
      channels: outChannels,
      supported: true,
    };
  }

  /**
   * Twitter / X 投稿向けに軽量・高画質バランスを取ったビットレート算出
   */
  function calcTargetVideoBitrate(width, height, fps) {
    const pixels = width * height;
    const fpsScale = fps >= 50 ? 1.15 : 1.0;
    let base;
    if (pixels >= 1920 * 1080) {
      base = 4_200_000;
    } else if (pixels >= 1280 * 720) {
      base = 2_400_000;
    } else {
      base = 1_300_000;
    }
    return Math.round(base * fpsScale);
  }

  async function selectEncoderPipeline(width, height, fps, preferredFormat, logFn = null) {
    const log = (msg, data) => {
      if (logFn) logFn('pipeline', msg, data);
    };
    if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
      log('VideoEncoder/VideoFrame unavailable');
      return null;
    }

    const bitrate = calcTargetVideoBitrate(width, height, fps);
    log('select start', { width, height, fps, preferredFormat, bitrate, safari: isSafariWebKit() });

    const probeAac = async () => {
      if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') {
        log('AudioEncoder/AudioData unavailable');
        return null;
      }
      if (cachedVerifiedAacConfig !== undefined) {
        log('probeAac cache hit', cachedVerifiedAacConfig);
        return cachedVerifiedAacConfig;
      }
      const combos = [
        { sampleRate: 48000, bitrate: 192000 },
        { sampleRate: 48000, bitrate: 128000 },
        { sampleRate: 44100, bitrate: 192000 },
        { sampleRate: 44100, bitrate: 128000 },
      ];
      // CoreAudio/iOS Safari は interleaved (f32 / s16) が最も安定。実際にループバック検証して
      // ホワイトノイズ化・無音化しない形式のみ採用する。
      const inputFormats = isSafariWebKit()
        ? ['f32', 's16', 'f32-planar']
        : ['f32-planar', 'f32', 's16'];

      for (const c of combos) {
        for (const inputFormat of inputFormats) {
          const verified = await verifyAacEncoderFormat({
            sampleRate: c.sampleRate,
            channels: 2,
            bitrate: c.bitrate,
            inputFormat,
            logFn,
          });
          if (verified) {
            cachedVerifiedAacConfig = verified;
            log('probeAac selected', verified);
            return verified;
          }
        }
      }
      cachedVerifiedAacConfig = null;
      log('probeAac all failed');
      return null;
    };

    const tryMp4 = async () => {
      const aac = await probeAac();
      if (!aac) return null;

      // WebKit では High/Main Profile でエンコーダがストールする既知問題（Bug 324827/324943）があるため
      // Constrained Baseline (42c0 / 42e0) を最優先する
      const h264Candidates = isSafariWebKit()
        ? [
            'avc1.42c02a', // Constrained Baseline L4.2
            'avc1.42e02a', // Constrained Baseline L4.2
            'avc1.42e028', // Constrained Baseline L4.0
            'avc1.42c01f', // Constrained Baseline L3.1
            'avc1.42002a', // Baseline L4.2
            'avc1.42001f', // Baseline L3.1
            'avc1.4d002a', // Main L4.2
            'avc1.64002a', // High L4.2
          ]
        : [
            'avc1.64002a', // High L4.2 (1080p60)
            'avc1.4d002a', // Main L4.2
            'avc1.42002a', // Baseline L4.2
            'avc1.640028', // High L4.0 (720p60 / 1080p30)
            'avc1.4d001f', // Main L3.1
            'avc1.42001f', // Baseline L3.1
          ];
      const bigLevel = h264LevelAbove42(width, height, fps);
      if (bigLevel) {
        const profiles = isSafariWebKit() ? ['42c0', '42e0', '4d00', '6400'] : ['6400', '4d00', '42e0'];
        h264Candidates.unshift(...profiles.map((p) => `avc1.${p}${bigLevel}`));
      }

      for (const codec of h264Candidates) {
        // WebKit の realtime はフレームを無言で捨て、書き出した動画が途中で固まる。
        // quality は B フレームを出しうるが muxer は ctts 非対応なので、B フレームの無い Baseline 限定。
        const latencyMode = isSafariWebKit() && codec.startsWith('avc1.42') ? 'quality' : 'realtime';
        const variants = [
          {
            codec,
            width,
            height,
            framerate: fps,
            bitrate,
            bitrateMode: 'variable',
            latencyMode,
            avc: { format: 'avc' },
          },
          {
            codec,
            width,
            height,
            framerate: fps,
            bitrate,
            latencyMode,
            avc: { format: 'avc' },
          },
          {
            codec,
            width,
            height,
            framerate: fps,
            bitrate,
            avc: { format: 'avc' },
          },
        ];
        for (let vi = 0; vi < variants.length; vi++) {
          const cfg = variants[vi];
          try {
            const res = await withTimeout(VideoEncoder.isConfigSupported(cfg), 3000, 'VIDEO_SUPPORT_TIMEOUT');
            if (res && res.supported) {
              log('H.264 selected', { codec, variant: vi, latencyMode: cfg.latencyMode || 'default', bitrateMode: cfg.bitrateMode || 'default' });
              return {
                container: 'mp4',
                videoConfig: cfg,
                audioCodec: 'mp4a.40.2',
                audioSampleRate: aac.sampleRate,
                audioBitrate: aac.bitrate,
                audioInputFormat: aac.inputFormat,
              };
            }
          } catch (e) {
            log('H.264 check err', { codec, variant: vi, err: String(e) });
          }
        }
      }
      log('tryMp4 failed: no H.264 supported');
      return null;
    };

    const tryWebm = async () => {
      // 音声エンコーダが未実装な環境（iOS 17/18 Safari等）で無音 WebM になるのを防ぐ
      let opusSupported = false;
      if (typeof AudioEncoder !== 'undefined' && typeof AudioData !== 'undefined') {
        try {
          const aRes = await withTimeout(
            AudioEncoder.isConfigSupported({
              codec: 'opus',
              sampleRate: 48000,
              numberOfChannels: 2,
              bitrate: 192000,
            }),
            3000,
            'OPUS_SUPPORT_TIMEOUT'
          );
          opusSupported = Boolean(aRes && aRes.supported);
        } catch (_) {
          opusSupported = false;
        }
      }
      if (!opusSupported) {
        log('tryWebm skipped: opus unsupported');
        return null;
      }

      const vpCandidates = [
        { codec: 'vp09.00.31.08', webmId: 'V_VP9' },
        { codec: 'vp09.00.10.08', webmId: 'V_VP9' },
        { codec: 'vp8', webmId: 'V_VP8' },
      ];
      for (const c of vpCandidates) {
        const cfg = {
          codec: c.codec,
          width,
          height,
          framerate: fps,
          bitrate,
          bitrateMode: 'variable',
        };
        try {
          const res = await withTimeout(VideoEncoder.isConfigSupported(cfg), 3000, 'VP_SUPPORT_TIMEOUT');
          if (res && res.supported) {
            log('WebM selected', { codec: c.codec });
            return {
              container: 'webm',
              webmId: c.webmId,
              videoConfig: cfg,
              audioCodec: 'opus',
              audioSampleRate: 48000,
              audioBitrate: 192000,
            };
          }
        } catch (_) {
          // try next
        }
      }
      log('tryWebm failed');
      return null;
    };

    if (preferredFormat === 'webm') {
      return (await tryWebm()) || (await tryMp4());
    }
    const mp4 = await tryMp4();
    if (mp4) return mp4;
    // MP4 指定時にブラウザの MediaRecorder が MP4 対応ならそちらへフォールバックさせる
    if (
      preferredFormat === 'mp4' &&
      typeof MediaRecorder !== 'undefined' &&
      (MediaRecorder.isTypeSupported('video/mp4;codecs=avc1,mp4a.40.2') ||
        MediaRecorder.isTypeSupported('video/mp4'))
    ) {
      log('prefer MediaRecorder MP4 fallback');
      return null;
    }
    return await tryWebm();
  }

  function seekVideoElement(video, timeSec, logFn = null, stats = null) {
    return new Promise((resolve) => {
      const target = Math.max(0, Math.min(Math.max(0, (video.duration || 0) - 0.005), timeSec));
      if (Math.abs(video.currentTime - target) < 0.002 && video.readyState >= 2) {
        resolve(false);
        return;
      }
      const t0 = performance.now();
      let done = false;
      const finish = (timedOut = false) => {
        if (done) return;
        done = true;
        video.removeEventListener('seeked', onSeeked);
        clearTimeout(timer);
        const ms = Math.round(performance.now() - t0);
        if (stats) {
          stats.seeks++;
          if (timedOut) stats.timeouts++;
          if (ms >= 100) stats.slow++;
          stats.maxMs = Math.max(stats.maxMs, ms);
          stats.maxErrSec = Math.max(stats.maxErrSec, +Math.abs(video.currentTime - target).toFixed(3));
        }
        if (logFn && (timedOut || ms >= 100) && (!stats || stats.slow <= 10)) {
          logFn('seek', timedOut ? 'seek timeout' : 'slow seek', { target: +target.toFixed(3), cur: +video.currentTime.toFixed(3), readyState: video.readyState, ms });
        }
        resolve(timedOut);
      };
      const onSeeked = () => finish(false);
      // 400ms では遅い端末の 1080p シークが間に合わず、前の絵が残って固まって見えた
      const timer = setTimeout(() => finish(true), 1500);
      video.addEventListener('seeked', onSeeked, { once: true });
      try {
        video.currentTime = target;
      } catch (_) {
        finish(false);
      }
    });
  }

  /**
   * RECなし・高速オフライン動画書き出し（X / Twitter 互換の軽量 MP4 最優先、WebM 対応）
   */
  async function exportOfflineVideo(params) {
    const {
      width,
      height,
      fps,
      preferredFormat = 'auto',
      sliceCount,
      initialArray,
      steps,
      stepsPerSec,
      introDelay,
      sweepDuration,
      outroDelay,
      highlightOpacity,
      showGrid,
      preparedCanvas,
      afterPreparedCanvas = null,
      imageFit,
      drawSourceToContext,
      isSortedFn,
      sourceVideoFile,
      sourceVideoUrl,
      videoStartTime,
      videoPlayDuration,
      soundMode,
      volume,
      sampleBuffer,
      trimStart,
      trimEnd,
      slicePlayMode,
      audioContext = null,
      onProgress,
      onLog = null,
      isAborted,
    } = params;

    const log = (area, msg, data) => {
      if (onLog) onLog(area, msg, data);
    };

    log('offline', 'begin', { width, height, fps, preferredFormat, sliceCount, steps: steps.length, soundMode });
    const pipeline = await selectEncoderPipeline(width, height, fps, preferredFormat, log);
    if (!pipeline) {
      log('offline', 'no pipeline -> WEBCODECS_UNSUPPORTED');
      throw new Error('WEBCODECS_UNSUPPORTED');
    }
    log('offline', 'pipeline ready', {
      container: pipeline.container,
      vCodec: pipeline.videoConfig.codec,
      vLatency: pipeline.videoConfig.latencyMode || 'default',
      aCodec: pipeline.audioCodec,
      aRate: pipeline.audioSampleRate,
      aBitrate: pipeline.audioBitrate,
      aFmt: pipeline.audioInputFormat || 'f32-planar',
    });

    const report = (p) => {
      if (onProgress) onProgress(Math.max(0, Math.min(1, p)));
    };
    const checkAbort = () => {
      if (isAborted && isAborted()) throw new Error('EXPORT_ABORTED');
    };

    report(0.01);

    // 1. 事前タイムライン＆ソート音声イベント計算
    const tTimeline = performance.now();
    const dt = 1 / fps;
    const simArr = initialArray.slice();
    let stepIndex = 0;
    let stepAcc = 0;
    const sortAudioEvents = [];

    const introFrames = Math.round(introDelay * fps);
    const hasVideo = Boolean(sourceVideoUrl && videoPlayDuration > 0);
    const fadeDur = hasVideo ? 0.25 : 0.35;

    let sortFrames = 0;
    {
      const stepDuration = 1 / Math.max(1, stepsPerSec);
      let guard = 0;
      while (stepIndex < steps.length && guard < fps * 300) {
        guard++;
        const t = (introFrames + sortFrames) * dt;
        stepAcc += dt * stepsPerSec;
        const count = Math.floor(stepAcc);
        stepAcc -= count;
        let soundVal = null;

        for (let k = 0; k < count && stepIndex < steps.length; k++) {
          const st = steps[stepIndex++];
          if (st.t === 'c') {
            if (soundVal === null) soundVal = simArr[st.a];
          } else if (st.t === 's') {
            const tmp = simArr[st.a];
            simArr[st.a] = simArr[st.b];
            simArr[st.b] = tmp;
            soundVal = simArr[st.a];
          } else if (st.t === 'w') {
            simArr[st.a] = st.v;
            soundVal = st.v;
          }
        }
        if (soundVal !== null && soundVal !== undefined) {
          sortAudioEvents.push({ time: t, value: soundVal, stepDuration });
        }
        sortFrames++;
      }
    }

    const sortedOk = isSortedFn(simArr);
    const sweepFrames = sortedOk ? Math.max(1, Math.round(sweepDuration * fps)) : 0;
    const fadeFrames = sortedOk ? Math.max(1, Math.round(fadeDur * fps)) : 0;
    const videoFrames = hasVideo ? Math.max(1, Math.round(videoPlayDuration * fps)) : 0;
    const outroFrames = Math.round(outroDelay * fps);

    const totalFrames = Math.max(1, introFrames + sortFrames + sweepFrames + fadeFrames + videoFrames + outroFrames);
    const totalDuration = totalFrames * dt;
    const audioSampleRate = pipeline.audioSampleRate || 48000;
    log('timeline', 'computed', {
      introFrames,
      sortFrames,
      sweepFrames,
      fadeFrames,
      videoFrames,
      outroFrames,
      totalFrames,
      totalSec: +totalDuration.toFixed(2),
      audioEvents: sortAudioEvents.length,
      ms: Math.round(performance.now() - tTimeline),
    });

    // 2. 動画本編の音声デコード（iOS Safari 対策：既存 AudioContext または OfflineAudioContext でデコード）
    let videoAudioBuffer = null;
    if (hasVideo && sourceVideoFile) {
      const tDec = performance.now();
      log('video-audio', 'decode start', { fileSize: sourceVideoFile.size, type: sourceVideoFile.type });
      try {
        const ab = await sourceVideoFile.arrayBuffer();
        log('video-audio', 'arrayBuffer ready', { bytes: ab.byteLength, ms: Math.round(performance.now() - tDec) });
        const decodeTarget =
          audioContext ||
          new (root.OfflineAudioContext || root.webkitOfflineAudioContext)(2, 1, audioSampleRate);
        videoAudioBuffer = await withTimeout(
          decodeAudioFile(decodeTarget, ab),
          10000,
          'AUDIO_DECODE_TIMEOUT'
        );
        log('video-audio', 'decode done', {
          dur: +videoAudioBuffer.duration.toFixed(2),
          rate: videoAudioBuffer.sampleRate,
          ch: videoAudioBuffer.numberOfChannels,
          ms: Math.round(performance.now() - tDec),
        });
      } catch (e) {
        log('issue', 'video-audio-failed', { err: String(e) }); // 音声トラックの無い動画でも出る
        videoAudioBuffer = null;
      }
    }
    checkAbort();
    report(0.05);

    // 3. オフライン音声レンダリング＆エンコード
    const sweepStartTime = (introFrames + sortFrames) * dt;
    const videoPlayStart = (introFrames + sortFrames + sweepFrames + fadeFrames) * dt;

    const tAudioRender = performance.now();
    log('audio-render', 'start', { totalSec: +totalDuration.toFixed(2), sampleRate: audioSampleRate, soundMode, events: sortAudioEvents.length });
    const renderedAudio = await renderOfflineAudioBuffer({
      totalDuration,
      sampleRate: audioSampleRate,
      soundMode,
      volume,
      sampleBuffer,
      trimStart,
      trimEnd,
      slicePlayMode,
      sliceCount,
      sortAudioEvents,
      sweepInfo: sortedOk
        ? { startTime: sweepStartTime, duration: sweepFrames * dt, values: simArr.slice() }
        : null,
      videoAudioBuffer,
      videoStartOffset: videoStartTime,
      videoPlayStart,
      videoPlayDuration: videoFrames * dt,
      logFn: log,
    });
    log('audio-render', 'done', {
      length: renderedAudio ? renderedAudio.length : 0,
      rate: renderedAudio ? renderedAudio.sampleRate : 0,
      ch: renderedAudio ? renderedAudio.numberOfChannels : 0,
      ms: Math.round(performance.now() - tAudioRender),
    });
    checkAbort();
    report(0.12);

    const encodedAudio = await encodeAudioBuffer(
      renderedAudio,
      pipeline.audioCodec,
      pipeline.audioBitrate,
      isAborted,
      pipeline.audioInputFormat || 'f32-planar',
      log
    );
    const expectAudio = (soundMode !== 'none' || Boolean(videoAudioBuffer)) && volume > 0.001;
    const peak = renderedAudio ? audioPeak(renderedAudio) : 0;
    const lastAudio = encodedAudio.chunks[encodedAudio.chunks.length - 1];
    const audioSec = lastAudio ? (lastAudio.timestampUs + (lastAudio.durationUs || 0)) / 1_000_000 : 0;
    log('audio-enc', 'summary', { peak: +peak.toFixed(4), audioSec: +audioSec.toFixed(2), videoSec: +totalDuration.toFixed(2) });
    if (expectAudio && !(peak > 0.001)) log('issue', 'audio-silent', { peak: String(peak), soundMode });
    if (lastAudio && Math.abs(audioSec - totalDuration) > 0.25) log('issue', 'audio-length-mismatch', { audioSec, videoSec: totalDuration });
    if (expectAudio && (!encodedAudio.supported || encodedAudio.chunks.length === 0)) {
      log('audio-enc', 'empty audio error', { expectAudio, supported: encodedAudio.supported, chunks: encodedAudio.chunks.length });
      throw new Error('AUDIO_ENCODE_EMPTY');
    }
    checkAbort();
    report(0.18);

    // 4. 動画素材フレーム抽出用の一時 <video>（タイムアウト付きでロード待ちハングを防ぐ）
    const closeSeekVideo = (v) => {
      if (!v) return;
      try {
        v.pause();
        v.removeAttribute('src');
        v.load();
      } catch (_) {
        // ignore
      }
    };

    const openSeekVideo = async (label = 'load start') => {
      const tSeekLoad = performance.now();
      log('seek-video', label);
      const v = document.createElement('video');
      v.muted = true;
      v.playsInline = true;
      v.setAttribute('playsinline', '');
      v.setAttribute('webkit-playsinline', '');
      v.preload = 'auto';
      v.src = sourceVideoUrl;
      await new Promise((resolve) => {
        if (v.readyState >= 2) {
          log('seek-video', 'already ready', { readyState: v.readyState });
          resolve();
          return;
        }
        let settled = false;
        const done = (reason) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          v.removeEventListener('loadeddata', onLoaded);
          v.removeEventListener('canplay', onCanPlay);
          v.removeEventListener('error', onErr);
          const ok = v.readyState >= 2 && v.videoWidth > 0;
          log(ok ? 'seek-video' : 'issue', ok ? 'load settled' : 'source-video-not-ready', {
            reason,
            readyState: v.readyState,
            dur: +(v.duration || 0).toFixed(2),
            size: `${v.videoWidth}x${v.videoHeight}`,
            ms: Math.round(performance.now() - tSeekLoad),
          });
          resolve();
        };
        const onLoaded = () => done('loadeddata');
        const onCanPlay = () => done('canplay');
        const onErr = () => done('error');
        const timer = setTimeout(() => done('timeout-10000ms'), 10000);
        v.addEventListener('loadeddata', onLoaded, { once: true });
        v.addEventListener('canplay', onCanPlay, { once: true });
        v.addEventListener('error', onErr, { once: true });
        try {
          v.load();
        } catch (e) {
          done('load-throw:' + String(e));
        }
      });
      return v;
    };

    const waitForVisibleTab = async (frameIdx) => {
      if (typeof document === 'undefined' || !document.hidden) return false;
      log('seek-video', 'paused while hidden on Safari', { f: frameIdx });
      while (typeof document !== 'undefined' && document.hidden) {
        checkAbort();
        await new Promise((resolve) => {
          let settled = false;
          const done = () => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            document.removeEventListener('visibilitychange', done);
            resolve();
          };
          const timer = setTimeout(done, 250);
          document.addEventListener('visibilitychange', done, { once: true });
        });
      }
      log('seek-video', 'resumed after hidden on Safari', { f: frameIdx });
      return true;
    };

    let seekVideo = null;
    let wasHiddenSinceSeekLoad = false;
    const onSeekVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.hidden) {
        wasHiddenSinceSeekLoad = true;
      }
    };
    if (hasVideo) {
      seekVideo = await openSeekVideo('load start');
      if (typeof document !== 'undefined') {
        if (document.hidden) wasHiddenSinceSeekLoad = true;
        document.addEventListener('visibilitychange', onSeekVisibilityChange);
      }
    }

    // 読めないまま続けると、動画パートが固まったファイルが「完了」してしまう
    if (hasVideo && (seekVideo.error || !seekVideo.videoWidth)) {
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onSeekVisibilityChange);
      }
      closeSeekVideo(seekVideo);
      throw new Error('SOURCE_VIDEO_UNREADABLE');
    }

    // 5. VideoEncoder で全フレームをオフライン描画＆エンコード（ストール検知＆ソフトウェア自動リトライ付き）
    const frameDurationUs = Math.round(1_000_000 / fps);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { alpha: false });
    const alpha = highlightOpacity;
    const keyframeInterval = Math.max(1, fps * 2);

    const runVideoEncodePass = async (videoConfig, passLabel = 'primary') => {
      const tPass = performance.now();
      const chunks = [];
      let decoderDesc = null;
      let encErr = null;
      let lastOutputAt = tPass;
      let loggedFirstChunk = false;
      let totalVBytes = 0;

      log('video-enc', `pass[${passLabel}] start`, {
        codec: videoConfig.codec,
        hw: videoConfig.hardwareAcceleration || 'default',
        latency: videoConfig.latencyMode || 'default',
        bitrateMode: videoConfig.bitrateMode || 'default',
        totalFrames,
      });

      const videoEncoder = new VideoEncoder({
        output: (chunk, meta) => {
          lastOutputAt = performance.now();
          if (!decoderDesc && meta && meta.decoderConfig && meta.decoderConfig.description) {
            const desc = meta.decoderConfig.description;
            decoderDesc =
              desc instanceof ArrayBuffer
                ? new Uint8Array(desc)
                : new Uint8Array(desc.buffer, desc.byteOffset, desc.byteLength);
          }
          const data = new Uint8Array(chunk.byteLength);
          chunk.copyTo(data);
          totalVBytes += data.byteLength;
          chunks.push({
            timestampUs: Number.isFinite(chunk.timestamp) ? chunk.timestamp : chunks.length * frameDurationUs,
            durationUs: Number.isFinite(chunk.duration) && chunk.duration > 0 ? chunk.duration : frameDurationUs,
            isKeyframe: chunk.type === 'key',
            data,
          });
          if (!loggedFirstChunk) {
            loggedFirstChunk = true;
            log('video-enc', `pass[${passLabel}] first chunk out`, {
              type: chunk.type,
              bytes: data.byteLength,
              descLen: decoderDesc ? decoderDesc.byteLength : 0,
              ts: chunk.timestamp,
              dur: chunk.duration,
            });
          }
        },
        error: (err) => {
          encErr = err;
          log('video-enc', `pass[${passLabel}] error cb`, { err: String(err) });
        },
      });
      videoEncoder.configure(videoConfig);

      // 動画パートで同じ絵が続いていないかを 0.1 秒おきに縮小画像で見る（シークしても絵が更新されない不具合の検知用）
      const seekStats = { seeks: 0, timeouts: 0, slow: 0, maxMs: 0, maxErrSec: 0 };
      const probeEvery = Math.max(1, Math.round(fps / 10));
      const probe = hasVideo ? document.createElement('canvas') : null;
      if (probe) {
        probe.width = 32;
        probe.height = 18;
      }
      const probeCtx = probe ? probe.getContext('2d', { willReadFrequently: true }) : null;
      let prevProbe = '';
      let sameRun = 0;
      let maxSameRun = 0;
      let seekReloads = 0;
      const safariVideoGuard = hasVideo && isSafariWebKit();
      log('video-enc', `pass[${passLabel}] configured`);

      const arr = initialArray.slice();
      let curStepIdx = 0;
      let curStepAcc = 0;

      const drawSlices = (activeCompare, activeWrite, phase, sweepIndex, fadeProgress) => {
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, width, height);

        for (let i = 0; i < sliceCount; i++) {
          const val = arr[i];
          const dstX = Math.round((i * width) / sliceCount);
          const dstX2 = Math.round(((i + 1) * width) / sliceCount);
          const dstW = dstX2 - dstX;
          const srcX = Math.round((val * width) / sliceCount);
          const srcX2 = Math.round(((val + 1) * width) / sliceCount);
          const srcW = srcX2 - srcX;
          if (dstW > 0 && srcW > 0) {
            const useAfter =
              Boolean(afterPreparedCanvas) &&
              ((phase === 'sweep' && i < sweepIndex) || phase === 'fadeout' || phase === 'outro');
            const srcCanvas = useAfter ? afterPreparedCanvas : preparedCanvas;
            ctx.drawImage(srcCanvas, srcX, 0, srcW, height, dstX, 0, dstW, height);
          }
        }

        if (showGrid && sliceCount <= 160) {
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          for (let i = 1; i < sliceCount; i++) {
            const x = Math.round((i * width) / sliceCount) + 0.5;
            ctx.moveTo(x, 0);
            ctx.lineTo(x, height);
          }
          ctx.stroke();
        }

        const hl = (idx, fill, border) => {
          if (idx < 0 || idx >= sliceCount) return;
          const x = Math.round((idx * width) / sliceCount);
          const x2 = Math.round(((idx + 1) * width) / sliceCount);
          const cw = Math.max(1, x2 - x);
          ctx.fillStyle = fill;
          ctx.fillRect(x, 0, cw, height);
          if (border) {
            const bh = Math.max(4, Math.round(height * 0.012));
            ctx.fillStyle = border;
            ctx.fillRect(x, 0, cw, bh);
            ctx.fillRect(x, height - bh, cw, bh);
          }
        };

        if (phase === 'sorting') {
          for (const idx of activeCompare) {
            if (!activeWrite.includes(idx)) {
              hl(idx, `rgba(250, 204, 21, ${alpha * 0.65})`, null);
            }
          }
          for (const idx of activeWrite) {
            hl(idx, `rgba(239, 68, 68, ${alpha})`, `rgba(254, 202, 202, ${Math.min(1, alpha + 0.35)})`);
          }
        } else if (phase === 'sweep') {
          const head = sweepIndex - 1;
          for (let i = 0; i < sweepIndex; i++) {
            if (i === head) {
              hl(i, `rgba(187, 247, 208, ${Math.min(0.92, alpha + 0.32)})`, '#ffffff');
            } else {
              hl(i, `rgba(34, 197, 94, ${alpha * 0.78})`, `rgba(134, 239, 172, ${Math.min(1, alpha + 0.2)})`);
            }
          }
        } else if (phase === 'fadeout') {
          const rem = 1 - fadeProgress;
          if (rem > 0.005) {
            ctx.fillStyle = `rgba(34, 197, 94, ${alpha * 0.78 * rem})`;
            ctx.fillRect(0, 0, width, height);
          }
        }
      };

      try {
        let lastYield = performance.now();
        let lastLogAt = lastYield;
        let lastPhaseName = '';

        for (let f = 0; f < totalFrames; f++) {
          checkAbort();
          if (encErr) throw encErr;
          if (videoEncoder.state !== 'configured') {
            log('video-enc', `pass[${passLabel}] state not configured`, { f, state: videoEncoder.state });
            throw new Error('VIDEO_ENCODER_CLOSED');
          }

          let curPhaseName = 'outro';
          if (f < introFrames) {
            curPhaseName = 'intro';
            drawSlices([], [], 'intro', 0, 0);
          } else if (f < introFrames + sortFrames) {
            curPhaseName = 'sorting';
            curStepAcc += dt * stepsPerSec;
            const count = Math.floor(curStepAcc);
            curStepAcc -= count;
            let lastCompare = [];
            let lastWrite = [];
            for (let k = 0; k < count && curStepIdx < steps.length; k++) {
              const st = steps[curStepIdx++];
              if (st.t === 'c') {
                lastCompare = [st.a, st.b];
              } else if (st.t === 's') {
                const tmp = arr[st.a];
                arr[st.a] = arr[st.b];
                arr[st.b] = tmp;
                lastWrite = [st.a, st.b];
              } else if (st.t === 'w') {
                arr[st.a] = st.v;
                lastWrite = st.b >= 0 && st.b !== st.a ? [st.a, st.b] : [st.a];
              }
            }
            drawSlices(lastCompare, lastWrite, 'sorting', 0, 0);
          } else if (f < introFrames + sortFrames + sweepFrames) {
            curPhaseName = 'sweep';
            const sf = f - (introFrames + sortFrames);
            const sweepIndex = Math.min(sliceCount, Math.floor(((sf + 1) / sweepFrames) * sliceCount));
            drawSlices([], [], 'sweep', sweepIndex, 0);
          } else if (f < introFrames + sortFrames + sweepFrames + fadeFrames) {
            curPhaseName = 'fadeout';
            const ff = f - (introFrames + sortFrames + sweepFrames);
            const fadeProgress = Math.min(1, (ff + 1) / fadeFrames);
            drawSlices([], [], 'fadeout', sliceCount, fadeProgress);
          } else if (hasVideo && f < introFrames + sortFrames + sweepFrames + fadeFrames + videoFrames) {
            curPhaseName = 'video';
            const vf = f - (introFrames + sortFrames + sweepFrames + fadeFrames);
            const targetTime = videoStartTime + vf * dt;
            // iOS WebKit は裏タブ中に <video> のハードウェアデコーダを破棄し、復帰後も同じ絵を返し続けるため
            // Safari では可視状態まで待ってから <video> を作り直してシークする
            if (safariVideoGuard) {
              if (typeof document !== 'undefined' && document.hidden) {
                await waitForVisibleTab(f);
                wasHiddenSinceSeekLoad = true;
                lastOutputAt = performance.now();
              }
              if (wasHiddenSinceSeekLoad) {
                wasHiddenSinceSeekLoad = false;
                const fresh = await openSeekVideo('reload after hidden');
                if (fresh && fresh.videoWidth > 0 && !fresh.error) {
                  closeSeekVideo(seekVideo);
                  seekVideo = fresh;
                }
                lastOutputAt = performance.now();
              }
            }
            const timedOut = await seekVideoElement(seekVideo, targetTime, log, seekStats);
            if (timedOut && seekReloads < 3 && (typeof document === 'undefined' || !document.hidden)) {
              seekReloads++;
              const fresh = await openSeekVideo('reload after seek-timeout');
              if (fresh && fresh.videoWidth > 0 && !fresh.error) {
                closeSeekVideo(seekVideo);
                seekVideo = fresh;
                await seekVideoElement(seekVideo, targetTime, log, seekStats);
              }
              lastOutputAt = performance.now();
            }
            if (seekVideo.error) throw new Error('SOURCE_VIDEO_UNREADABLE');
            drawSourceToContext(ctx, seekVideo, seekVideo.videoWidth, seekVideo.videoHeight, width, height, imageFit);
            if (probeCtx && vf % probeEvery === 0) {
              probeCtx.drawImage(canvas, 0, 0, 32, 18);
              const cur = probeCtx.getImageData(0, 0, 32, 18).data.join();
              sameRun = cur === prevProbe ? sameRun + 1 : 0;
              maxSameRun = Math.max(maxSameRun, sameRun);
              prevProbe = cur;
            }
          } else if (hasVideo && seekVideo) {
            curPhaseName = 'outro-video';
            drawSourceToContext(ctx, seekVideo, seekVideo.videoWidth, seekVideo.videoHeight, width, height, imageFit);
          } else {
            curPhaseName = 'outro';
            drawSlices([], [], 'outro', sliceCount, 1);
          }

          if (curPhaseName !== lastPhaseName) {
            lastPhaseName = curPhaseName;
            log('video-enc', `phase -> ${curPhaseName}`, { f: `${f}/${totalFrames}`, q: videoEncoder.encodeQueueSize, chunksOut: chunks.length });
          }

          const timestampUs = Math.round((f * 1_000_000) / fps);
          const videoFrame = new VideoFrame(canvas, {
            timestamp: timestampUs,
            duration: frameDurationUs,
          });
          videoEncoder.encode(videoFrame, { keyFrame: f % keyframeInterval === 0 });
          videoFrame.close();

          // VideoToolbox / GPU サーフェス枯渇を防ぐため同時キュー上限を 3 に抑制し、ストール監視付きで待機
          if (videoEncoder.encodeQueueSize > 3) {
            await waitForEncoderQueue(videoEncoder, 3, checkAbort, () => encErr, 8000, log, `video@${f}`);
          }

          const now = performance.now();
          if (now - lastLogAt >= 600 || f === 0 || f === totalFrames - 1) {
            lastLogAt = now;
            log('video-enc', `frame ${f + 1}/${totalFrames}`, {
              phase: curPhaseName,
              q: videoEncoder.encodeQueueSize,
              chunksOut: chunks.length,
              lastOutAgoMs: Math.round(now - lastOutputAt),
            });
          }

          if (now - lastYield >= 24) {
            lastYield = now;
            report(0.18 + ((f + 1) / totalFrames) * 0.78);
            const tY = performance.now();
            await yieldToUI();
            const yMs = Math.round(performance.now() - tY);
            if (yMs >= 120) {
              log('yield', 'slow yieldToUI', { yMs, f, vis: typeof document !== 'undefined' ? document.visibilityState : '' });
            }
          }
        }

        log('video-enc', `pass[${passLabel}] flush start`, { q: videoEncoder.encodeQueueSize, chunksOut: chunks.length });
        try {
          await withTimeout(videoEncoder.flush(), 15000, 'VIDEO_FLUSH_TIMEOUT');
          log('video-enc', `pass[${passLabel}] flush done`, { chunks: chunks.length, totalVBytes, ms: Math.round(performance.now() - tPass) });
        } catch (flushErr) {
          log('video-enc', `pass[${passLabel}] flush err`, { err: String(flushErr), chunks: chunks.length, totalFrames });
          // ほぼ全フレーム出力済みならハング扱いせずそのまま完了させる
          if (
            flushErr &&
            flushErr.message === 'VIDEO_FLUSH_TIMEOUT' &&
            chunks.length >= Math.max(1, totalFrames - 4)
          ) {
            log('video-enc', 'proceeding with emitted chunks despite flush timeout', { chunks: chunks.length });
          } else {
            throw flushErr;
          }
        }
        if (encErr) throw encErr;
        if (chunks.length === 0) throw new Error('VIDEO_ENCODE_EMPTY');
        if (hasVideo) {
          const sameSec = +((maxSameRun * probeEvery) / fps).toFixed(2);
          log('video-enc', 'source video summary', { ...seekStats, sameSec });
          if (seekStats.timeouts) log('issue', 'seek-timeout', seekStats);
          if (sameSec >= 0.5) log('issue', 'source-video-static', { sameSec }); // 元から静止している動画でも出る
        }
        const droppedRun = maxDroppedRun(chunks, totalFrames, fps);
        log('video-enc', `pass[${passLabel}] frames`, { expected: totalFrames, got: chunks.length, droppedRun });
        return { videoChunks: chunks, videoDecoderDesc: decoderDesc, droppedRun };
      } finally {
        if (videoEncoder.state !== 'closed') {
          try {
            videoEncoder.close();
          } catch (_) {
            // ignore
          }
        }
      }
    };

    let videoChunks = [];
    let videoDecoderDesc = null;
    let usedCodec = pipeline.videoConfig.codec;
    try {
      try {
        let pass = await runVideoEncodePass(pipeline.videoConfig, 'primary');
        // 0.1 秒以上の連続欠落は固まって見えるので 1 回だけ撮り直し、欠落の少ない方を使う
        if (pass.droppedRun / fps >= 0.1) {
          try {
            report(0.18);
            const again = await runVideoEncodePass(pipeline.videoConfig, 'redo-dropped');
            if (again.droppedRun < pass.droppedRun) pass = again;
          } catch (redoErr) {
            if (redoErr && redoErr.message === 'EXPORT_ABORTED') throw redoErr;
            log('video-enc', 'redo failed, keeping first pass', { err: String(redoErr) });
          }
        }
        videoChunks = pass.videoChunks;
        videoDecoderDesc = pass.videoDecoderDesc;
        if (pass.videoChunks.length < totalFrames) {
          log('issue', 'frames-dropped', { expected: totalFrames, got: pass.videoChunks.length, droppedRun: pass.droppedRun });
        }
      } catch (firstErr) {
        log('video-enc', 'primary pass failed', { err: String(firstErr) });
        if (firstErr && firstErr.message === 'EXPORT_ABORTED') throw firstErr;
        log('issue', 'encoder-failed', { err: String(firstErr) });
        if ((firstErr && firstErr.message === 'SOURCE_VIDEO_UNREADABLE') || pipeline.container !== 'mp4') {
          throw firstErr;
        }
        // ハードウェアエンコーダのランダムストール時、Constrained Baseline + software で自動リトライ
        const retryLevel = h264LevelAbove42(width, height, fps) || '2a';
        const retryConfigs = [
          // quality でストールする端末では、従来動いていた realtime に戻す
          ...(pipeline.videoConfig.latencyMode === 'quality'
            ? [{ ...pipeline.videoConfig, latencyMode: 'realtime' }]
            : []),
          // Baseline で失敗するサイズ向け。realtime なので B フレームは出ない
          { ...pipeline.videoConfig, codec: `avc1.6400${retryLevel}`, latencyMode: 'realtime' },
          {
            codec: `avc1.42c0${retryLevel}`,
            width,
            height,
            framerate: fps,
            bitrate: pipeline.videoConfig.bitrate,
            latencyMode: 'realtime',
            hardwareAcceleration: 'prefer-software',
            avc: { format: 'avc' },
          },
          {
            codec: 'avc1.42001f',
            width,
            height,
            framerate: fps,
            bitrate: pipeline.videoConfig.bitrate,
            latencyMode: 'realtime',
            hardwareAcceleration: 'prefer-software',
            avc: { format: 'avc' },
          },
        ];
        let recovered = null;
        for (let ri = 0; ri < retryConfigs.length; ri++) {
          const rcfg = retryConfigs[ri];
          try {
            log('video-enc', `retry[${ri}] check support`, { codec: rcfg.codec });
            const sup = await withTimeout(VideoEncoder.isConfigSupported(rcfg), 3000, 'RETRY_SUPPORT_TIMEOUT');
            if (!sup || !sup.supported) {
              log('video-enc', `retry[${ri}] unsupported`, { codec: rcfg.codec });
              continue;
            }
            report(0.18);
            recovered = await runVideoEncodePass(rcfg, `retry-${ri}`);
            usedCodec = rcfg.codec;
            break;
          } catch (retryErr) {
            log('video-enc', `retry[${ri}] failed`, { err: String(retryErr) });
            if (retryErr && (retryErr.message === 'EXPORT_ABORTED' || retryErr.message === 'SOURCE_VIDEO_UNREADABLE')) throw retryErr;
          }
        }
        if (!recovered) throw firstErr;
        videoChunks = recovered.videoChunks;
        if (videoChunks.length < totalFrames) {
          log('issue', 'frames-dropped', { expected: totalFrames, got: videoChunks.length, droppedRun: recovered.droppedRun });
        }
        videoDecoderDesc = recovered.videoDecoderDesc;
      }
    } finally {
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onSeekVisibilityChange);
      }
      closeSeekVideo(seekVideo);
    }

    checkAbort();
    report(0.98);

    const makeVerify = (chunks, description) => (isStale) =>
      verifyVideo({ chunks, description, codec: usedCodec, width, height, fps, isStale });

    if (pipeline.container === 'mp4') {
      const tMux = performance.now();
      log('mux', 'mp4 start', { vChunks: videoChunks.length, aChunks: encodedAudio.chunks.length, avcCLen: videoDecoderDesc ? videoDecoderDesc.byteLength : 0 });
      const normalized = convertAnnexBChunksToAvcc(videoChunks, videoDecoderDesc);
      if (!normalized.avcC || normalized.avcC.byteLength === 0) {
        log('mux', 'MP4_MISSING_AVCC');
        throw new Error('MP4_MISSING_AVCC');
      }
      const mp4Bytes = muxMP4({
        width,
        height,
        fps,
        videoChunks: normalized.videoChunks,
        videoAvcC: normalized.avcC,
        audioChunks: encodedAudio.chunks,
        audioSampleRate: encodedAudio.sampleRate || audioSampleRate,
        audioChannels: encodedAudio.channels || (renderedAudio ? Math.min(2, renderedAudio.numberOfChannels) : 2),
        audioSpecificConfig: encodedAudio.codecPrivate,
        audioBitrate: pipeline.audioBitrate,
        durationMs: Math.round(totalDuration * 1000),
      });
      log('mux', 'mp4 done', { bytes: mp4Bytes.byteLength, ms: Math.round(performance.now() - tMux) });
      report(1);
      return {
        blob: new Blob([mp4Bytes], { type: 'video/mp4' }),
        ext: 'mp4',
        durationSec: totalDuration,
        verify: makeVerify(normalized.videoChunks, normalized.avcC),
      };
    }

    const tMux = performance.now();
    log('mux', 'webm start', { vChunks: videoChunks.length, aChunks: encodedAudio.chunks.length });
    const webmBytes = muxWebM({
      width,
      height,
      fps,
      videoCodecId: pipeline.webmId,
      videoChunks,
      audioChunks: encodedAudio.chunks,
      audioSampleRate,
      audioChannels: renderedAudio ? Math.min(2, renderedAudio.numberOfChannels) : 2,
      audioCodecPrivate: encodedAudio.codecPrivate,
      durationMs: Math.round(totalDuration * 1000),
    });
    log('mux', 'webm done', { bytes: webmBytes.byteLength, ms: Math.round(performance.now() - tMux) });

    report(1);
    return {
      blob: new Blob([webmBytes], { type: 'video/webm' }),
      ext: 'webm',
      durationSec: totalDuration,
      verify: makeVerify(videoChunks, null),
    };
  }

  const api = {
    isSupported: () =>
      typeof VideoEncoder !== 'undefined' &&
      typeof VideoFrame !== 'undefined' &&
      typeof AudioEncoder !== 'undefined' &&
      typeof AudioData !== 'undefined',
    exportOfflineVideo,
    muxMP4,
    muxWebM,
    extractAscFromEsDescriptor,
    normalizeAudioSpecificConfig,
    stripAdtsHeaderIfPresent,
    packAudioSamples,
    calcTargetVideoBitrate,
    maxDroppedRun,
    h264LevelAbove42,
    extractAacAsAdts,
    decodeAudioFile,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.VideoExporter = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
