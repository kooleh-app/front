export const MAX_OUTPUT_BYTES = 20_000_000;
export const DEFAULT_TARGET_BYTES = 19_900_000;
export const DEFAULT_MAX_SHORT_SIDE = 1080;
export const MAX_AUTO_ATTEMPTS = 4;
export const MIN_VIDEO_BITRATE_KBPS = 32;
export const PRESET_SIZE_LIMIT = 'size_limit';
export const PRESET_MAXIMUM_QUALITY = 'maximum_quality';
export const CODEC_OPTIONS = [{ value: 'libx265', label: 'H.265 / HEVC' }, { value: 'libx264', label: 'H.264 / AVC' }];
export const FPS_OPTIONS = [{ value: 'source', label: 'اصلی' }, { value: 24, label: '۲۴' }, { value: 30, label: '۳۰' }, { value: 60, label: '۶۰' }];
export const ENCODER_PRESETS = ['ultrafast', 'superfast', 'veryfast', 'faster', 'fast', 'medium'];
export const PIXEL_FORMATS = ['yuv420p', 'yuv420p10le'];
export const DEFAULT_COMPRESSION_SETTINGS = Object.freeze({ preset: PRESET_SIZE_LIMIT, codec: 'libx265', resolution: 1080, preserveAspectRatio: true, fps: 'source', crf: 26, encoderPreset: 'fast', pixelFormat: 'yuv420p', faststart: true, hevcTag: true });
export const MAXIMUM_QUALITY_SETTINGS = Object.freeze({ ...DEFAULT_COMPRESSION_SETTINGS, preset: PRESET_MAXIMUM_QUALITY, crf: 20, encoderPreset: 'medium' });

export function createCompressionSettings(preset = PRESET_SIZE_LIMIT, overrides = {}) {
  const base = preset === PRESET_MAXIMUM_QUALITY ? MAXIMUM_QUALITY_SETTINGS : DEFAULT_COMPRESSION_SETTINGS;
  return { ...base, ...overrides, preset };
}

export function effectiveFps(probe, settings) {
  const input = Number(probe.fps) || 30;
  if (settings.preset === PRESET_MAXIMUM_QUALITY && settings.fps === 'source') return Math.min(input, 60);
  return settings.fps === 'source' ? input : Number(settings.fps);
}

export function estimateOutputSize({ probe, settings }) {
  const dimensions = computeOutputDimensions({ width: probe.displayWidth, height: probe.displayHeight, maxShortSide: settings.resolution });
  const pixels = dimensions.width * dimensions.height;
  const fps = effectiveFps(probe, settings);
  const codecFactor = settings.codec === 'libx265' ? 1 : 1.7;
  const videoKbps = settings.preset === PRESET_SIZE_LIMIT
    ? Math.max(32, ((DEFAULT_TARGET_BYTES * 8 * 0.97) / probe.duration / 1000) - (probe.hasAudio ? 96 : 0))
    : (pixels * fps / 1_000_000) * (2.4 * 2 ** ((26 - Number(settings.crf)) / 6)) / codecFactor;
  const audioKbps = probe.hasAudio ? (settings.preset === PRESET_SIZE_LIMIT ? 96 : 128) : 0;
  return Math.round((videoKbps + audioKbps) * 1000 * probe.duration / 8 * 1.03);
}

export const VIDEO_EXTENSIONS = new Set([
  'mp4', 'm4v', 'mov', 'mkv', 'webm', 'avi', '3gp', '3g2', 'mpg', 'mpeg',
  'mpe', 'mts', 'm2ts', 'ts', 'flv', 'wmv', 'ogv', 'vob', 'divx', 'asf',
]);

export const RESOLUTION_OPTIONS = [
  { value: 1080, label: '۱۰۸۰p (پیش‌فرض)' },
  { value: 720, label: '۷۲۰p' },
  { value: 480, label: '۴۸۰p' },
  { value: 360, label: '۳۶۰p' },
];

export const QUALITY_OPTIONS = [
  { value: DEFAULT_TARGET_BYTES, label: 'کیفیت بالا (هدف ۱۹٫۹ مگابایت)', targetBytes: DEFAULT_TARGET_BYTES },
  { value: 15_000_000, label: 'کیفیت متوسط (هدف ۱۵ مگابایت)', targetBytes: 15_000_000 },
  { value: 10_000_000, label: 'حجم کمتر (هدف ۱۰ مگابایت)', targetBytes: 10_000_000 },
  { value: 5_000_000, label: 'کمترین حجم (هدف ۵ مگابایت)', targetBytes: 5_000_000 },
];

export class CompressionError extends Error {
  constructor(code, message, details = undefined) {
    super(message);
    this.name = 'CompressionError';
    this.code = code;
    this.details = details;
  }
}

const numberFormatter = new Intl.NumberFormat('fa-IR');

export function toPersianNumber(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return '۰';
  return numberFormatter.format(numeric);
}

export function formatMegabytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '۰';
  return (bytes / 1_000_000).toLocaleString('fa-IR', {
    minimumFractionDigits: bytes < 1_000_000 ? 2 : 1,
    maximumFractionDigits: 2,
  });
}

export function formatSize(bytes) {
  return `${formatMegabytes(bytes)} مگابایت`;
}

export function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '۰ ثانیه';
  const total = Math.round(seconds);
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  if (minutes <= 0) return `${toPersianNumber(rest)} ثانیه`;
  if (rest === 0) return `${toPersianNumber(minutes)} دقیقه`;
  return `${toPersianNumber(minutes)} دقیقه و ${toPersianNumber(rest)} ثانیه`;
}

export function validateInputFile(file) {
  if (!file) {
    return { ok: false, code: 'INVALID_INPUT', message: 'فایل ویدیویی انتخاب نشده است.' };
  }
  if (!file.size) {
    return { ok: false, code: 'INVALID_INPUT', message: 'فایل انتخاب‌شده خالی است و ویدیوی معتبری نیست.' };
  }
  const name = String(file.name || '').toLowerCase();
  const extension = name.includes('.') ? name.split('.').pop() : '';
  const mime = String(file.type || '').toLowerCase();
  const looksLikeVideoMime = mime.startsWith('video/');
  const looksLikeVideoExtension = VIDEO_EXTENSIONS.has(extension);
  if (!looksLikeVideoMime && !looksLikeVideoExtension) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      message: 'فرمت فایل انتخاب‌شده پشتیبانی نمی‌شود. لطفاً یک فایل ویدیویی معتبر انتخاب کنید.',
    };
  }
  return { ok: true };
}

export function parseProbeJson(probe) {
  const streams = Array.isArray(probe?.streams) ? probe.streams : [];
  const video = streams.find(
    (stream) => stream?.codec_type === 'video' && stream?.disposition?.attached_pic !== 1,
  );
  const audio = streams.find((stream) => stream?.codec_type === 'audio');
  if (!video) {
    throw new CompressionError(
      'INVALID_INPUT',
      'این فایل ویدیوی قابل پردازشی ندارد یا فرمت آن پشتیبانی نمی‌شود.',
    );
  }

  const width = Number(video.width);
  const height = Number(video.height);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new CompressionError('INVALID_INPUT', 'ابعاد ویدیوی انتخاب‌شده قابل تشخیص نیست.');
  }

  const rawDuration = Number.parseFloat(
    probe?.format?.duration ?? video.duration ?? audio?.duration,
  );
  if (!Number.isFinite(rawDuration) || rawDuration <= 0) {
    throw new CompressionError('INVALID_INPUT', 'مدت‌زمان ویدیوی انتخاب‌شده قابل تشخیص نیست.');
  }

  let rotation = Number.parseFloat(video.tags?.rotate ?? 0);
  if (!Number.isFinite(rotation)) {
    const sideData = Array.isArray(video.side_data_list) ? video.side_data_list : [];
    const rotationEntry = sideData.find((entry) => entry && entry.rotation !== undefined);
    rotation = Number.parseFloat(rotationEntry?.rotation ?? 0);
  }
  if (!Number.isFinite(rotation)) rotation = 0;
  rotation = ((Math.round(rotation) % 360) + 360) % 360;

  const displayWidth = rotation === 90 || rotation === 270 ? height : width;
  const displayHeight = rotation === 90 || rotation === 270 ? width : height;

  return {
    duration: rawDuration,
    width,
    height,
    displayWidth,
    displayHeight,
    rotation,
    hasAudio: Boolean(audio),
    videoCodec: video.codec_name || '',
    fps: (() => { const [n, d] = String(video.avg_frame_rate || video.r_frame_rate || '30/1').split('/').map(Number); return d ? n / d : 30; })(),
    audioCodec: audio?.codec_name || '',
    formatName: probe?.format?.format_name || '',
  };
}

export function computeOutputDimensions({ width, height, rotation = 0, maxShortSide = DEFAULT_MAX_SHORT_SIDE }) {
  const normalizedRotation = ((Math.round(rotation) % 360) + 360) % 360;
  let displayWidth = width;
  let displayHeight = height;
  if (normalizedRotation === 90 || normalizedRotation === 270) {
    displayWidth = height;
    displayHeight = width;
  }

  const cap = Math.max(2, Math.floor(Number(maxShortSide) / 2) * 2);
  let outWidth;
  let outHeight;

  if (displayWidth >= displayHeight) {
    outHeight = Math.min(cap, displayHeight);
    outWidth = (displayWidth * outHeight) / displayHeight;
  } else {
    outWidth = Math.min(cap, displayWidth);
    outHeight = (displayHeight * outWidth) / displayWidth;
  }

  outWidth = Math.max(2, Math.floor(outWidth / 2) * 2);
  outHeight = Math.max(2, Math.floor(outHeight / 2) * 2);
  return { width: outWidth, height: outHeight };
}

function chooseAudioBitrate(usableKbps, hasAudio) {
  if (!hasAudio) return 0;
  let preferred = 32;
  if (usableKbps >= 1200) preferred = 128;
  else if (usableKbps >= 600) preferred = 96;
  else if (usableKbps >= 300) preferred = 64;
  else if (usableKbps >= 150) preferred = 48;
  const cap = Math.max(8, Math.floor((usableKbps * 0.35) / 8) * 8);
  return Math.min(preferred, cap);
}

export function calculateEncodingPlan({
  probe,
  settings = DEFAULT_COMPRESSION_SETTINGS,
}) {
  const duration = probe.duration;
  const maxShortSide = settings.resolution;
  if (settings.preset === PRESET_MAXIMUM_QUALITY) {
    const dimensions = computeOutputDimensions({ width: probe.displayWidth, height: probe.displayHeight, maxShortSide });
    return { mode: settings.preset, duration, hasAudio: probe.hasAudio, width: dimensions.width, height: dimensions.height, fps: effectiveFps(probe, settings), crf: Number(settings.crf), encoderPreset: settings.encoderPreset };
  }
  const targetBytes = DEFAULT_TARGET_BYTES;
  const effectiveTarget = Math.min(
    Math.max(Number(targetBytes) || DEFAULT_TARGET_BYTES, 1_000_000),
    MAX_OUTPUT_BYTES,
  );
  const usableKbps = (effectiveTarget * 8 * 0.97) / duration / 1000;
  const audioKbps = chooseAudioBitrate(usableKbps, probe.hasAudio);
  const videoBudget = usableKbps - audioKbps;

  if (!Number.isFinite(videoBudget) || videoBudget < MIN_VIDEO_BITRATE_KBPS) {
    throw new CompressionError(
      'IMPOSSIBLE_SIZE',
      'این ویدیو برای قرار گرفتن در سقف ۲۰ مگابایت بیش از حد طولانی یا سنگین است. با کاهش کیفیت یا ویدیوی کوتاه‌تر دوباره تلاش کنید.',
    );
  }

  const videoKbps = Math.max(MIN_VIDEO_BITRATE_KBPS, Math.floor(videoBudget));
  const dimensions = computeOutputDimensions({
    width: probe.displayWidth,
    height: probe.displayHeight,
    rotation: 0,
    maxShortSide,
  });

  return {
    mode: settings.preset,
    targetBytes: effectiveTarget,
    duration,
    hasAudio: probe.hasAudio,
    audioKbps,
    videoKbps,
    width: dimensions.width,
    height: dimensions.height,
    maxShortSide,
    fps: settings.fps === 'source' ? null : Number(settings.fps),
    crf: null,
    encoderPreset: settings.encoderPreset,
  };
}

export function computeNextVideoKbps({ previousKbps, outputBytes, targetBytes }) {
  if (!Number.isFinite(previousKbps) || previousKbps <= 0) return null;
  const ratio = targetBytes / Math.max(outputBytes, 1);
  let next = Math.floor(previousKbps * Math.min(ratio, 1.2) * 0.94);
  if (next >= previousKbps) next = Math.floor(previousKbps * 0.8);
  if (next < MIN_VIDEO_BITRATE_KBPS) {
    if (previousKbps <= MIN_VIDEO_BITRATE_KBPS) return null;
    next = MIN_VIDEO_BITRATE_KBPS;
  }
  return Math.max(MIN_VIDEO_BITRATE_KBPS, next);
}

export function buildFfmpegArgs({
  inputName,
  outputName,
  plan,
  videoKbps = plan.videoKbps,
  settings = DEFAULT_COMPRESSION_SETTINGS,
}) {
  const args = [
    '-i', inputName,
    '-map', '0:v:0',
  ];
  if (plan.hasAudio) args.push('-map', '0:a:0?');
  args.push(
    '-c:v', settings.codec,
    '-preset', settings.encoderPreset,
    '-pix_fmt', settings.pixelFormat,
    ...(plan.mode === PRESET_MAXIMUM_QUALITY ? ['-crf', String(plan.crf)] : ['-b:v', `${videoKbps}k`]),
    '-vf', `scale=${plan.width}:${plan.height}`,
    ...(settings.codec === 'libx265' && settings.hevcTag ? ['-tag:v', 'hvc1'] : []),
  );
  if (settings.codec === 'libx265') args.push('-x265-params', 'log-level=error');
  if (plan.fps) args.push('-r', String(plan.fps));
  if (plan.hasAudio) {
    args.push('-c:a', 'aac', '-b:a', `${plan.audioKbps}k`);
  } else {
    args.push('-an');
  }
  if (settings.faststart) args.push('-movflags', '+faststart');
  args.push('-f', 'mp4', outputName);
  return args;
}

export function outputFileName(originalName) {
  const raw = String(originalName || 'video');
  const base = raw.replace(/\.[^.]+$/, '') || 'video';
  return `${base}-compressed.mp4`;
}

export function inputFileName(originalName) {
  const raw = String(originalName || 'video');
  const match = /\.([a-zA-Z0-9]{1,8})$/.exec(raw);
  const extension = match ? match[1].toLowerCase() : 'bin';
  return `input.${extension}`;
}

export function mapCompressionError(error, { stage = 'compression', logs = [] } = {}) {
  if (error instanceof CompressionError) return error;
  const rawMessage = `${error?.message || ''} ${error?.name || ''}`;
  const combined = `${rawMessage} ${Array.isArray(logs) ? logs.join(' ') : ''}`;

  if (stage === 'engine') {
    return new CompressionError(
      'ENGINE_LOAD',
      'بارگذاری موتور فشرده‌سازی ناموفق بود. ممکن است فایل‌های موتور در دسترس نباشند یا مرورگر از WebAssembly پشتیبانی نکند. صفحه را دوباره باز کنید یا مرورگر دیگری را امتحان کنید.',
      rawMessage.trim(),
    );
  }

  if (/terminate|aborted|AbortError|cancelled|canceled/i.test(rawMessage)) {
    return new CompressionError('CANCELLED', 'فشرده‌سازی لغو شد.');
  }

  if (
    /out of memory|cannot enlarge memory|memory access out of bounds|allocation failed|cannot allocate|runtimeerror|rangeerror|array buffer allocation|oom/i.test(combined)
  ) {
    return new CompressionError(
      'MEMORY',
      'حافظهٔ مرورگر برای پردازش این ویدیو کافی نیست. ویدیوی کوتاه‌تر یا کم‌حجم‌تری انتخاب کنید، سایر زبانه‌ها را ببندید و دوباره تلاش کنید.',
      rawMessage.trim(),
    );
  }

  if (
    /invalid data found|moov atom not found|no such file or directory|could not find codec parameters|decoder .* not found|unknown decoder|unsupported codec|not a valid|end of file/i.test(combined)
  ) {
    return new CompressionError(
      'INVALID_INPUT',
      'فرمت یا کدک این ویدیو پشتیبانی نمی‌شود یا فایل ویدیویی معتبری نیست.',
      rawMessage.trim(),
    );
  }

  return new CompressionError(
    'COMPRESSION_FAILED',
    'پردازش ویدیو با خطا متوقف شد. ممکن است فرمت یا کدک ویدیوی ورودی پشتیبانی نشود. دوباره تلاش کنید یا ویدیوی دیگری انتخاب کنید.',
    rawMessage.trim(),
  );
}
