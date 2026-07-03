import { describeGmailAuthError } from './shared/gmail.js';
import { getApplications, getSettings, saveSettings, clearAllLocalData } from './shared/storage.js';

const OAUTH_PLACEHOLDER = 'REPLACE_WITH_GOOGLE_OAUTH_CLIENT_ID';
const form = document.querySelector('#settingsForm');
const statusLine = document.querySelector('#statusLine');
const oauthStatus = document.querySelector('#oauthStatus');
const extensionIdInput = document.querySelector('#extensionIdInput');
const lastSync = document.querySelector('#lastSync');
const storageSummary = document.querySelector('#storageSummary');
const authorizeButton = document.querySelector('#authorizeButton');
const syncButton = document.querySelector('#syncButton');
const clearTokenButton = document.querySelector('#clearTokenButton');
const clearDataButton = document.querySelector('#clearDataButton');
const dashboardButton = document.querySelector('#dashboardButton');

let settings = null;

init();

async function init() {
  await refresh();
  bindEvents();
}

function bindEvents() {
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    settings = await saveSettings({
      gmail: {
        daysBack: Number(form.elements.daysBack.value),
        maxResults: Number(form.elements.maxResults.value),
        deepScan: form.elements.deepScan.checked,
        lastSyncAt: settings.gmail.lastSyncAt,
        lastSyncSummary: settings.gmail.lastSyncSummary
      },
      dashboard: {
        followUpAfterDays: Number(form.elements.followUpAfterDays.value),
        staleAfterDays: Number(form.elements.staleAfterDays.value)
      }
    });
    setStatus('Settings saved.', 'success');
    await refresh();
  });

  authorizeButton.addEventListener('click', async () => {
    await withBusy(authorizeButton, 'Authorizing...', async () => {
      ensureConfigured();
      const result = await chrome.identity.getAuthToken({
        interactive: true,
        enableGranularPermissions: true
      }).catch((error) => {
        throw new Error(describeGmailAuthError(error));
      });
      const token = typeof result === 'string' ? result : result?.token;
      if (!token) throw new Error('Google authorization did not return an access token.');
      setStatus('Gmail authorization is ready.', 'success');
    });
  });

  syncButton.addEventListener('click', async () => {
    await withBusy(syncButton, 'Syncing...', async () => {
      const response = await sendMessage({
        type: 'gmailSync',
        options: {
          interactive: true,
          daysBack: Number(form.elements.daysBack.value),
          maxResults: Number(form.elements.maxResults.value),
          deepScan: form.elements.deepScan.checked
        }
      });
      const summary = response.result;
      setStatus(`Gmail sync complete: ${summary.created} new, ${summary.updated} updated, ${summary.parsed} parsed from ${summary.scanned} scanned, ${summary.removedNoise || 0} ads removed.`, 'success');
      await refresh();
    });
  });

  clearTokenButton.addEventListener('click', async () => {
    await withBusy(clearTokenButton, 'Clearing...', async () => {
      await chrome.identity.clearAllCachedAuthTokens();
      setStatus('Cached Google tokens cleared.', 'success');
    });
  });

  clearDataButton.addEventListener('click', async () => {
    if (!confirm('Clear all ApplyFlow data from chrome.storage.local?')) return;
    await clearAllLocalData();
    setStatus('Local ApplyFlow data cleared.', 'success');
    await refresh();
  });

  dashboardButton.addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('dashboard.html') });
  });
}

async function refresh() {
  settings = await getSettings();
  const applications = await getApplications();
  form.elements.daysBack.value = settings.gmail.daysBack;
  form.elements.maxResults.value = settings.gmail.maxResults;
  form.elements.deepScan.checked = settings.gmail.deepScan;
  form.elements.followUpAfterDays.value = settings.dashboard.followUpAfterDays;
  form.elements.staleAfterDays.value = settings.dashboard.staleAfterDays;

  const clientId = chrome.runtime.getManifest().oauth2?.client_id || '';
  const configured = clientId && clientId !== OAUTH_PLACEHOLDER && !clientId.includes('REPLACE_WITH');
  extensionIdInput.value = chrome.runtime.id;
  oauthStatus.textContent = configured
    ? `OAuth client configured: ...${clientId.slice(-28)}. In Google Cloud, the OAuth client application type must be Chrome Extension and the extension ID must match the value above.`
    : 'OAuth client not configured. Add .env.local, run npm run configure, then reload the extension.';
  lastSync.textContent = settings.gmail.lastSyncAt
    ? `Last sync: ${new Date(settings.gmail.lastSyncAt).toLocaleString()}`
    : 'Last sync: never';
  storageSummary.textContent = `${applications.length} application${applications.length === 1 ? '' : 's'} stored locally in this browser profile.`;
}

function ensureConfigured() {
  const clientId = chrome.runtime.getManifest().oauth2?.client_id || '';
  if (!clientId || clientId === OAUTH_PLACEHOLDER || clientId.includes('REPLACE_WITH')) {
    throw new Error('Gmail sync needs a Google OAuth client ID. Add it to .env.local, run npm run configure, then reload the extension.');
  }
}

async function sendMessage(message) {
  const response = await chrome.runtime.sendMessage(message);
  if (!response?.ok) throw new Error(response?.error || 'Extension request failed.');
  return response;
}

async function withBusy(button, label, work) {
  const original = button.textContent;
  button.disabled = true;
  button.textContent = label;
  try {
    await work();
  } catch (error) {
    setStatus(error.message || String(error), 'error');
  } finally {
    button.disabled = false;
    button.textContent = original;
  }
}

function setStatus(message, kind = '') {
  statusLine.textContent = message;
  statusLine.className = `status-line ${kind}`.trim();
}
