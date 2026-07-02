import { APPLICATION_STATUSES } from './shared/constants.js';
import { computeAnalytics } from './shared/analytics.js';
import { applicationsToCsv, downloadTextFile, exportApplicationsJson } from './shared/csv.js';
import {
  deleteApplication,
  getApplications,
  getSettings,
  importApplications,
  updateApplication
} from './shared/storage.js';

const state = {
  applications: [],
  settings: null,
  search: '',
  status: 'all',
  source: 'all'
};

const nodes = {
  subtitle: document.querySelector('#dashboardSubtitle'),
  statusLine: document.querySelector('#statusLine'),
  metricTotal: document.querySelector('#metricTotal'),
  metricActive: document.querySelector('#metricActive'),
  metricResponse: document.querySelector('#metricResponse'),
  metricFollowups: document.querySelector('#metricFollowups'),
  filteredCount: document.querySelector('#filteredCount'),
  searchInput: document.querySelector('#searchInput'),
  statusFilter: document.querySelector('#statusFilter'),
  sourceFilter: document.querySelector('#sourceFilter'),
  tableMount: document.querySelector('#tableMount'),
  insightList: document.querySelector('#insightList'),
  sourceList: document.querySelector('#sourceList'),
  funnelList: document.querySelector('#funnelList'),
  keywordList: document.querySelector('#keywordList'),
  variantList: document.querySelector('#variantList'),
  timingList: document.querySelector('#timingList'),
  keywordGapList: document.querySelector('#keywordGapList'),
  followUpList: document.querySelector('#followUpList'),
  saturationList: document.querySelector('#saturationList'),
  marketMapList: document.querySelector('#marketMapList'),
  syncGmailButton: document.querySelector('#syncGmailButton'),
  optionsButton: document.querySelector('#optionsButton'),
  exportCsvButton: document.querySelector('#exportCsvButton'),
  exportJsonButton: document.querySelector('#exportJsonButton'),
  importJsonButton: document.querySelector('#importJsonButton'),
  importFileInput: document.querySelector('#importFileInput')
};

init();

async function init() {
  bindEvents();
  populateStatusFilter();
  await refresh();
}

function bindEvents() {
  nodes.searchInput.addEventListener('input', () => {
    state.search = nodes.searchInput.value.trim().toLowerCase();
    render();
  });

  nodes.statusFilter.addEventListener('change', () => {
    state.status = nodes.statusFilter.value;
    render();
  });

  nodes.sourceFilter.addEventListener('change', () => {
    state.source = nodes.sourceFilter.value;
    render();
  });

  nodes.optionsButton.addEventListener('click', () => chrome.runtime.openOptionsPage());

  nodes.syncGmailButton.addEventListener('click', async () => {
    await withBusy(nodes.syncGmailButton, 'Syncing...', async () => {
      setStatus('Connecting to Gmail...');
      const response = await sendMessage({ type: 'gmailSync', options: { interactive: true } });
      const summary = response.result;
      setStatus(`Gmail sync complete: ${summary.created} new, ${summary.updated} updated.`, 'success');
      await refresh();
    });
  });

  nodes.exportCsvButton.addEventListener('click', () => {
    const date = new Date().toISOString().slice(0, 10);
    downloadTextFile(`applyflow-applications-${date}.csv`, applicationsToCsv(state.applications), 'text/csv;charset=utf-8');
  });

  nodes.exportJsonButton.addEventListener('click', () => {
    const date = new Date().toISOString().slice(0, 10);
    downloadTextFile(
      `applyflow-backup-${date}.json`,
      exportApplicationsJson(state.applications, state.settings),
      'application/json;charset=utf-8'
    );
  });

  nodes.importJsonButton.addEventListener('click', () => nodes.importFileInput.click());
  nodes.importFileInput.addEventListener('change', handleImport);

  nodes.tableMount.addEventListener('change', async (event) => {
    const target = event.target;
    const id = target.closest('[data-application-id]')?.dataset.applicationId;
    if (!id) return;
    if (target.matches('[data-field="status"]')) {
      await updateApplication(id, { status: target.value });
      await refresh('Status updated.');
    }
    if (target.matches('[data-field="notes"]')) {
      await updateApplication(id, { notes: target.value });
      await refresh('Notes updated.');
    }
  });

  nodes.tableMount.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-action="delete"]');
    if (!button) return;
    const id = button.closest('[data-application-id]')?.dataset.applicationId;
    if (!id) return;
    if (!confirm('Delete this application from local storage?')) return;
    await deleteApplication(id);
    await refresh('Application deleted.');
  });
}

async function refresh(message = '') {
  state.applications = await getApplications();
  state.settings = await getSettings();
  populateSourceFilter();
  render();
  if (message) setStatus(message, 'success');
}

function render() {
  const filtered = getFilteredApplications();
  const analytics = computeAnalytics(state.applications, {
    followUpAfterDays: state.settings?.dashboard?.followUpAfterDays,
    staleAfterDays: state.settings?.dashboard?.staleAfterDays
  });

  nodes.subtitle.textContent = `${state.applications.length} application${state.applications.length === 1 ? '' : 's'}`;
  nodes.metricTotal.textContent = analytics.total;
  nodes.metricActive.textContent = analytics.active;
  nodes.metricResponse.textContent = `${analytics.responseRate}%`;
  nodes.metricFollowups.textContent = analytics.followUpsDue.length;
  nodes.filteredCount.textContent = `${filtered.length} shown`;

  renderTable(filtered);
  renderInsights(analytics);
  renderBarList(nodes.sourceList, analytics.bySource, (item) => `${item.label} (${item.responseRate}%)`);
  renderBarList(nodes.funnelList, analytics.funnel.filter((item) => item.count), (item) => labelize(item.status));
  renderKeywords(analytics.topKeywords);
  renderVariantPerformance(analytics.variantPerformance);
  renderTiming(analytics.timing);
  renderKeywordGaps(analytics.keywordGaps);
  renderFollowUps(analytics.followUpRecommendations);
  renderSaturation(analytics.companySaturation);
  renderMarketMap(analytics.marketMap);
}

function getFilteredApplications() {
  return state.applications.filter((application) => {
    const matchesStatus = state.status === 'all' || application.status === state.status;
    const matchesSource = state.source === 'all' || (application.sourceDomain || 'manual') === state.source;
    const haystack = [
      application.role,
      application.company,
      application.companyLocation,
      application.sourceDomain,
      application.status,
      application.resumeVariant,
      application.coverLetterVariant,
      application.notes,
      ...(application.keywords || [])
    ].join(' ').toLowerCase();
    return matchesStatus && matchesSource && (!state.search || haystack.includes(state.search));
  });
}

function renderTable(applications) {
  if (!applications.length) {
    nodes.tableMount.innerHTML = '<div class="empty-state">No matching applications.</div>';
    return;
  }

  const rows = applications.map((application) => `
    <tr data-application-id="${escapeHtml(application.id)}">
      <td>
        <strong>${escapeHtml(application.role || 'Untitled role')}</strong><br>
        <span class="muted">${escapeHtml(application.company || 'Unknown company')}</span>
      </td>
      <td>
        ${escapeHtml(application.appliedAt || '')}<br>
        <span class="muted">${escapeHtml(application.appliedTime || '')}</span>
      </td>
      <td>${escapeHtml(application.companyLocation || '')}</td>
      <td>${formatSalary(application)}</td>
      <td>${renderSource(application)}</td>
      <td>${renderVariants(application)}</td>
      <td>
        <select data-field="status" class="table-input">
          ${APPLICATION_STATUSES.map((status) => `
            <option value="${status}" ${status === application.status ? 'selected' : ''}>${labelize(status)}</option>
          `).join('')}
        </select>
      </td>
      <td>
        <textarea data-field="notes" class="table-notes">${escapeHtml(application.notes || '')}</textarea>
      </td>
      <td>
        <button data-action="delete" class="danger" type="button">Delete</button>
      </td>
    </tr>
  `).join('');

  nodes.tableMount.innerHTML = `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Role</th>
            <th>Applied</th>
            <th>Location</th>
            <th>Salary</th>
            <th>Source</th>
            <th>Variants</th>
            <th>Status</th>
            <th>Notes</th>
            <th></th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
}

function renderInsights(analytics) {
  nodes.insightList.replaceChildren(
    ...analytics.insights.map((insight) => {
      const item = document.createElement('li');
      item.textContent = insight;
      return item;
    })
  );
}

function renderBarList(node, items, labelFactory) {
  const max = Math.max(1, ...items.map((item) => item.count));
  node.replaceChildren(
    ...items.slice(0, 8).map((item) => {
      const row = document.createElement('li');
      row.className = 'bar-row';
      row.innerHTML = `
        <div class="bar-label">
          <span>${escapeHtml(labelFactory(item))}</span>
          <strong>${item.count}</strong>
        </div>
        <div class="bar-track"><div class="bar-fill" style="width: ${(item.count / max) * 100}%"></div></div>
      `;
      return row;
    })
  );
}

function renderKeywords(items) {
  nodes.keywordList.replaceChildren(
    ...items.map((item) => {
      const pill = document.createElement('span');
      pill.className = 'pill';
      pill.textContent = `${item.label} ${item.count}`;
      return pill;
    })
  );
}

function renderVariantPerformance(variantPerformance) {
  const rows = [
    ...variantPerformance.resume.map((item) => ({
      title: `Resume: ${item.label}`,
      meta: `${item.responseRate}% response across ${item.count}; ${item.offers} offer${item.offers === 1 ? '' : 's'}`
    })),
    ...variantPerformance.coverLetter.map((item) => ({
      title: `Cover letter: ${item.label}`,
      meta: `${item.responseRate}% response across ${item.count}; ${item.offers} offer${item.offers === 1 ? '' : 's'}`
    }))
  ];
  renderDetailList(nodes.variantList, rows, 'Add resume or cover-letter variant names to compare performance.');
}

function renderTiming(timing) {
  const rows = [];
  if (timing.bestWeekday) {
    rows.push({
      title: `Best weekday: ${timing.bestWeekday.label}`,
      meta: `${timing.bestWeekday.responseRate}% response across ${timing.bestWeekday.count}`
    });
  }
  if (timing.bestTimeBand) {
    rows.push({
      title: `Best time: ${timing.bestTimeBand.label}`,
      meta: `${timing.bestTimeBand.responseRate}% response across ${timing.bestTimeBand.count}`
    });
  }
  const topWeekdays = timing.weekdays
    .filter((item) => item.count)
    .sort((a, b) => b.responseRate - a.responseRate || b.count - a.count)
    .slice(0, 2)
    .map((item) => ({
      title: item.label,
      meta: `${item.count} applied; ${item.responseRate}% response`
    }));
  renderDetailList(nodes.timingList, [...rows, ...topWeekdays], 'Add applied times to unlock timing recommendations.');
}

function renderKeywordGaps(keywordGaps) {
  const rows = [
    ...keywordGaps.responseSignals.map((item) => ({
      title: `Signal: ${item.label}`,
      meta: `${item.responseCount} response-positive vs ${item.noResponseCount} no-response`
    })),
    ...keywordGaps.noResponseSignals.map((item) => ({
      title: `Watch: ${item.label}`,
      meta: `${item.noResponseCount} no-response vs ${item.responseCount} response-positive`
    }))
  ];
  renderDetailList(nodes.keywordGapList, rows, 'More responded and no-response applications will reveal keyword gaps.');
}

function renderFollowUps(recommendations) {
  renderDetailList(
    nodes.followUpList,
    recommendations.map((item) => ({
      title: `${item.action}: ${item.company}`,
      meta: `${item.count} role${item.count === 1 ? '' : 's'}, oldest ${item.oldestAgeDays} days${item.contact ? `, ${item.contact}` : ''}`
    })),
    'No follow-ups due.'
  );
}

function renderSaturation(items) {
  renderDetailList(
    nodes.saturationList,
    items.map((item) => ({
      title: item.label,
      meta: `${item.percentage}% of pipeline; ${item.active} active, ${item.responses} responses`
    })),
    'No company concentration warnings.'
  );
}

function renderMarketMap(items) {
  renderDetailList(
    nodes.marketMapList,
    items.map((item) => ({
      title: item.label,
      meta: `${item.count} role${item.count === 1 ? '' : 's'}; ${item.responseRate}% response${item.averageSalary ? `; avg ${formatCurrency(item.averageSalary)}` : ''}`
    })),
    'Add location and salary data to build a market map.'
  );
}

function renderDetailList(node, rows, emptyText) {
  if (!rows.length) {
    const item = document.createElement('li');
    item.className = 'detail-row muted';
    item.textContent = emptyText;
    node.replaceChildren(item);
    return;
  }

  node.replaceChildren(
    ...rows.slice(0, 8).map((row) => {
      const item = document.createElement('li');
      item.className = 'detail-row';
      const title = document.createElement('strong');
      title.textContent = row.title;
      const meta = document.createElement('span');
      meta.textContent = row.meta;
      item.append(title, meta);
      return item;
    })
  );
}

function populateStatusFilter() {
  nodes.statusFilter.replaceChildren(
    option('all', 'All statuses'),
    ...APPLICATION_STATUSES.map((status) => option(status, labelize(status)))
  );
}

function populateSourceFilter() {
  const current = nodes.sourceFilter.value || 'all';
  const sources = [...new Set(state.applications.map((application) => application.sourceDomain || 'manual'))].sort();
  nodes.sourceFilter.replaceChildren(
    option('all', 'All sources'),
    ...sources.map((source) => option(source, source))
  );
  nodes.sourceFilter.value = sources.includes(current) ? current : 'all';
}

async function handleImport() {
  const [file] = nodes.importFileInput.files;
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    const applications = Array.isArray(parsed) ? parsed : parsed.applications;
    const result = await importApplications(applications);
    await refresh(`Import complete: ${result.created} new, ${result.updated} updated.`);
  } catch (error) {
    setStatus(error.message || String(error), 'error');
  } finally {
    nodes.importFileInput.value = '';
  }
}

function option(value, text) {
  const node = document.createElement('option');
  node.value = value;
  node.textContent = text;
  return node;
}

function formatSalary(application) {
  const currency = escapeHtml(application.salaryCurrency || 'USD');
  if (application.salaryMin && application.salaryMax && application.salaryMin !== application.salaryMax) {
    return `${currency} ${number(application.salaryMin)} - ${number(application.salaryMax)}`;
  }
  if (application.salaryMin || application.salaryMax) {
    return `${currency} ${number(application.salaryMin || application.salaryMax)}`;
  }
  return '';
}

function renderSource(application) {
  const label = escapeHtml(application.sourceDomain || 'manual');
  if (!application.sourceUrl) return label;
  return `<a href="${escapeHtml(application.sourceUrl)}" target="_blank" rel="noreferrer">${label}</a>`;
}

function renderVariants(application) {
  const rows = [
    application.resumeVariant ? `Resume: ${escapeHtml(application.resumeVariant)}` : '',
    application.coverLetterVariant ? `Cover: ${escapeHtml(application.coverLetterVariant)}` : ''
  ].filter(Boolean);
  return rows.length ? rows.join('<br>') : '';
}

function number(value) {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(value);
}

function formatCurrency(value) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0
  }).format(value);
}

function labelize(value) {
  return value.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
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
  nodes.statusLine.textContent = message;
  nodes.statusLine.className = `status-line ${kind}`.trim();
}
