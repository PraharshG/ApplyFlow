import { normalizeApplication } from './normalizer.js';
import { getDomain, normalizeWhitespace, parseSalaryRange, safeText, toIsoDate, toTimeValue, unique } from './utils.js';

const APPLICATION_SIGNALS = [
  /thank you for applying/i,
  /application (?:has been )?(?:received|submitted|confirmed)/i,
  /we (?:have )?received your application/i,
  /your application (?:to|for|with)/i,
  /you applied (?:to|for)/i,
  /thanks for your interest/i,
  /job application/i
];

export function parseGmailMessageToApplication(message) {
  const headers = headersToObject(message?.payload?.headers || []);
  const subject = headers.subject || '';
  const from = headers.from || '';
  const date = headers.date || message?.internalDate || '';
  const body = extractPlainTextFromGmailMessage(message);

  return parseConfirmationText({
    messageId: message?.id || headers['message-id'] || '',
    subject,
    from,
    date,
    body
  });
}

export function parseConfirmationText({ messageId = '', subject = '', from = '', date = '', body = '' } = {}) {
  const haystack = normalizeWhitespace(`${subject} ${body}`);
  if (!looksLikeApplicationConfirmation(haystack)) return null;

  const role = firstMatch([
    subject,
    body
  ], [
    /applying\s+(?:for|to)\s+(?:the\s+)?(.+?)\s+(?:role|position|job)\b/i,
    /(?:application|applied)\s+(?:for|to)\s+(?:the\s+)?(.+?)\s+(?:role|position|job)\b/i,
    /(?:for|to)\s+(?:the\s+)?(.+?)\s+(?:position|role)\b/i,
    /(?:position|role|job title)\s*[:\-]\s*(.+?)(?:\n|\.|$)/i,
    /your application for\s+(.+?)(?:\s+at\s+|\s+with\s+|\.|$)/i
  ]);

  const company = firstMatch([
    body,
    subject,
    from
  ], [
    /(?:company|employer)\s*[:\-]\s*(.+?)(?:\n|\.|$)/i,
    /\b(?:at|with|to)\s+([A-Z][A-Za-z0-9&.,' -]{2,80})(?:\s+(?:for|has|was|\.|,)|$)/,
    /^"?([^"<]+?)"?\s*</
  ]);

  const jobId = firstMatch([body, subject], [
    /\b(?:job|requisition|req|posting)\s*(?:id|number|#)\s*[:#\-]?\s*([A-Za-z0-9._\-]+)/i,
    /\b(?:JR|REQ|R)-?\d{3,}\b/i
  ]);

  const companyLocation = firstMatch([body], [
    /(?:location|office)\s*[:\-]\s*(.+?)(?:\n|\.|$)/i
  ]);

  const sourceUrl = firstMatch([body], [
    /(https?:\/\/[^\s<>"')]+)/i
  ], { wholeMatch: true });

  const salary = parseSalaryRange(body);
  const keywords = unique([
    ...role.split(/\s+/).filter((word) => word.length > 2),
    getDomain(sourceUrl)
  ]);

  return normalizeApplication({
    jobId,
    appliedAt: toIsoDate(date),
    appliedTime: toTimeValue(date),
    role,
    company: cleanCompany(company),
    companyLocation,
    salaryMin: salary.salaryMin,
    salaryMax: salary.salaryMax,
    salaryCurrency: salary.salaryCurrency || 'USD',
    sourceUrl,
    sourceDomain: getDomain(sourceUrl) || inferDomainFromEmail(from),
    status: 'applied',
    contact: from,
    keywords,
    notes: `Imported from Gmail confirmation: ${subject}`.trim(),
    emailMessageIds: messageId ? [messageId] : []
  });
}

export function looksLikeApplicationConfirmation(text) {
  return APPLICATION_SIGNALS.some((pattern) => pattern.test(text || ''));
}

export function headersToObject(headers = []) {
  return headers.reduce((result, header) => {
    if (!header?.name) return result;
    result[header.name.toLowerCase()] = header.value || '';
    return result;
  }, {});
}

export function extractPlainTextFromGmailMessage(message) {
  const parts = collectParts(message?.payload || {});
  const plain = parts.find((part) => part.mimeType === 'text/plain' && part.data);
  const html = parts.find((part) => part.mimeType === 'text/html' && part.data);
  if (plain) return decodeBase64Url(plain.data);
  if (html) return stripHtml(decodeBase64Url(html.data));
  return safeText(message?.snippet);
}

function collectParts(part) {
  const parts = [];
  if (part.body?.data) {
    parts.push({
      mimeType: part.mimeType || '',
      data: part.body.data
    });
  }
  for (const child of part.parts || []) {
    parts.push(...collectParts(child));
  }
  return parts;
}

export function decodeBase64Url(value) {
  const normalized = safeText(value).replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
  if (!padded) return '';

  if (typeof Buffer !== 'undefined') {
    return Buffer.from(padded, 'base64').toString('utf8');
  }

  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function stripHtml(html) {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function firstMatch(values, patterns, options = {}) {
  for (const value of values) {
    const text = String(value || '');
    for (const pattern of patterns) {
      const match = text.match(pattern);
      if (!match) continue;
      return normalizeWhitespace(options.wholeMatch ? match[0] : (match[1] || match[0]));
    }
  }
  return '';
}

function cleanCompany(value) {
  return normalizeWhitespace(value)
    .replace(/^"?|"?$/g, '')
    .replace(/\s+(careers|jobs|talent acquisition)$/i, '')
    .replace(/\s*<.*$/, '')
    .trim();
}

function inferDomainFromEmail(from) {
  const domain = safeText(from).match(/@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/)?.[1] || '';
  return domain.replace(/^mail\./, '').replace(/^jobs\./, '').replace(/^careers\./, '');
}
