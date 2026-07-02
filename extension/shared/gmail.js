import { parseGmailMessageToApplication } from './emailParser.js';
import { getSettings, updateSettings, upsertApplications } from './storage.js';

const GMAIL_MESSAGES_ENDPOINT = 'https://gmail.googleapis.com/gmail/v1/users/me/messages';
const OAUTH_PLACEHOLDER = 'REPLACE_WITH_GOOGLE_OAUTH_CLIENT_ID';

export function buildGmailSearchQuery(daysBack = 90) {
  const safeDays = Math.max(1, Number(daysBack) || 90);
  return [
    `newer_than:${safeDays}d`,
    '(',
    '"thank you for applying"',
    'OR "we received your application"',
    'OR "application received"',
    'OR "application submitted"',
    'OR "your application for"',
    'OR "job application"',
    ')'
  ].join(' ');
}

export async function syncGmailApplications(options = {}) {
  ensureOAuthConfigured();
  const settings = await getSettings();
  const daysBack = Number(options.daysBack ?? settings.gmail.daysBack ?? 90);
  const maxResults = Number(options.maxResults ?? settings.gmail.maxResults ?? 25);
  const token = await getGmailAccessToken({ interactive: options.interactive ?? true });
  const query = buildGmailSearchQuery(daysBack);
  const messageRefs = await listGmailMessages(token, { query, maxResults });
  const messages = await Promise.all(
    messageRefs.map((message) => getGmailMessage(token, message.id))
  );
  const applications = messages
    .map(parseGmailMessageToApplication)
    .filter(Boolean);

  const result = await upsertApplications(applications);
  const summary = {
    scanned: messageRefs.length,
    parsed: applications.length,
    created: result.created,
    updated: result.updated,
    daysBack,
    maxResults
  };

  await updateSettings({
    gmail: {
      daysBack,
      maxResults,
      lastSyncAt: new Date().toISOString(),
      lastSyncSummary: summary
    }
  });

  return {
    ...summary,
    applications: result.applications
  };
}

export async function getGmailAccessToken({ interactive = true } = {}) {
  if (!globalThis.chrome?.identity?.getAuthToken) {
    throw new Error('Chrome Identity is not available.');
  }
  const result = await chrome.identity.getAuthToken({ interactive });
  const token = typeof result === 'string' ? result : result?.token;
  if (!token) throw new Error('Google authorization did not return an access token.');
  return token;
}

export async function listGmailMessages(token, { query, maxResults = 25 } = {}, fetchImpl = fetch) {
  const params = new URLSearchParams({
    q: query || buildGmailSearchQuery(),
    maxResults: String(Math.max(1, Math.min(Number(maxResults) || 25, 100)))
  });
  const response = await fetchImpl(`${GMAIL_MESSAGES_ENDPOINT}?${params}`, {
    headers: {
      Authorization: `Bearer ${token}`
    }
  });
  const data = await parseGmailResponse(response);
  return data.messages || [];
}

export async function getGmailMessage(token, messageId, fetchImpl = fetch) {
  const params = new URLSearchParams({
    format: 'full'
  });
  const response = await fetchImpl(`${GMAIL_MESSAGES_ENDPOINT}/${encodeURIComponent(messageId)}?${params}`, {
    headers: {
      Authorization: `Bearer ${token}`
    }
  });
  return parseGmailResponse(response);
}

export function ensureOAuthConfigured() {
  const manifest = globalThis.chrome?.runtime?.getManifest?.();
  const clientId = manifest?.oauth2?.client_id || '';
  if (!clientId || clientId === OAUTH_PLACEHOLDER || clientId.includes('REPLACE_WITH')) {
    throw new Error('Gmail sync needs a Google OAuth client ID. Add it to .env.local, run npm run configure, then reload the extension.');
  }
}

async function parseGmailResponse(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = data.error?.message || `Gmail request failed with HTTP ${response.status}`;
    throw new Error(message);
  }
  return data;
}
