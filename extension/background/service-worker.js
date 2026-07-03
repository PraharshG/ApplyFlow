import { normalizeApplication } from '../shared/normalizer.js';
import { syncGmailApplications } from '../shared/gmail.js';
import { upsertApplication } from '../shared/storage.js';

chrome.runtime.onInstalled.addListener(() => {
  chrome.runtime.openOptionsPage();
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message, sender)
    .then((result) => sendResponse({ ok: true, result }))
    .catch((error) => {
      console.error('[ApplyFlow]', error);
      sendResponse({ ok: false, error: error.message || String(error) });
    });
  return true;
});

async function handleMessage(message) {
  switch (message?.type) {
    case 'captureCurrentTab':
      return captureCurrentTab();
    case 'saveApplication':
      return saveApplication(message.application);
    case 'autoSaveApplication':
      return saveApplication(message.application);
    case 'gmailSync':
      return syncGmailApplications(message.options || {});
    case 'openDashboard':
      return openExtensionPage('dashboard.html');
    case 'openOptions':
      return chrome.runtime.openOptionsPage();
    default:
      throw new Error(`Unknown ApplyFlow message: ${message?.type || 'missing type'}`);
  }
}

async function captureCurrentTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) {
    throw new Error('No active tab found.');
  }
  assertCaptureSupported(tab.url);

  await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    files: ['content/jobExtractor.js']
  });

  const [response] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => window.ApplyFlowExtractor?.extract?.() || null
  });

  if (!response?.result) {
    throw new Error('Could not read job details from this page.');
  }

  return normalizeApplication({
    ...response.result,
    sourceUrl: response.result.sourceUrl || tab.url,
    sourceDomain: response.result.sourceDomain || safeHostname(tab.url)
  });
}

async function saveApplication(application) {
  const saved = await upsertApplication(application);
  return saved.application;
}

async function openExtensionPage(path) {
  const url = chrome.runtime.getURL(path);
  const tab = await chrome.tabs.create({ url });
  return { tabId: tab.id, url };
}

function assertCaptureSupported(url) {
  const scheme = String(url || '').split(':')[0];
  if (!url || ['chrome', 'chrome-extension', 'edge', 'about'].includes(scheme)) {
    throw new Error('ApplyFlow can only capture normal web pages. Open a job posting on an http or https page, then try Capture Page again.');
  }
  if (scheme === 'file') {
    throw new Error('Chrome blocks extension access to local file pages unless you enable file URL access for ApplyFlow in chrome://extensions.');
  }
}

function safeHostname(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}
