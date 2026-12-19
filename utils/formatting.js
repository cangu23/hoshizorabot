const DEFAULT_TZ_OFFSET_HOURS = Number.isFinite(Number(process.env.BOT_TZ_OFFSET))
  ? Number(process.env.BOT_TZ_OFFSET)
  : -5;

function isValidHttpUrl(value) {
  if (!value || typeof value !== 'string') return false;
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Converts a local wall-clock date in the guild's timezone (default UTC-5) to a UTC epoch ms,
 * avoiding Render/UTC server drift when admins type "20:00".
 */
function wallClockToUtcMs(year, month1To12, day, hour, min, sec = 0, tzOffsetHours = DEFAULT_TZ_OFFSET_HOURS) {
  if (
    month1To12 < 1 || month1To12 > 12 ||
    day < 1 || day > 31 ||
    hour < 0 || hour > 23 ||
    min < 0 || min > 59 ||
    sec < 0 || sec > 59
  ) {
    return NaN;
  }
  const utcCheck = new Date(Date.UTC(year, month1To12 - 1, day, hour, min, sec));
  if (
    utcCheck.getUTCFullYear() !== year ||
    utcCheck.getUTCMonth() !== month1To12 - 1 ||
    utcCheck.getUTCDate() !== day
  ) {
    return NaN;
  }
  return utcCheck.getTime() - tzOffsetHours * 3600 * 1000;
}

/**
 * Parses DD/MM/YYYY [HH:MM[:SS]] or YYYY-MM-DD [HH:MM[:SS]] into Discord timestamp markdown.
 */
function parseToDiscordTimestamp(input, tzOffsetHours = DEFAULT_TZ_OFFSET_HOURS) {
  if (!input) return input;
  const str = String(input).trim();

  if (/<t:\d+:[a-zA-Z]>/.test(str)) {
    return str;
  }

  let year;
  let month;
  let day;
  let hour = 0;
  let min = 0;
  let sec = 0;

  const dmyMatch = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  const ymdMatch = str.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);

  if (dmyMatch) {
    day = parseInt(dmyMatch[1], 10);
    month = parseInt(dmyMatch[2], 10);
    year = parseInt(dmyMatch[3], 10);
    hour = dmyMatch[4] ? parseInt(dmyMatch[4], 10) : 0;
    min = dmyMatch[5] ? parseInt(dmyMatch[5], 10) : 0;
    sec = dmyMatch[6] ? parseInt(dmyMatch[6], 10) : 0;
  } else if (ymdMatch) {
    year = parseInt(ymdMatch[1], 10);
    month = parseInt(ymdMatch[2], 10);
    day = parseInt(ymdMatch[3], 10);
    hour = ymdMatch[4] ? parseInt(ymdMatch[4], 10) : 0;
    min = ymdMatch[5] ? parseInt(ymdMatch[5], 10) : 0;
    sec = ymdMatch[6] ? parseInt(ymdMatch[6], 10) : 0;
  } else {
    return str;
  }

  const utcMs = wallClockToUtcMs(year, month, day, hour, min, sec, tzOffsetHours);
  if (Number.isNaN(utcMs)) return str;

  const unix = Math.floor(utcMs / 1000);
  return `<t:${unix}:F> • <t:${unix}:R>`;
}

/**
 * Parses relative delays ("15m", "2h", "1h30m", "1d") or dates ("DD/MM/YYYY HH:MM", "HH:MM", "<t:unix>")
 * into a future epoch timestamp in milliseconds. Returns { ok, runAtMs, error }.
 */
function parseScheduleTime(input, nowMs = Date.now(), tzOffsetHours = DEFAULT_TZ_OFFSET_HOURS) {
  if (!input || !String(input).trim()) {
    return { ok: false, error: 'Indica cuándo enviarlo (ej: `15m`, `2h`, `20:30`, `05/12/2026 20:00`).' };
  }
  const str = String(input).trim();

  // <t:1796260000:F> or <t:1796260000>
  const discordTs = str.match(/^<t:(\d+)(?::[a-zA-Z])?>$/);
  if (discordTs) {
    const runAtMs = parseInt(discordTs[1], 10) * 1000;
    if (runAtMs <= nowMs) return { ok: false, error: 'Esa fecha ya pasó.' };
    return { ok: true, runAtMs };
  }

  // Relative duration: 30s, 15m, 2h, 1h30m, 2d
  const relMatch = str.match(/^(?:(\d+)d)?\s*(?:(\d+)h)?\s*(?:(\d+)m)?\s*(?:(\d+)s)?$/i);
  if (relMatch && (relMatch[1] || relMatch[2] || relMatch[3] || relMatch[4])) {
    const days = parseInt(relMatch[1] || '0', 10);
    const hours = parseInt(relMatch[2] || '0', 10);
    const mins = parseInt(relMatch[3] || '0', 10);
    const secs = parseInt(relMatch[4] || '0', 10);
    const deltaMs = ((days * 24 + hours) * 3600 + mins * 60 + secs) * 1000;
    if (deltaMs < 10_000) {
      return { ok: false, error: 'El tiempo mínimo para programar es de 10 segundos (`10s`, `15m`, `2h`).' };
    }
    if (deltaMs > 30 * 24 * 3600 * 1000) {
      return { ok: false, error: 'No se puede programar con más de 30 días de anticipación.' };
    }
    return { ok: true, runAtMs: nowMs + deltaMs };
  }

  // Time today/tomorrow: HH:MM
  const hmMatch = str.match(/^(\d{1,2}):(\d{2})$/);
  if (hmMatch) {
    const hour = parseInt(hmMatch[1], 10);
    const min = parseInt(hmMatch[2], 10);
    if (hour > 23 || min > 59) return { ok: false, error: 'Hora inválida (usa formato 24h, ej: `20:30`).' };
    const shifted = new Date(nowMs + tzOffsetHours * 3600 * 1000);
    let runAtMs = wallClockToUtcMs(
      shifted.getUTCFullYear(),
      shifted.getUTCMonth() + 1,
      shifted.getUTCDate(),
      hour,
      min,
      0,
      tzOffsetHours
    );
    if (runAtMs <= nowMs) {
      runAtMs += 24 * 3600 * 1000;
    }
    return { ok: true, runAtMs };
  }

  // DD/MM/YYYY HH:MM or YYYY-MM-DD HH:MM
  const dmyMatch = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})\s+(\d{1,2}):(\d{2})$/);
  const ymdMatch = str.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})\s+(\d{1,2}):(\d{2})$/);
  let runAtMs = NaN;
  if (dmyMatch) {
    runAtMs = wallClockToUtcMs(
      parseInt(dmyMatch[3], 10),
      parseInt(dmyMatch[2], 10),
      parseInt(dmyMatch[1], 10),
      parseInt(dmyMatch[4], 10),
      parseInt(dmyMatch[5], 10),
      0,
      tzOffsetHours
    );
  } else if (ymdMatch) {
    runAtMs = wallClockToUtcMs(
      parseInt(ymdMatch[1], 10),
      parseInt(ymdMatch[2], 10),
      parseInt(ymdMatch[3], 10),
      parseInt(ymdMatch[4], 10),
      parseInt(ymdMatch[5], 10),
      0,
      tzOffsetHours
    );
  }

  if (Number.isNaN(runAtMs)) {
    return { ok: false, error: 'Formato no reconocido. Usa `15m`, `2h`, `20:30` o `DD/MM/YYYY HH:MM`.' };
  }
  if (runAtMs <= nowMs) {
    return { ok: false, error: 'La fecha y hora indicada ya pasó.' };
  }
  return { ok: true, runAtMs };
}

function autoFormatMarkdown(text) {
  if (!text) return text;
  let formatted = String(text);

  const keywords = [
    'Atención', 'Importante', 'Fecha', 'Hora', 'Lugar', 'Canal',
    'Premios', 'Recompensas', 'Reglas', 'Requisitos', 'Staff',
    'Nota', 'Aviso', 'Sorteo', 'Evento', 'Apertura', 'Horario'
  ];
  keywords.forEach(word => {
    const regex = new RegExp(`(?<!\\*\\*)\\b(${word})\\b(?!\\*\\*)`, 'gi');
    formatted = formatted.replace(regex, '**$1**');
  });

  return formatted;
}

function truncateText(str, maxLen) {
  const s = String(str ?? '');
  if (!Number.isFinite(maxLen) || maxLen <= 0) return '';
  if (s.length <= maxLen) return s;
  if (maxLen === 1) return '…';
  return s.slice(0, maxLen - 1) + '…';
}

function isDiscordCdnUrl(value) {
  if (!isValidHttpUrl(value)) return false;
  try {
    const host = new URL(value.trim()).hostname.toLowerCase();
    return host === 'cdn.discordapp.com' || host === 'media.discordapp.net';
  } catch {
    return false;
  }
}

function extractAttachmentFilename(url, fallback = 'anuncio.png') {
  if (!url || typeof url !== 'string') return fallback;
  try {
    const pathname = new URL(url.trim()).pathname;
    const rawBase = decodeURIComponent(pathname.split('/').pop() || '');
    if (!/\.(png|jpe?g|gif|webp|avif)$/i.test(rawBase)) return fallback;
    const sanitized = rawBase.replace(/[^a-zA-Z0-9._-]/g, '_');
    return sanitized || fallback;
  } catch {
    return fallback;
  }
}

function parseReactionsInput(raw, max = 5) {
  if (!raw || !String(raw).trim()) return [];
  const str = String(raw).trim();
  if (/^(ninguna|ninguno|none|-)$/i.test(str)) return [];
  const tokens = str
    .split(/[\s,]+/)
    .map(t => t.trim())
    .filter(Boolean)
    .filter(t => /^<a?:\w+:\d{15,25}>$/.test(t) || /[^\x00-\x7F]/.test(t));
  return [...new Set(tokens)].slice(0, max);
}

/**
 * Parses up to `max` link buttons from "Label | https://... ; Label2 | https://..."
 * or newline-separated lines. A single bare URL preserves legacy embed-title URL behavior.
 */
function parseButtonsInput(raw, max = 3) {
  if (!raw || !String(raw).trim()) {
    return { url: null, buttonText: null, buttonUrl: null, buttons: [] };
  }
  const entries = String(raw)
    .split(/[;\r\n]+/)
    .map(e => e.trim())
    .filter(Boolean);

  if (entries.length === 0) {
    return { url: null, buttonText: null, buttonUrl: null, buttons: [] };
  }

  if (entries.length === 1 && !entries[0].includes('|')) {
    if (isValidHttpUrl(entries[0])) {
      return { url: entries[0], buttonText: null, buttonUrl: null, buttons: [] };
    }
    return { url: null, buttonText: null, buttonUrl: null, buttons: [] };
  }

  const buttons = [];
  for (const entry of entries) {
    if (buttons.length >= max) break;
    const pipeIdx = entry.indexOf('|');
    if (pipeIdx !== -1) {
      const label = entry.slice(0, pipeIdx).trim().slice(0, 80);
      const link = entry.slice(pipeIdx + 1).trim();
      if (isValidHttpUrl(link)) {
        buttons.push({ label: label || '🔗 Ver enlace', url: link });
      }
    } else if (isValidHttpUrl(entry)) {
      buttons.push({ label: '🔗 Ver enlace', url: entry });
    }
  }

  return {
    url: buttons[0]?.url || null,
    buttonText: buttons[0]?.label || null,
    buttonUrl: buttons[0]?.url || null,
    buttons
  };
}

/**
 * Parses either "https://..." or "Button Label | https://..." (supports multiple via parseButtonsInput).
 */
function parseUrlOrButton(raw) {
  return parseButtonsInput(raw);
}

module.exports = {
  DEFAULT_TZ_OFFSET_HOURS,
  isValidHttpUrl,
  isDiscordCdnUrl,
  extractAttachmentFilename,
  truncateText,
  wallClockToUtcMs,
  parseToDiscordTimestamp,
  parseScheduleTime,
  autoFormatMarkdown,
  parseReactionsInput,
  parseButtonsInput,
  parseUrlOrButton
};
