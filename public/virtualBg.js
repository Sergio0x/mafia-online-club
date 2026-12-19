// Виртуальные фоны и размытие камеры в стиле Discord (на базе MediaPipe Selfie Segmenter)
// Загружается лениво только при выборе размытия или фоновой картинки — при режиме «Без фона»
// не тратит ни трафик, ни CPU/GPU.
(function initVirtualBgModule() {
  const TASKS_VISION_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/+esm';
  const TASKS_WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm';
  const MODEL_LANDSCAPE_URL =
    'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter_landscape/float16/latest/selfie_segmenter_landscape.tflite';
  const MODEL_SQUARE_URL =
    'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite';

  let segmenter = null;
  let segmenterPromise = null;
  let segmenterLabels = [];
  let singleMaskInvertCalibrated = null; // null | boolean (auto-calibrated via categoryMask!)

  // Текущая активная сессия обработки
  let active = false;
  let loopTimer = null;
  let rawVideoEl = null;
  let outCanvas = null;
  let outCtx = null;
  let fgCanvas = null;
  let fgCtx = null;
  let maskCanvas = null;
  let maskCtx = null;
  let maskImageData = null;
  let prevAlpha = null;
  let blurCanvas = null;
  let blurCtx = null;
  let processedStream = null;
  let processedTrack = null;
  let currentMode = 'none';
  let currentImageEl = null;
  let currentImageUrl = '';
  let targetFps = 24;
  let lastVideoTime = -1;
  let lastTimestampMs = 0;

  const imageCache = new Map();

  function supportsCanvasFilter(ctx) {
    try {
      ctx.filter = 'blur(4px)';
      const ok = ctx.filter === 'blur(4px)';
      ctx.filter = 'none';
      return ok;
    } catch {
      return false;
    }
  }

  let canvasFilterSupported = null;

  function loadImage(url) {
    if (!url) return Promise.resolve(null);
    if (imageCache.has(url)) {
      const cached = imageCache.get(url);
      if (cached.complete && cached.naturalWidth > 0) return Promise.resolve(cached);
    }
    return new Promise((resolve) => {
      const img = new Image();
      if (!url.startsWith('data:')) {
        img.crossOrigin = 'anonymous';
      }
      img.onload = () => {
        imageCache.set(url, img);
        resolve(img);
      };
      img.onerror = () => resolve(null);
      img.src = url;
    });
  }

  async function ensureSegmenter(onStatus) {
    if (segmenter) return segmenter;
    if (segmenterPromise) return segmenterPromise;

    segmenterPromise = (async () => {
      if (typeof onStatus === 'function') {
        onStatus('Загружаю нейросеть для фона…');
      }
      const visionPkg = await import(TASKS_VISION_URL);
      const { FilesetResolver, ImageSegmenter } = visionPkg;
      const vision = await FilesetResolver.forVisionTasks(TASKS_WASM_URL);

      const attempts = [
        { model: MODEL_LANDSCAPE_URL, delegate: 'CPU' },
        { model: MODEL_LANDSCAPE_URL, delegate: 'GPU' },
        { model: MODEL_SQUARE_URL, delegate: 'CPU' },
        { model: MODEL_SQUARE_URL, delegate: 'GPU' },
      ];

      let lastErr = null;
      for (const cfg of attempts) {
        try {
          const inst = await ImageSegmenter.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: cfg.model,
              delegate: cfg.delegate,
            },
            runningMode: 'VIDEO',
            outputConfidenceMasks: true,
            outputCategoryMask: true,
          });
          segmenter = inst;
          singleMaskInvertCalibrated = null;
          try {
            segmenterLabels = typeof inst.getLabels === 'function' ? inst.getLabels() || [] : [];
          } catch {
            segmenterLabels = [];
          }
          return inst;
        } catch (err) {
          lastErr = err;
        }
      }
      throw lastErr || new Error('Не удалось запустить нейросеть фона');
    })();

    try {
      return await segmenterPromise;
    } catch (err) {
      segmenterPromise = null;
      throw err;
    }
  }

  function extractPersonMaskData(result) {
    const masks = result?.confidenceMasks;
    if (!masks || masks.length === 0) return null;

    let maskObj = null;
    let invert = false;

    if (masks.length >= 2) {
      const personIdx = segmenterLabels.findIndex((l) => /person|selfie|foreground/i.test(String(l)));
      if (personIdx >= 0 && masks[personIdx]) {
        maskObj = masks[personIdx];
      } else {
        // Стандарт MediaPipe binary selfie_segmenter: [0]=background, [1]=person
        maskObj = masks[1];
      }
      const floatData = maskObj.getAsFloat32Array();
      return { width: maskObj.width, height: maskObj.height, floatData, invert: false };
    }

    // Одноканальная маска: самокалибруемся по categoryMask (0 = фон, 1 = человек по спеке MediaPipe)
    maskObj = masks[0];
    const floatData = maskObj.getAsFloat32Array();

    if (singleMaskInvertCalibrated === null && result.categoryMask) {
      try {
        const cat = result.categoryMask.getAsUint8Array();
        let sumBg = 0;
        let cntBg = 0;
        let sumFg = 0;
        let cntFg = 0;
        const step = Math.max(1, Math.floor(cat.length / 2000));
        for (let i = 0; i < cat.length; i += step) {
          if (cat[i] === 0) {
            sumBg += floatData[i];
            cntBg += 1;
          } else {
            sumFg += floatData[i];
            cntFg += 1;
          }
        }
        if (cntBg >= 20 && cntFg >= 20) {
          singleMaskInvertCalibrated = sumBg / cntBg > sumFg / cntFg;
        }
      } catch {
        // ignore categoryMask calibration error
      }
    }

    if (singleMaskInvertCalibrated !== null) {
      invert = singleMaskInvertCalibrated;
    } else {
      const lbl = String(segmenterLabels[0] || '');
      invert = /background/i.test(lbl);
    }

    return { width: maskObj.width, height: maskObj.height, floatData, invert };
  }

  function smoothstep(edge0, edge1, x) {
    const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
  }

  function drawCoverImage(ctx, img, w, h) {
    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    if (!iw || !ih) return;
    const scale = Math.max(w / iw, h / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    const dx = (w - dw) / 2;
    const dy = (h - dh) / 2;
    ctx.drawImage(img, dx, dy, dw, dh);
  }

  function drawBlurredBackground(ctx, video, w, h, strong) {
    if (canvasFilterSupported === null) {
      canvasFilterSupported = supportsCanvasFilter(ctx);
    }
    if (canvasFilterSupported) {
      ctx.save();
      ctx.filter = strong ? 'blur(18px)' : 'blur(9px)';
      // Слегка увеличиваем масштаб, чтобы по краям кадра не было тёмного ореола от blur
      const pad = strong ? 24 : 14;
      ctx.drawImage(video, -pad, -pad, w + pad * 2, h + pad * 2);
      ctx.restore();
      return;
    }

    // Универсальный фолбэк для старого Safari (без ctx.filter): даунскейл + плавный апскейл
    if (!blurCanvas) {
      blurCanvas = document.createElement('canvas');
      blurCtx = blurCanvas.getContext('2d', { alpha: false });
    }
    const factor = strong ? 22 : 12;
    const bw = Math.max(16, Math.round(w / factor));
    const bh = Math.max(12, Math.round(h / factor));
    if (blurCanvas.width !== bw || blurCanvas.height !== bh) {
      blurCanvas.width = bw;
      blurCanvas.height = bh;
    }
    blurCtx.imageSmoothingEnabled = true;
    blurCtx.drawImage(video, 0, 0, bw, bh);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(blurCanvas, 0, 0, w, h);
    ctx.restore();
  }

  function renderFrame() {
    if (!active || !rawVideoEl || !outCanvas || !outCtx) return;

    const vw = rawVideoEl.videoWidth;
    const vh = rawVideoEl.videoHeight;
    if (rawVideoEl.readyState >= 2 && vw > 0 && vh > 0) {
      // Ограничиваем размер обработки до 640px по ширине (или 720p), чтобы сохранять плавный FPS
      const maxW = vw > 960 ? 854 : vw;
      const scale = Math.min(1, maxW / vw);
      const cw = Math.max(160, Math.round((vw * scale) / 2) * 2);
      const ch = Math.max(120, Math.round((vh * scale) / 2) * 2);

      if (outCanvas.width !== cw || outCanvas.height !== ch) {
        outCanvas.width = cw;
        outCanvas.height = ch;
        fgCanvas.width = cw;
        fgCanvas.height = ch;
      }

      if (currentMode === 'none' || !segmenter) {
        outCtx.drawImage(rawVideoEl, 0, 0, cw, ch);
      } else {
        const videoTime = rawVideoEl.currentTime;
        const shouldSegment = videoTime !== lastVideoTime || !maskImageData;
        if (shouldSegment) {
          lastVideoTime = videoTime;
          let ts = performance.now();
          if (ts <= lastTimestampMs) ts = lastTimestampMs + 1;
          lastTimestampMs = ts;

          let result = null;
          try {
            result = segmenter.segmentForVideo(rawVideoEl, ts);
            const extracted = extractPersonMaskData(result);
            if (extracted) {
              const { width: mw, height: mh, floatData, invert } = extracted;
              if (maskCanvas.width !== mw || maskCanvas.height !== mh) {
                maskCanvas.width = mw;
                maskCanvas.height = mh;
                maskImageData = maskCtx.createImageData(mw, mh);
                prevAlpha = new Float32Array(mw * mh);
              }
              const pixels = maskImageData.data;
              const len = mw * mh;
              for (let i = 0; i < len; i++) {
                const rawP = invert ? 1 - floatData[i] : floatData[i];
                const shaped = smoothstep(0.26, 0.72, rawP);
                const blended = prevAlpha[i] * 0.24 + shaped * 0.76;
                prevAlpha[i] = blended;
                const p4 = i * 4;
                pixels[p4] = 255;
                pixels[p4 + 1] = 255;
                pixels[p4 + 2] = 255;
                pixels[p4 + 3] = (blended * 255) | 0;
              }
              maskCtx.putImageData(maskImageData, 0, 0);
            }
          } catch {
            // если кадр временно не сегментировался — рисуем исходное видео
          } finally {
            if (result) {
              try {
                if (typeof result.close === 'function') {
                  result.close();
                } else {
                  if (result.categoryMask && typeof result.categoryMask.close === 'function') {
                    result.categoryMask.close();
                  }
                  if (Array.isArray(result.confidenceMasks)) {
                    for (const m of result.confidenceMasks) {
                      if (m && typeof m.close === 'function') m.close();
                    }
                  }
                }
              } catch {}
            }
          }
        }

        // 1. Рисуем выбранный фон (размытие или картинка)
        if (currentMode === 'blur-soft') {
          drawBlurredBackground(outCtx, rawVideoEl, cw, ch, false);
        } else if (currentMode === 'blur-strong') {
          drawBlurredBackground(outCtx, rawVideoEl, cw, ch, true);
        } else if (currentImageEl && currentImageEl.complete && currentImageEl.naturalWidth > 0) {
          drawCoverImage(outCtx, currentImageEl, cw, ch);
        } else {
          drawBlurredBackground(outCtx, rawVideoEl, cw, ch, false);
        }

        // 2. Вырезаем человека мягкой альфа-маской и накладываем поверх фона
        if (maskImageData) {
          fgCtx.globalCompositeOperation = 'source-over';
          fgCtx.clearRect(0, 0, cw, ch);
          fgCtx.drawImage(rawVideoEl, 0, 0, cw, ch);
          fgCtx.globalCompositeOperation = 'destination-in';
          fgCtx.imageSmoothingEnabled = true;
          fgCtx.imageSmoothingQuality = 'high';
          fgCtx.drawImage(maskCanvas, 0, 0, cw, ch);
          fgCtx.globalCompositeOperation = 'source-over';

          outCtx.drawImage(fgCanvas, 0, 0, cw, ch);
        } else {
          outCtx.drawImage(rawVideoEl, 0, 0, cw, ch);
        }
      }
    }

    const delay = document.hidden ? 120 : Math.max(28, Math.round(1000 / targetFps));
    loopTimer = setTimeout(renderFrame, delay);
  }

  function isSupported() {
    try {
      const c = document.createElement('canvas');
      return typeof c.captureStream === 'function';
    } catch {
      return false;
    }
  }

  function stop() {
    active = false;
    if (loopTimer) {
      clearTimeout(loopTimer);
      loopTimer = null;
    }
    if (processedTrack) {
      try { processedTrack.stop(); } catch {}
      processedTrack = null;
    }
    processedStream = null;
    if (rawVideoEl) {
      rawVideoEl.pause();
      rawVideoEl.srcObject = null;
    }
    lastVideoTime = -1;
    prevAlpha = null;
    maskImageData = null;
  }

  async function setEffect({ mode = 'none', imageUrl = '', onStatus } = {}) {
    currentMode = mode || 'none';
    currentImageUrl = imageUrl || '';
    if (currentMode !== 'none' && currentMode !== 'blur-soft' && currentMode !== 'blur-strong' && currentImageUrl) {
      currentImageEl = await loadImage(currentImageUrl);
    } else {
      currentImageEl = null;
    }
    if (currentMode !== 'none') {
      await ensureSegmenter(onStatus);
    }
  }

  async function start({ rawTrack, mode = 'blur-soft', imageUrl = '', fps = 24, onStatus } = {}) {
    if (!isSupported()) {
      throw new Error('Браузер не поддерживает виртуальные фоны.');
    }
    if (!rawTrack || rawTrack.readyState !== 'live') {
      throw new Error('Камера не активна.');
    }

    targetFps = Math.max(12, Math.min(30, Number(fps) || 24));
    await setEffect({ mode, imageUrl, onStatus });

    stop();

    if (!rawVideoEl) {
      rawVideoEl = document.createElement('video');
      rawVideoEl.muted = true;
      rawVideoEl.autoplay = true;
      rawVideoEl.playsInline = true;
      rawVideoEl.setAttribute('playsinline', '');
      rawVideoEl.setAttribute('webkit-playsinline', '');
    }
    rawVideoEl.srcObject = new MediaStream([rawTrack]);
    await rawVideoEl.play().catch(() => {});

    // Дожидаемся первых размеров кадра (до 1.5 сек)
    const waitStart = Date.now();
    while ((rawVideoEl.videoWidth === 0 || rawVideoEl.readyState < 2) && Date.now() - waitStart < 1500) {
      await new Promise((r) => setTimeout(r, 35));
    }

    const w = Math.max(320, Math.min(854, rawVideoEl.videoWidth || 640));
    const h = Math.max(180, Math.round((w * (rawVideoEl.videoHeight || 360)) / (rawVideoEl.videoWidth || 640)));

    if (!outCanvas) {
      outCanvas = document.createElement('canvas');
      outCtx = outCanvas.getContext('2d', { alpha: false });
      fgCanvas = document.createElement('canvas');
      fgCtx = fgCanvas.getContext('2d');
      maskCanvas = document.createElement('canvas');
      maskCtx = maskCanvas.getContext('2d');
    }
    outCanvas.width = w;
    outCanvas.height = h;
    fgCanvas.width = w;
    fgCanvas.height = h;

    active = true;
    renderFrame();

    processedStream = outCanvas.captureStream(targetFps);
    processedTrack = processedStream.getVideoTracks()[0];

    if (typeof onStatus === 'function') {
      onStatus('');
    }
    return { processedTrack, stream: processedStream };
  }

  window.VirtualBgEngine = {
    isSupported,
    start,
    setEffect,
    stop,
    isActive: () => active,
  };
})();
