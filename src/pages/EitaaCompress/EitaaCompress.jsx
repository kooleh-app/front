import { useCallback, useEffect, useRef, useState } from 'react';
import { FFmpeg } from '@project516/ffmpeg-wasm';
import {
  CompressionError,
  CODEC_OPTIONS,
  DEFAULT_COMPRESSION_SETTINGS,
  ENCODER_PRESETS,
  FPS_OPTIONS,
  MAXIMUM_QUALITY_SETTINGS,
  PIXEL_FORMATS,
  PRESET_MAXIMUM_QUALITY,
  PRESET_SIZE_LIMIT,
  RESOLUTION_OPTIONS,
  createCompressionSettings,
  estimateOutputSize,
  MAX_AUTO_ATTEMPTS,
  MAX_OUTPUT_BYTES,
  buildFfmpegArgs,
  calculateEncodingPlan,
  computeNextVideoKbps,
  formatSize,
  inputFileName,
  mapCompressionError,
  outputFileName,
  parseProbeJson,
  toPersianNumber,
  validateInputFile,
} from '../../utils/videoCompression';
import styles from './EitaaCompress.module.css';

const ACTIVE_PHASES = new Set(['loading_engine', 'preparing', 'compressing']);

function getFfmpegAssetBase() {
  const rawBase = import.meta.env.BASE_URL || '/';
  const normalized = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
  const basePath = normalized.startsWith('/') ? normalized : `/${normalized}`;
  return new URL(`${basePath}ffmpeg/`, window.location.origin).href;
}

function readTextFile(data) {
  if (typeof data === 'string') return data;
  return new TextDecoder().decode(data);
}

function describeAttempt(attempt) {
  return {
    resolution: `${toPersianNumber(attempt.width)}×${toPersianNumber(attempt.height)}`,
    videoBitrate: toPersianNumber(attempt.videoKbps),
    audioBitrate: toPersianNumber(attempt.audioKbps),
  };
}

export default function EitaaCompress() {
  const [phase, setPhase] = useState('idle');
  const [engineReady, setEngineReady] = useState(false);
  const [sourceFile, setSourceFile] = useState(null);
  const [fileInfo, setFileInfo] = useState(null);
  const [attempts, setAttempts] = useState([]);
  const [currentAttempt, setCurrentAttempt] = useState(null);
  const [progress, setProgress] = useState(0);
  const [statusText, setStatusText] = useState('');
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [settings, setSettings] = useState(DEFAULT_COMPRESSION_SETTINGS);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [estimatedSize, setEstimatedSize] = useState(null);

  const ffmpegRef = useRef(null);
  const activeJobRef = useRef(null);
  const jobCounterRef = useRef(0);
  const resultUrlRef = useRef(null);
  const mountedRef = useRef(true);

  const revokeResultUrl = useCallback(() => {
    if (resultUrlRef.current) {
      URL.revokeObjectURL(resultUrlRef.current);
      resultUrlRef.current = null;
    }
  }, []);

  const terminateEngine = useCallback(() => {
    const ffmpeg = ffmpegRef.current;
    ffmpegRef.current = null;
    if (ffmpeg) {
      try {
        ffmpeg.terminate();
      } catch {
        // The worker may already be gone.
      }
    }
    if (mountedRef.current) setEngineReady(false);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const job = activeJobRef.current;
      if (job) job.cancelled = true;
      activeJobRef.current = null;
      revokeResultUrl();
      const ffmpeg = ffmpegRef.current;
      ffmpegRef.current = null;
      if (ffmpeg) {
        try {
          ffmpeg.terminate();
        } catch {
          // Ignore teardown errors.
        }
      }
    };
  }, [revokeResultUrl]);

  useEffect(() => {
    if (!sourceFile || !fileInfo) return undefined;
    const url = URL.createObjectURL(sourceFile);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.onloadedmetadata = () => {
      const probe = { duration: video.duration, displayWidth: video.videoWidth, displayHeight: video.videoHeight, hasAudio: true, fps: 30 };
      setEstimatedSize(estimateOutputSize({ probe, settings }));
      URL.revokeObjectURL(url);
    };
    video.onerror = () => URL.revokeObjectURL(url);
    video.src = url;
    return () => { video.src = ''; URL.revokeObjectURL(url); };
  }, [sourceFile, fileInfo, settings]);

  const cancelActiveJob = useCallback(() => {
    const job = activeJobRef.current;
    if (!job) return;
    job.cancelled = true;
    activeJobRef.current = null;
    terminateEngine();
    setCurrentAttempt(null);
    setProgress(0);
    setError(null);
    setPhase('cancelled');
    setStatusText('فشرده‌سازی لغو شد. می‌توانید ویدیوی دیگری انتخاب کنید یا دوباره تلاش کنید.');
  }, [terminateEngine]);

  const startCompression = useCallback(async (file, options) => {
    if (!file) return;

    // A new run always supersedes and cancels the previous one.
    const previousJob = activeJobRef.current;
    if (previousJob) {
      previousJob.cancelled = true;
      activeJobRef.current = null;
      terminateEngine();
    }

    revokeResultUrl();
    setResult(null);
    setError(null);
    setAttempts([]);
    setCurrentAttempt(null);
    setProgress(0);
    setStatusText('');
    setSourceFile(file);
    setFileInfo({ name: file.name || 'video', size: file.size || 0 });

    const validation = validateInputFile(file);
    if (!validation.ok) {
      setPhase('error');
      setError({ code: validation.code, message: validation.message });
      return;
    }

    const job = { id: ++jobCounterRef.current, cancelled: false };
    activeJobRef.current = job;
    const isCurrent = () => mountedRef.current && activeJobRef.current === job && !job.cancelled;
    const logs = [];
    let stage = 'engine';
    let ffmpeg = null;
    let inputName = inputFileName(file.name);
    let handleLog = null;
    let handleProgress = null;

    const cleanupFiles = async (targetFfmpeg, names) => {
      if (!targetFfmpeg) return;
      for (const name of names) {
        try {
          await targetFfmpeg.deleteFile(name);
        } catch {
          // File may not exist or the worker may have been terminated.
        }
      }
    };

    try {
      if (typeof WebAssembly === 'undefined' || typeof Worker === 'undefined') {
        throw new CompressionError(
          'ENGINE_LOAD',
          'مرورگر شما از WebAssembly یا Web Worker پشتیبانی نمی‌کند. لطفاً از نسخهٔ جدید مرورگر دیگری استفاده کنید.',
        );
      }

      ffmpeg = ffmpegRef.current;
      if (!ffmpeg || !ffmpeg.loaded) {
        if (ffmpeg) {
          try {
            ffmpeg.terminate();
          } catch {
            // ignore
          }
        }
        ffmpeg = new FFmpeg();
        ffmpegRef.current = ffmpeg;
        setPhase('loading_engine');
        setStatusText('بارگذاری موتور فشرده‌سازی… (فقط بار اول کمی طول می‌کشد)');
        const assetBase = getFfmpegAssetBase();
        try {
          await ffmpeg.load({
            coreURL: `${assetBase}ffmpeg-core.js`,
            wasmURL: `${assetBase}ffmpeg-core.wasm`,
            classWorkerURL: `${assetBase}worker.js`,
          });
        } catch (loadError) {
          if (ffmpegRef.current === ffmpeg) {
            try {
              ffmpeg.terminate();
            } catch {
              // ignore
            }
            ffmpegRef.current = null;
            if (mountedRef.current) setEngineReady(false);
          }
          if (!isCurrent()) return;
          throw mapCompressionError(loadError, { stage: 'engine' });
        }
        if (!isCurrent()) return;
        setEngineReady(true);
      }

      if (!isCurrent()) return;
      stage = 'compression';
      setPhase('preparing');
      setStatusText('آماده‌سازی و بررسی ویدیو…');
      setProgress(0);

      handleLog = ({ message }) => {
        if (!message) return;
        console.warn('FFLOG', String(message));
        logs.push(String(message));
        if (logs.length > 80) logs.shift();
      };
      handleProgress = ({ progress: value }) => {
        if (!isCurrent() || !Number.isFinite(value)) return;
        setProgress(Math.max(0, Math.min(100, Math.round(value * 100))));
      };
      ffmpeg.on('log', handleLog);
      ffmpeg.on('progress', handleProgress);

      const inputBytes = new Uint8Array(await file.arrayBuffer());
      if (!isCurrent()) return;
      await ffmpeg.writeFile(inputName, inputBytes);
      if (!isCurrent()) return;

      let probe;
      try {
        // The wasm ffprobe build writes its result file but does not report exit code 0.
        // We rely on the generated JSON file and validate it below instead of the return code.
        await ffmpeg.ffprobe([
          '-v', 'error',
          '-print_format', 'json',
          '-show_format',
          '-show_streams',
          inputName,
          '-o', 'probe.json',
        ]);
        if (!isCurrent()) return;
        const probeRaw = await ffmpeg.readFile('probe.json', 'utf8');
        if (!isCurrent()) return;
        let probeJson;
        try {
          probeJson = JSON.parse(readTextFile(probeRaw));
        } catch {
          throw new CompressionError(
            'INVALID_INPUT',
            'اطلاعات ویدیوی ورودی قابل خواندن نیست یا فایل معتبری نیست.',
          );
        }
        probe = parseProbeJson(probeJson);
      } catch (probeError) {
        if (!isCurrent()) return;
        if (probeError instanceof CompressionError) throw probeError;
        const mapped = mapCompressionError(probeError, { stage: 'probe', logs });
        if (mapped.code === 'CANCELLED') return;
        if (mapped.code === 'MEMORY') throw mapped;
        throw new CompressionError(
          'INVALID_INPUT',
          'فرمت این فایل پشتیبانی نمی‌شود یا فایل ویدیویی معتبری نیست.',
        );
      } finally {
        await cleanupFiles(ffmpeg, ['probe.json']);
      }

      if (!isCurrent()) return;
      const plan = calculateEncodingPlan({ probe, settings: options });
      setEstimatedSize(estimateOutputSize({ probe, settings: options }));

      let videoKbps = plan.videoKbps;
      let successData = null;

      const attemptLimit = options.preset === PRESET_SIZE_LIMIT ? MAX_AUTO_ATTEMPTS : 1;
      for (let attemptNumber = 1; attemptNumber <= attemptLimit; attemptNumber += 1) {
        if (!isCurrent()) return;
        setPhase('compressing');
        setProgress(0);
        setCurrentAttempt({
          number: attemptNumber,
          total: attemptLimit,
          videoKbps,
          audioKbps: plan.audioKbps,
          width: plan.width,
          height: plan.height,
        });
        setStatusText(
          attemptNumber === 1
            ? 'در حال فشرده‌سازی ویدیو روی همین دستگاه…'
            : `تلاش ${toPersianNumber(attemptNumber)} از ${toPersianNumber(MAX_AUTO_ATTEMPTS)} با نرخ بیت کمتر…`,
        );

        const outputName = `output_${attemptNumber}.mp4`;
        const args = buildFfmpegArgs({ inputName, outputName, plan, videoKbps, settings: options });
        logs.length = 0;

        const exitCode = await ffmpeg.exec(args);
        if (!isCurrent()) return;
        if (exitCode !== 0) {
          throw mapCompressionError(new Error(`ffmpeg exited with code ${exitCode}`), {
            stage: 'compression',
            logs,
          });
        }

        const outputData = await ffmpeg.readFile(outputName);
        if (!isCurrent()) return;
        const outputBytes = outputData.byteLength;
        await cleanupFiles(ffmpeg, [outputName]);
        if (!isCurrent()) return;

        const withinLimit = options.preset !== PRESET_SIZE_LIMIT || outputBytes <= MAX_OUTPUT_BYTES;
        const attemptRecord = {
          number: attemptNumber,
          size: outputBytes,
          videoKbps,
          audioKbps: plan.audioKbps,
          width: plan.width,
          height: plan.height,
          withinLimit,
        };
        setAttempts((previous) => [...previous, attemptRecord]);

        if (withinLimit) {
          successData = { data: outputData, size: outputBytes, attempt: attemptRecord };
          break;
        }

        if (options.preset === PRESET_MAXIMUM_QUALITY) {
          successData = { data: outputData, size: outputBytes, attempt: attemptRecord };
          break;
        }
        if (attemptNumber >= MAX_AUTO_ATTEMPTS) {
          throw new CompressionError(
            'IMPOSSIBLE_SIZE',
            `حجم خروجی حتی پس از ${toPersianNumber(MAX_AUTO_ATTEMPTS)} تلاش به ${formatSize(outputBytes)} رسید و زیر ۲۰ مگابایت جا نشد. از بخش «تلاش دوباره با تنظیم کیفیت» کیفیت یا رزولوشن کمتری انتخاب کنید.`,
          );
        }

        const nextKbps = computeNextVideoKbps({
          previousKbps: videoKbps,
          outputBytes,
          targetBytes: plan.targetBytes,
        });
        if (nextKbps === null) {
          throw new CompressionError(
            'IMPOSSIBLE_SIZE',
            `خروجی حتی با کمترین نرخ بیت ممکن ${formatSize(outputBytes)} شد و زیر ۲۰ مگابایت جا نشد. با انتخاب کیفیت یا رزولوشن کمتر دوباره تلاش کنید.`,
          );
        }

        videoKbps = nextKbps;
        setStatusText(
          `خروجی ${formatSize(outputBytes)} شد؛ بزرگ‌تر از سقف ۲۰ مگابایت. تلاش دوباره با نرخ بیت کمتر…`,
        );
      }

      if (!successData) {
        throw new CompressionError(
          'IMPOSSIBLE_SIZE',
          'خروجی زیر ۲۰ مگابایت جا نشد. با کیفیت یا رزولوشن کمتر دوباره تلاش کنید.',
        );
      }
      if (!isCurrent()) return;

      const blob = new Blob([successData.data], { type: 'video/mp4' });
      const url = URL.createObjectURL(blob);
      resultUrlRef.current = url;
      setResult({
        url,
        fileName: outputFileName(file.name),
        size: successData.size,
        attempt: successData.attempt.number,
      });
      setCurrentAttempt(null);
      setProgress(100);
      setPhase('success');
      setStatusText('فشرده‌سازی با موفقیت پایان یافت.');
    } catch (caughtError) {
      if (!isCurrent()) return;
      const mapped = mapCompressionError(caughtError, { stage, logs });
      if (mapped.code === 'CANCELLED') return;
      setCurrentAttempt(null);
      setProgress(0);
      setError({ code: mapped.code, message: mapped.message });
      setPhase('error');
      setStatusText('');
      if (mapped.code === 'ENGINE_LOAD' || mapped.code === 'MEMORY' || mapped.code === 'COMPRESSION_FAILED') {
        terminateEngine();
      }
    } finally {
      if (ffmpeg) {
        if (handleLog) {
          try {
            ffmpeg.off('log', handleLog);
          } catch {
            // ignore
          }
        }
        if (handleProgress) {
          try {
            ffmpeg.off('progress', handleProgress);
          } catch {
            // ignore
          }
        }
        if (ffmpegRef.current === ffmpeg) {
          const leftovers = [inputName, 'probe.json'];
          for (let i = 1; i <= MAX_AUTO_ATTEMPTS; i += 1) leftovers.push(`output_${i}.mp4`);
          await cleanupFiles(ffmpeg, leftovers);
        }
      }
      if (activeJobRef.current === job) activeJobRef.current = null;
    }
  }, [revokeResultUrl, terminateEngine]);

  const handleFile = useCallback((file) => {
    if (!file) return;
    setSettings(DEFAULT_COMPRESSION_SETTINGS);
    setSourceFile(file);
    setFileInfo({ name: file.name || 'video', size: file.size || 0 });
    setPhase('idle');
    setError(null);
    setResult(null);
    setAttempts([]);
    setEstimatedSize(null);
  }, []);

  const handleInputChange = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    handleFile(file);
  };

  const handleDrop = (event) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer?.files?.[0];
    handleFile(file);
  };

  const handleRetry = () => { if (sourceFile) startCompression(sourceFile, settings); };

  const busy = ACTIVE_PHASES.has(phase);
  const attemptDetails = currentAttempt ? describeAttempt(currentAttempt) : null;
  const statusTitle = phase === 'loading_engine'
    ? 'بارگذاری موتور فشرده‌سازی'
    : phase === 'preparing'
      ? 'آماده‌سازی و بررسی ویدیو'
      : phase === 'compressing'
        ? 'در حال فشرده‌سازی'
        : '';

  return (
    <main className={styles.page} dir="rtl">
      <div className={styles.container}>
        <header className={styles.header}>
          <div className={styles.brandRow}>
            <span className={styles.brand}>کوله</span>
            <span className={styles.engineBadge}>
              {engineReady ? 'موتور آماده است' : 'پردازش محلی'}
            </span>
          </div>
          <h1 className={styles.title}>فشرده‌سازی ویدیو</h1>
          <p className={styles.subtitle}>
            ویدیو را برای ارسال یا نگهداری آماده کنید؛ با انتخاب پریست، بین سقف حجم و کیفیت حداکثری تصمیم بگیرید.
          </p>
          <div className={styles.privacyNote}>
            <span aria-hidden="true">🔒</span>
            <span>کل پردازش داخل مرورگر و روی همین دستگاه انجام می‌شود؛ ویدیوی شما به هیچ سروری ارسال نمی‌شود.</span>
          </div>
        </header>

        <section className={styles.pickerCard}>
          <div
            className={`${styles.dropzone} ${isDragging ? styles.dropzoneActive : ''}`}
            onDragOver={(event) => {
              event.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
          >
            <div className={styles.dropIcon} aria-hidden="true">🎬</div>
            <p className={styles.dropTitle}>
              {fileInfo ? 'ویدیوی دیگری انتخاب کنید' : 'یک ویدیو از دستگاه انتخاب کنید'}
            </p>
            <p className={styles.dropHint}>
              انتخاب فایل جدید، پردازش فعلی را لغو می‌کند. فایل اصلی روی دستگاه شما تغییر نمی‌کند.
            </p>
            <label htmlFor="eitaa-video-input" className={styles.pickButton}>
              {busy ? 'لغو و انتخاب ویدیوی دیگر' : fileInfo ? 'انتخاب ویدیوی دیگر' : 'انتخاب ویدیو'}
            </label>
            <input
              id="eitaa-video-input"
              className={styles.fileInput}
              type="file"
              accept="video/*,.mp4,.m4v,.mov,.mkv,.webm,.avi,.3gp,.3g2,.mpeg,.mpg,.ts,.mts,.m2ts,.flv,.wmv,.ogv"
              onChange={handleInputChange}
            />
            {fileInfo && (
              <div className={styles.fileMeta}>
                <span className={styles.fileName} title={fileInfo.name}>{fileInfo.name}</span>
                <span className={styles.fileSize}>{formatSize(fileInfo.size)}</span>
              </div>
            )}
          </div>
        </section>

        {fileInfo && !busy && phase !== 'success' && phase !== 'error' && (
          <section className={styles.retryCard}>
            <h2 className={styles.sectionTitle}>انتخاب پریست</h2>
            <div className={styles.presetGrid}>
              {[
                [PRESET_SIZE_LIMIT, 'سقف ۲۰ مگابایت', 'خروجی H.265 با تلاش تطبیقی برای ماندن زیر سقف.', DEFAULT_COMPRESSION_SETTINGS],
                [PRESET_MAXIMUM_QUALITY, 'کیفیت حداکثری', 'بدون محدودیت حجم؛ حفظ کیفیت با CRF و تنظیمات دقیق.', MAXIMUM_QUALITY_SETTINGS],
              ].map(([id, title, description]) => (
                <button type="button" key={id} className={`${styles.presetCard} ${settings.preset === id ? styles.presetActive : ''}`} onClick={() => setSettings(createCompressionSettings(id))}>
                  <strong>{title}</strong><span>{description}</span><small>{settings.preset === id ? 'فعال · قابل ویرایش' : 'انتخاب پریست'}</small>
                </button>
              ))}
            </div>
            <p className={styles.retryHint}>{settings.preset === PRESET_SIZE_LIMIT ? 'نرخ بیت ویدیو به‌صورت داخلی برای رسیدن به سقف محاسبه می‌شود.' : ''} حجم تخمینی: {estimatedSize ? formatSize(estimatedSize) : 'در حال بررسی ویدیو…'} · مقدار نهایی ممکن است متفاوت باشد.</p>
            <button type="button" className={styles.advancedToggle} aria-expanded={advancedOpen} onClick={() => setAdvancedOpen((value) => !value)}>تنظیمات پیشرفته {advancedOpen ? '−' : '+'}</button>
            {advancedOpen && <div className={styles.retryControls}>
              <label className={styles.field}><span>رزولوشن (ضلع کوتاه)</span><select value={settings.resolution} onChange={(e) => setSettings((s) => ({ ...s, resolution: Number(e.target.value) }))}>{RESOLUTION_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>
              <label className={styles.field}><span>FPS</span><select value={settings.fps} onChange={(e) => setSettings((s) => ({ ...s, fps: e.target.value === 'source' ? 'source' : Number(e.target.value) }))}>{FPS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>
              <label className={styles.field}><span>کدک</span><select value={settings.codec} onChange={(e) => setSettings((s) => ({ ...s, codec: e.target.value }))}>{CODEC_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>
              {settings.preset === PRESET_MAXIMUM_QUALITY && <label className={styles.field}><span>CRF · کمتر یعنی کیفیت بالاتر ({settings.crf})</span><input type="range" min="16" max="32" value={settings.crf} onChange={(e) => setSettings((s) => ({ ...s, crf: Number(e.target.value) }))}/></label>}
              <label className={styles.field}><span>سرعت encoder</span><select value={settings.encoderPreset} onChange={(e) => setSettings((s) => ({ ...s, encoderPreset: e.target.value }))}>{ENCODER_PRESETS.map((v) => <option key={v}>{v}</option>)}</select></label>
              <label className={styles.field}><span>Pixel format</span><select value={settings.pixelFormat} onChange={(e) => setSettings((s) => ({ ...s, pixelFormat: e.target.value }))}>{PIXEL_FORMATS.map((v) => <option key={v}>{v}</option>)}</select></label>
              <label className={styles.checkField}><input type="checkbox" checked={settings.faststart} onChange={(e) => setSettings((s) => ({ ...s, faststart: e.target.checked }))}/> Faststart</label>
              {settings.codec === 'libx265' && <label className={styles.checkField}><input type="checkbox" checked={settings.hevcTag} onChange={(e) => setSettings((s) => ({ ...s, hevcTag: e.target.checked }))}/> تگ سازگاری HEVC</label>}
            </div>}
            <button type="button" className={styles.retryButton} onClick={handleRetry}>{settings.preset === PRESET_SIZE_LIMIT ? 'فشرده‌سازی تا سقف ۲۰ مگابایت' : 'خروجی با کیفیت حداکثری'}</button>
          </section>
        )}

        {busy && (
          <section className={styles.progressCard} aria-live="polite">
            <div className={styles.progressHeader}>
              <div>
                <strong>{statusTitle}</strong>
                {currentAttempt && (
                  <span className={styles.attemptBadge}>
                    تلاش {toPersianNumber(currentAttempt.number)} از {toPersianNumber(currentAttempt.total)}
                  </span>
                )}
              </div>
              {phase === 'compressing' && (
                <span className={styles.percent}>{toPersianNumber(progress)}٪</span>
              )}
            </div>
            <div
              className={`${styles.progressTrack} ${phase === 'compressing' ? '' : styles.progressIndeterminate}`}
              role="progressbar"
              aria-label="پیشرفت فشرده‌سازی"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={phase === 'compressing' ? progress : 0}
            >
              <div
                className={styles.progressBar}
                style={phase === 'compressing' ? { width: `${progress}%` } : undefined}
              />
            </div>
            <p className={styles.statusText}>{statusText}</p>
            {attemptDetails && (
              <div className={styles.techRow}>
                <span>رزولوشن: {attemptDetails.resolution}</span>
                <span>ویدیو: {attemptDetails.videoBitrate} کیلوبیت بر ثانیه</span>
                {currentAttempt.audioKbps > 0 && (
                  <span>صدا: {attemptDetails.audioBitrate} کیلوبیت بر ثانیه</span>
                )}
              </div>
            )}
            <p className={styles.slowNote}>
              پردازش در مرورگر ممکن است از برنامه‌های معمولی کندتر باشد. تا پایان پردازش این صفحه را باز نگه دارید.
            </p>
            <button type="button" className={styles.cancelButton} onClick={cancelActiveJob}>
              لغو فشرده‌سازی
            </button>
          </section>
        )}

        {attempts.length > 0 && (
          <section className={styles.attemptsCard}>
            <h2 className={styles.sectionTitle}>نتیجهٔ تلاش‌ها</h2>
            <ul className={styles.attemptsList}>
              {attempts.map((attempt) => (
                <li
                  key={attempt.number}
                  className={`${styles.attemptItem} ${attempt.withinLimit ? styles.attemptOk : styles.attemptOver}`}
                >
                  <div className={styles.attemptMain}>
                    <strong>تلاش {toPersianNumber(attempt.number)}</strong>
                    <span>خروجی: {formatSize(attempt.size)}</span>
                  </div>
                  <div className={styles.attemptDetail}>
                    <span>
                      {attempt.withinLimit
                        ? 'زیر سقف ۲۰ مگابایت ✓'
                        : 'بزرگ‌تر از سقف ۲۰ مگابایت ✗'}
                    </span>
                    <span>
                      {toPersianNumber(attempt.width)}×{toPersianNumber(attempt.height)} — ویدیو {toPersianNumber(attempt.videoKbps)} کیلوبیت بر ثانیه
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {phase === 'success' && result && (
          <section className={styles.resultCard} aria-live="polite">
            <div className={styles.resultTitle}>
              <span aria-hidden="true">✅</span>
              <strong>ویدیوی فشرده آمادهٔ دانلود است</strong>
            </div>
            <div className={styles.resultSummary}>
              <div>
                <span className={styles.summaryLabel}>حجم خروجی</span>
                <strong>{formatSize(result.size)}</strong>
              </div>
              <div>
                <span className={styles.summaryLabel}>فرمت</span>
                <strong>MP4 / HEVC + AAC</strong>
              </div>
              <div>
                <span className={styles.summaryLabel}>نام فایل</span>
                <span className={styles.resultName}>{result.fileName}</span>
              </div>
            </div>
            <a
              className={styles.downloadButton}
              href={result.url}
              download={result.fileName}
            >
              دانلود ویدیوی فشرده
            </a>
            <p className={styles.localNote}>
              این فایل فقط روی همین دستگاه ساخته شده و هنوز به هیچ سروری ارسال نشده است.
            </p>
          </section>
        )}

        {phase === 'error' && error && (
          <section className={styles.errorCard} role="alert">
            <div className={styles.errorTitle}>
              <span aria-hidden="true">⚠️</span>
              <strong>
                {error.code === 'INVALID_INPUT'
                  ? 'فایل انتخاب‌شده قابل پردازش نیست'
                  : error.code === 'IMPOSSIBLE_SIZE'
                    ? 'خروجی زیر ۲۰ مگابایت جا نشد'
                    : error.code === 'ENGINE_LOAD'
                      ? 'خطا در بارگذاری موتور فشرده‌سازی'
                      : 'فشرده‌سازی انجام نشد'}
              </strong>
            </div>
            <p className={styles.errorMessage}>{error.message}</p>
            {error.code === 'ENGINE_LOAD' && (
              <p className={styles.errorHint}>
                فایل‌های موتور باید از همان مسیر برنامه بارگذاری شوند. اتصال شبکه را بررسی کنید و دوباره تلاش کنید.
              </p>
            )}
          </section>
        )}

        {phase === 'cancelled' && (
          <section className={styles.cancelledCard} role="status">
            <span aria-hidden="true">⏹️</span>
            <span>{statusText || 'فشرده‌سازی لغو شد.'}</span>
          </section>
        )}

        <footer className={styles.footer}>
          <p>خروجی MP4 · کدک و اندازه بر اساس پریست انتخابی · صدای AAC در صورت وجود</p>
        </footer>
      </div>
    </main>
  );
}
