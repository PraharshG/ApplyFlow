import { isLikelyNonJobImportedApplication, parseGmailMessageToApplication } from './emailParser.js';
import { getApplications, getSettings, saveApplications, updateSettings, upsertApplications } from './storage.js';

const GMAIL_MESSAGES_ENDPOINT = 'https://gmail.googleapis.com/gmail/v1/users/me/messages';
const OAUTH_PLACEHOLDER = 'REPLACE_WITH_GOOGLE_OAUTH_CLIENT_ID';
const GMAIL_DETAIL_CONCURRENCY = 3;
const GMAIL_DEFAULT_MAX_RESULTS = 5000;
const GMAIL_MAX_TOTAL_RESULTS = 20000;
const GMAIL_PAGE_SIZE = 500;
const GMAIL_RETRY_STATUSES = new Set([403, 429, 500, 502, 503, 504]);

export function buildGmailSearchQueries(daysBack = 90, options = {}) {
  const safeDays = Math.max(1, Number(daysBack) || 90);
  const base = `newer_than:${safeDays}d`;
  const deepScan = options.deepScan ?? true;
  const targetedQueries = [
    [
      base,
      '(',
      '"thank you for applying"',
      'OR "thanks for applying"',
      'OR "we received your application"',
      'OR "application received"',
      'OR "application submitted"',
      'OR "your application for"',
      'OR "thank you for your interest"',
      'OR "interest in employment"',
      'OR "job application"',
      ')'
    ].join(' '),
    [
      base,
      '(',
      'interview',
      'OR "next steps"',
      'OR "move forward"',
      'OR "not selected"',
      'OR "no longer under consideration"',
      'OR unfortunately',
      'OR assessment',
      'OR "coding challenge"',
      'OR recruiter',
      'OR "offer letter"',
      ')',
      '(',
      '"your application"',
      'OR application',
      'OR candidate',
      'OR position',
      'OR role',
      'OR job',
      'OR employment',
      ')'
    ].join(' '),
    [
      base,
      '(',
      'from:greenhouse-mail.io',
      'OR from:greenhouse.io',
      'OR from:smartrecruiters.com',
      'OR from:lever.co',
      'OR from:ashbyhq.com',
      'OR from:workdayjobs.com',
      'OR from:myworkday.com',
      'OR from:pageuppeople.com',
      'OR from:icims.com',
      'OR from:jobvite.com',
      'OR from:successfactors.com',
      'OR from:bamboohr.com',
      ')'
    ].join(' '),
    [
      base,
      '(',
      'from:careers',
      'OR from:recruiting',
      'OR from:recruiter',
      'OR from:talent',
      'OR subject:interview',
      'OR subject:assessment',
      'OR subject:"next steps"',
      'OR subject:"application status"',
      'OR subject:"your application"',
      ')'
    ].join(' ')
  ];

  if (!deepScan) return targetedQueries;
  return [
    `in:anywhere ${base}`,
    ...targetedQueries
  ];
}

export function buildGmailSearchQuery(daysBack = 90, options = {}) {
  return buildGmailSearchQueries(daysBack, options).join(' OR ');
}

export async function syncGmailApplications(options = {}) {
  ensureOAuthConfigured();
  const settings = await getSettings();
  const daysBack = Number(options.daysBack ?? settings.gmail.daysBack ?? 90);
  const maxResults = normalizeGmailMaxResults(options.maxResults ?? settings.gmail.maxResults);
  const deepScan = options.deepScan ?? settings.gmail.deepScan ?? true;
  const token = await getGmailAccessToken({ interactive: options.interactive ?? true });
  const queries = options.query ? [options.query] : buildGmailSearchQueries(daysBack, { deepScan });
  const messageRefs = await listGmailMessagesForQueries(token, { queries, maxResults });
  const messages = await getGmailMessages(token, messageRefs, {
    concurrency: options.concurrency ?? GMAIL_DETAIL_CONCURRENCY
  });
  const applications = messages
    .map(parseGmailMessageToApplication)
    .filter(Boolean);

  const result = await upsertApplications(applications);
  const cleanup = await pruneNonJobImportedApplications();
  const summary = {
    scanned: messageRefs.length,
    parsed: applications.length,
    created: result.created,
    updated: result.updated,
    removedNoise: cleanup.removed,
    daysBack,
    maxResults,
    queries: queries.length,
    deepScan
  };

  await updateSettings({
    gmail: {
      daysBack,
      maxResults,
      deepScan,
      lastSyncAt: new Date().toISOString(),
      lastSyncSummary: summary
    }
  });

  return {
    ...summary,
    applications: cleanup.applications
  };
}

export async function pruneNonJobImportedApplications() {
  const applications = await getApplications();
  const kept = applications.filter((application) => !isLikelyNonJobImportedApplication(application));
  const removed = applications.length - kept.length;
  if (removed > 0) {
    await saveApplications(kept);
  }
  return { removed, applications: kept };
}

export async function getGmailAccessToken({ interactive = true } = {}) {
  if (!globalThis.chrome?.identity?.getAuthToken) {
    throw new Error('Chrome Identity is not available.');
  }
  try {
    const result = await chrome.identity.getAuthToken({
      interactive,
      enableGranularPermissions: true
    });
    const token = typeof result === 'string' ? result : result?.token;
    if (!token) throw new Error('Google authorization did not return an access token.');
    return token;
  } catch (error) {
    throw new Error(describeGmailAuthError(error));
  }
}

export async function listGmailMessages(token, { query, maxResults = GMAIL_DEFAULT_MAX_RESULTS } = {}, fetchImpl = fetch) {
  const limit = normalizeGmailMaxResults(maxResults);
  const messages = [];
  let pageToken = '';

  while (messages.length < limit) {
    const params = new URLSearchParams({
      q: query || buildGmailSearchQuery(),
      maxResults: String(Math.min(GMAIL_PAGE_SIZE, limit - messages.length))
    });
    if (pageToken) params.set('pageToken', pageToken);

    const data = await gmailFetchJson(`${GMAIL_MESSAGES_ENDPOINT}?${params}`, token, fetchImpl);
    messages.push(...(data.messages || []));
    pageToken = data.nextPageToken || '';
    if (!pageToken || !data.messages?.length) break;
  }

  return messages.slice(0, limit);
}

export async function listGmailMessagesForQueries(token, { queries = [], maxResults = GMAIL_DEFAULT_MAX_RESULTS } = {}, fetchImpl = fetch) {
  const limit = normalizeGmailMaxResults(maxResults);
  const messageIds = new Set();
  const messages = [];
  const searchQueries = queries.length ? queries : buildGmailSearchQueries();

  const broadQueries = searchQueries.filter(isBroadBackfillQuery);
  const targetedQueries = searchQueries.filter((query) => !isBroadBackfillQuery(query));
  for (const query of broadQueries) {
    if (messages.length >= limit) break;
    const refs = await listGmailMessages(token, { query, maxResults: limit }, fetchImpl);
    addUniqueMessageRefs(messages, messageIds, refs, limit);
  }
  if (messages.length >= limit) return messages;

  if (!targetedQueries.length) return messages;
  const firstPassLimit = Math.max(1, Math.ceil((limit - messages.length) / targetedQueries.length));

  for (const query of targetedQueries) {
    if (messages.length >= limit) break;
    const refs = await listGmailMessages(token, { query, maxResults: firstPassLimit }, fetchImpl);
    addUniqueMessageRefs(messages, messageIds, refs, limit);
  }

  for (const query of targetedQueries) {
    if (messages.length >= limit) break;
    const refs = await listGmailMessages(token, { query, maxResults: limit }, fetchImpl);
    addUniqueMessageRefs(messages, messageIds, refs, limit);
  }

  return messages;
}

export async function getGmailMessage(token, messageId, fetchImpl = fetch, requestOptions = {}) {
  const params = new URLSearchParams({
    format: 'full'
  });
  return gmailFetchJson(`${GMAIL_MESSAGES_ENDPOINT}/${encodeURIComponent(messageId)}?${params}`, token, fetchImpl, requestOptions);
}

export async function getGmailMessages(token, messageRefs = [], options = {}) {
  const concurrency = Math.max(1, Math.min(Number(options.concurrency) || GMAIL_DETAIL_CONCURRENCY, 10));
  const fetchImpl = options.fetchImpl || fetch;
  const requestOptions = options.requestOptions || {};
  const refs = messageRefs.filter((message) => message?.id);
  const results = new Array(refs.length);
  let index = 0;

  async function worker() {
    while (index < refs.length) {
      const currentIndex = index;
      index += 1;
      results[currentIndex] = await getGmailMessage(token, refs[currentIndex].id, fetchImpl, requestOptions);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, refs.length) }, () => worker())
  );
  return results.filter(Boolean);
}

export function ensureOAuthConfigured() {
  const manifest = globalThis.chrome?.runtime?.getManifest?.();
  const clientId = manifest?.oauth2?.client_id || '';
  if (!clientId || clientId === OAUTH_PLACEHOLDER || clientId.includes('REPLACE_WITH')) {
    throw new Error('Gmail sync needs a Google OAuth client ID. Add it to .env.local, run npm run configure, then reload the extension.');
  }
}

export function describeGmailAuthError(error) {
  const message = error?.message || String(error || '');
  const extensionId = globalThis.chrome?.runtime?.id || '<current extension id>';
  const manifest = globalThis.chrome?.runtime?.getManifest?.();
  const clientId = manifest?.oauth2?.client_id || '<configured OAuth client id>';
  const lower = message.toLowerCase();
  const commonFixes = `Gmail authorization failed. Check that Google Cloud has a Chrome Extension OAuth client for extension ID ${extensionId}, that extension/manifest.json uses that client ID (${clientId}), and that your Google account is added as a test user if the app is in Testing mode. Original error: ${message}`;

  if (
    lower.includes('oauth2') ||
    lower.includes('oauth') ||
    lower.includes('invalid') ||
    lower.includes('access_denied') ||
    lower.includes('not_authorized') ||
    lower.includes('client') ||
    lower.includes('consent') ||
    lower.includes('request')
  ) {
    return commonFixes;
  }

  return `Gmail authorization failed. ${message}`;
}

async function gmailFetchJson(url, token, fetchImpl, options = {}) {
  const maxAttempts = options.maxAttempts ?? 4;
  const baseDelayMs = options.baseDelayMs ?? 500;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const response = await fetchImpl(url, {
      headers: {
        Authorization: `Bearer ${token}`
      }
    });
    const data = await response.json().catch(() => ({}));
    if (response.ok) return data;

    const message = data.error?.message || `Gmail request failed with HTTP ${response.status}`;
    if (attempt < maxAttempts && isRetryableGmailError(response.status, message)) {
      await wait(backoffDelayMs(attempt, baseDelayMs));
      continue;
    }
    throw new Error(message);
  }
  throw new Error('Gmail request failed after retry attempts.');
}

function isRetryableGmailError(status, message) {
  const lower = String(message || '').toLowerCase();
  return GMAIL_RETRY_STATUSES.has(status)
    || lower.includes('too many concurrent')
    || lower.includes('ratelimit')
    || lower.includes('rate limit')
    || lower.includes('user rate limit')
    || lower.includes('backend error');
}

function normalizeGmailMaxResults(value) {
  return Math.max(1, Math.min(Number(value) || GMAIL_DEFAULT_MAX_RESULTS, GMAIL_MAX_TOTAL_RESULTS));
}

function isBroadBackfillQuery(query) {
  return /\bin:anywhere\b/i.test(String(query || ''));
}

function addUniqueMessageRefs(messages, messageIds, refs, limit) {
  for (const ref of refs) {
    if (!ref?.id || messageIds.has(ref.id)) continue;
    messageIds.add(ref.id);
    messages.push(ref);
    if (messages.length >= limit) break;
  }
}

function backoffDelayMs(attempt, baseDelayMs) {
  return baseDelayMs * (2 ** (attempt - 1));
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
