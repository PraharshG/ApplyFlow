export function safeText(value) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeWhitespace(value) {
  return safeText(value)
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'");
}

export function unique(values) {
  const seen = new Set();
  const result = [];
  for (const value of values || []) {
    const text = safeText(value);
    const key = text.toLowerCase();
    if (!text || seen.has(key)) continue;
    seen.add(key);
    result.push(text);
  }
  return result;
}

export function toArray(value) {
  if (Array.isArray(value)) return value;
  if (value == null || value === '') return [];
  return String(value)
    .split(/[,;|\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function compactObject(object) {
  return Object.fromEntries(
    Object.entries(object).filter(([, value]) => {
      if (Array.isArray(value)) return value.length > 0;
      return value !== undefined && value !== null && value !== '';
    })
  );
}

export function getDomain(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function canonicalUrl(url) {
  try {
    const parsed = new URL(url);
    parsed.hash = '';
    const removableParams = [
      'utm_source',
      'utm_medium',
      'utm_campaign',
      'utm_term',
      'utm_content',
      'trk',
      'refId'
    ];
    for (const param of removableParams) parsed.searchParams.delete(param);
    return parsed.toString();
  } catch {
    return safeText(url);
  }
}

export function slugText(value) {
  return safeText(value)
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function nowIso() {
  return new Date().toISOString();
}

export function toIsoDate(value, fallback = new Date()) {
  if (!value && value !== 0) return toIsoDate(fallback, null);
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  const text = safeText(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const maybeTimestamp = /^\d+$/.test(text) ? Number(text) : NaN;
  const parsed = Number.isFinite(maybeTimestamp) && text.length >= 12
    ? new Date(maybeTimestamp)
    : new Date(text);
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
  return fallback ? toIsoDate(fallback, null) : '';
}

export function daysSince(dateValue, now = new Date()) {
  const date = new Date(`${toIsoDate(dateValue)}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return 0;
  return Math.floor((now.getTime() - date.getTime()) / 86400000);
}

export function monthKey(dateValue) {
  return toIsoDate(dateValue).slice(0, 7);
}

export function parseSalaryNumber(value) {
  if (value == null || value === '') return null;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const raw = safeText(value).toLowerCase();
  if (!raw) return null;
  const match = raw.match(/-?\d+(?:,\d{3})*(?:\.\d+)?|-?\d+(?:\.\d+)?/);
  if (!match) return null;
  let number = Number(match[0].replace(/,/g, ''));
  if (!Number.isFinite(number)) return null;
  if (/\bk\b/.test(raw) || /000\b/.test(raw) === false && number < 1000 && /\$|usd|salary|base/.test(raw)) {
    number *= 1000;
  }
  return Math.round(number);
}

export function parseSalaryRange(text) {
  const raw = safeText(text);
  if (!raw) return { salaryMin: null, salaryMax: null, salaryCurrency: '' };
  const currency = raw.match(/\b(USD|CAD|EUR|GBP|AUD|INR)\b/i)?.[1]?.toUpperCase()
    || (raw.includes('$') ? 'USD' : '');
  const matches = raw.match(/(?:\$|USD|CAD|EUR|GBP|AUD|INR)\s*\d+(?:,\d{3})*(?:\.\d+)?\s*k?|\d+(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?\s*k\b/gi) || [];
  const numbers = matches.map(parseSalaryNumber).filter((number) => number != null);
  if (!numbers.length) return { salaryMin: null, salaryMax: null, salaryCurrency: currency };
  return {
    salaryMin: Math.min(...numbers),
    salaryMax: Math.max(...numbers),
    salaryCurrency: currency
  };
}

export function midpoint(min, max) {
  const low = parseSalaryNumber(min);
  const high = parseSalaryNumber(max);
  if (low != null && high != null) return Math.round((low + high) / 2);
  return low ?? high ?? null;
}

export function createId(prefix = 'app') {
  if (globalThis.crypto?.randomUUID) {
    return `${prefix}_${globalThis.crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}
