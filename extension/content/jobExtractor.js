(function applyFlowExtractor() {
  if (window.ApplyFlowExtractor?.version === 2) return;

  const AUTO_CAPTURE_COOLDOWN_MS = 10 * 60 * 1000;
  const APPLY_ACTION_PATTERN = /\b(apply now|apply for this job|apply to this job|easy apply|submit application|send application|complete application|finish application|confirm application)\b/i;
  const GENERIC_SUBMIT_PATTERN = /\b(submit|send)\b/i;
  const CONFIRMATION_PATTERN = /\b(thank you for applying|application submitted|application received|we received your application|your application has been received|thanks for applying)\b/i;
  const JOB_PAGE_PATTERN = /\b(job|career|position|role|requisition|req|greenhouse|lever|workday|ashby|smartrecruiters|linkedin|indeed)\b/i;

  function extract() {
    const structured = extractStructuredJobPosting();
    const meta = extractMetaJobDetails();
    const titleDetails = splitTitle(document.title);
    const salary = extractSalary(structured.salaryText || meta.salaryText || document.body.innerText.slice(0, 5000));
    const sourceUrl = window.location.href;

    return {
      jobId: structured.jobId || meta.jobId || extractJobIdFromUrl(sourceUrl),
      appliedAt: new Date().toISOString().slice(0, 10),
      appliedTime: currentTimeValue(),
      role: structured.role || meta.role || titleDetails.role,
      company: structured.company || meta.company || titleDetails.company,
      companyLocation: structured.companyLocation || meta.companyLocation || '',
      salaryMin: structured.salaryMin || salary.salaryMin,
      salaryMax: structured.salaryMax || salary.salaryMax,
      salaryCurrency: structured.salaryCurrency || salary.salaryCurrency || 'USD',
      sourceUrl,
      sourceDomain: window.location.hostname.replace(/^www\./, ''),
      status: 'applied',
      contact: '',
      resumeVariant: '',
      coverLetterVariant: '',
      keywords: inferKeywords(`${structured.description || meta.description || ''} ${document.title}`),
      notes: ''
    };
  }

  function extractStructuredJobPosting() {
    const postings = [];
    for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        const parsed = JSON.parse(script.textContent);
        postings.push(...findJobPostings(parsed));
      } catch {
        // Ignore malformed JSON-LD from third-party pages.
      }
    }

    const posting = postings[0] || {};
    const salary = normalizeBaseSalary(posting.baseSalary);
    return {
      jobId: getIdentifier(posting.identifier),
      role: clean(posting.title),
      company: clean(posting.hiringOrganization?.name || posting.organization?.name),
      companyLocation: normalizeLocation(posting.jobLocation),
      description: clean(stripHtml(posting.description)),
      salaryMin: salary.salaryMin,
      salaryMax: salary.salaryMax,
      salaryCurrency: salary.salaryCurrency,
      salaryText: salary.salaryText
    };
  }

  function findJobPostings(node) {
    if (!node) return [];
    if (Array.isArray(node)) return node.flatMap(findJobPostings);
    if (typeof node !== 'object') return [];

    const type = Array.isArray(node['@type']) ? node['@type'] : [node['@type']];
    const isJobPosting = type.some((value) => String(value).toLowerCase() === 'jobposting');
    const children = [
      ...(Array.isArray(node['@graph']) ? node['@graph'] : []),
      ...(Array.isArray(node.itemListElement) ? node.itemListElement : [])
    ];
    return [
      ...(isJobPosting ? [node] : []),
      ...children.flatMap(findJobPostings)
    ];
  }

  function extractMetaJobDetails() {
    const getMeta = (...names) => {
      for (const name of names) {
        const element = document.querySelector(`meta[name="${name}"], meta[property="${name}"]`);
        if (element?.content) return clean(element.content);
      }
      return '';
    };

    const description = getMeta('description', 'og:description', 'twitter:description');
    const title = getMeta('og:title', 'twitter:title') || document.title;
    const titleDetails = splitTitle(title);

    return {
      jobId: document.querySelector('[data-job-id], [data-entity-urn], [data-jobsearch-job-id]')?.getAttribute('data-job-id')
        || document.querySelector('[data-jobsearch-job-id]')?.getAttribute('data-jobsearch-job-id')
        || '',
      role: titleDetails.role,
      company: titleDetails.company,
      companyLocation: clean(
        document.querySelector('[data-test="job-location"], .jobs-unified-top-card__bullet, .jobsearch-JobInfoHeader-subtitle div')?.textContent
      ),
      description,
      salaryText: description
    };
  }

  function splitTitle(title) {
    const cleaned = clean(title)
      .replace(/\s+\|\s+LinkedIn.*$/i, '')
      .replace(/\s+-\s+.*?Careers.*$/i, '');
    const patterns = [
      /^(.+?)\s+at\s+(.+?)(?:\s+\||\s+-|$)/i,
      /^(.+?)\s+-\s+(.+?)(?:\s+\||$)/,
      /^(.+?)\s+\|\s+(.+?)$/
    ];
    for (const pattern of patterns) {
      const match = cleaned.match(pattern);
      if (match) return { role: clean(match[1]), company: clean(match[2]) };
    }
    return { role: cleaned, company: '' };
  }

  function normalizeBaseSalary(baseSalary) {
    if (!baseSalary) return {};
    const value = Array.isArray(baseSalary) ? baseSalary[0]?.value : baseSalary.value;
    const currency = baseSalary.currency || value?.currency || '';
    if (typeof value === 'number') {
      return { salaryMin: value, salaryMax: value, salaryCurrency: currency };
    }
    if (typeof value === 'object') {
      const salaryMin = parseNumber(value.minValue || value.value);
      const salaryMax = parseNumber(value.maxValue || value.value);
      return { salaryMin, salaryMax, salaryCurrency: currency };
    }
    return extractSalary(String(baseSalary));
  }

  function normalizeLocation(jobLocation) {
    const location = Array.isArray(jobLocation) ? jobLocation[0] : jobLocation;
    const address = location?.address || location;
    if (!address) return '';
    if (typeof address === 'string') return clean(address);
    return [
      address.addressLocality,
      address.addressRegion,
      address.addressCountry?.name || address.addressCountry
    ].filter(Boolean).map(clean).join(', ');
  }

  function getIdentifier(identifier) {
    if (!identifier) return '';
    if (typeof identifier === 'string') return clean(identifier);
    if (Array.isArray(identifier)) return getIdentifier(identifier[0]);
    return clean(identifier.value || identifier.name);
  }

  function extractJobIdFromUrl(url) {
    try {
      const parsed = new URL(url);
      const params = ['currentJobId', 'jobId', 'jk', 'gh_jid', 'lever-origin', 'reqId', 'rid'];
      for (const param of params) {
        const value = parsed.searchParams.get(param);
        if (value) return value;
      }
      const match = parsed.pathname.match(/(?:jobs?|req|posting)[/-]([A-Za-z0-9._-]{4,})/i)
        || parsed.pathname.match(/([A-Za-z]{1,4}-?\d{4,})/);
      return match?.[1] || '';
    } catch {
      return '';
    }
  }

  function extractSalary(text) {
    const raw = clean(text);
    const currency = /\b(USD|CAD|EUR|GBP|AUD|INR)\b/i.exec(raw)?.[1]?.toUpperCase() || (raw.includes('$') ? 'USD' : '');
    const matches = raw.match(/(?:\$|USD|CAD|EUR|GBP|AUD|INR)\s*\d+(?:,\d{3})*(?:\.\d+)?\s*k?|\d+(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?\s*k\b/gi) || [];
    const numbers = matches.map(parseNumber).filter((value) => value != null);
    if (!numbers.length) return { salaryMin: null, salaryMax: null, salaryCurrency: currency };
    return {
      salaryMin: Math.min(...numbers),
      salaryMax: Math.max(...numbers),
      salaryCurrency: currency
    };
  }

  function parseNumber(value) {
    if (value == null || value === '') return null;
    if (typeof value === 'number') return Number.isFinite(value) ? Math.round(value) : null;
    const raw = String(value).toLowerCase();
    const match = raw.match(/\d+(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?/);
    if (!match) return null;
    let number = Number(match[0].replace(/,/g, ''));
    if (!Number.isFinite(number)) return null;
    if (/\bk\b/.test(raw) || (number < 1000 && /\$|usd|salary|base/.test(raw))) number *= 1000;
    return Math.round(number);
  }

  function currentTimeValue() {
    const now = new Date();
    return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  }

  function inferKeywords(text) {
    const words = clean(text)
      .toLowerCase()
      .match(/\b[a-z][a-z+#.]{2,}\b/g) || [];
    const stopwords = new Set(['and', 'the', 'for', 'with', 'you', 'our', 'are', 'this', 'that', 'from', 'will', 'job']);
    return [...new Set(words.filter((word) => !stopwords.has(word)))].slice(0, 12);
  }

  function stripHtml(value) {
    return String(value || '').replace(/<[^>]+>/g, ' ');
  }

  function clean(value) {
    return String(value || '').replace(/\s+/g, ' ').trim();
  }

  function initAutoCapture() {
    document.addEventListener('submit', (event) => {
      const form = event.target;
      if (!(form instanceof HTMLFormElement)) return;
      const text = clean(`${form.getAttribute('aria-label') || ''} ${form.innerText || ''}`);
      if (shouldAutoCaptureAction(text)) {
        scheduleAutoSave('Auto-captured after application form submit.');
      }
    }, true);

    document.addEventListener('click', (event) => {
      const target = event.target?.closest?.('button, a, input[type="button"], input[type="submit"], [role="button"]');
      if (!target) return;
      const text = clean(`${target.innerText || ''} ${target.value || ''} ${target.getAttribute('aria-label') || ''} ${target.getAttribute('title') || ''}`);
      if (shouldAutoCaptureAction(text)) {
        scheduleAutoSave(`Auto-captured after clicking "${text.slice(0, 60)}".`);
      }
    }, true);

    setTimeout(() => {
      if (CONFIRMATION_PATTERN.test(document.body?.innerText || '') && looksLikeApplicationPage()) {
        scheduleAutoSave('Auto-captured from application confirmation page.');
      }
    }, 1500);
  }

  function scheduleAutoSave(note) {
    window.clearTimeout(window.__applyFlowAutoSaveTimer);
    window.__applyFlowAutoSaveTimer = window.setTimeout(() => autoSave(note), 1200);
  }

  function shouldAutoCaptureAction(text) {
    if (!looksLikeApplicationPage()) return false;
    if (APPLY_ACTION_PATTERN.test(text)) return true;
    return GENERIC_SUBMIT_PATTERN.test(text) && hasStrongJobEvidence();
  }

  async function autoSave(note) {
    if (!chrome?.runtime?.sendMessage) return;
    const cooldownKey = `applyflow:auto:${window.location.origin}${window.location.pathname}${window.location.search}`;
    const lastSavedAt = Number(sessionStorage.getItem(cooldownKey) || 0);
    if (Date.now() - lastSavedAt < AUTO_CAPTURE_COOLDOWN_MS) return;

    const application = extract();
    if (!hasMinimumApplicationSignal(application)) return;
    application.notes = [application.notes, note].filter(Boolean).join(' ');

    try {
      const response = await chrome.runtime.sendMessage({
        type: 'autoSaveApplication',
        application
      });
      if (response?.ok) sessionStorage.setItem(cooldownKey, String(Date.now()));
    } catch {
      // The page should never break because ApplyFlow auto-capture failed.
    }
  }

  function hasMinimumApplicationSignal(application) {
    return Boolean(
      application.role
      || application.company
      || application.jobId
      || JOB_PAGE_PATTERN.test(application.sourceUrl || '')
      || CONFIRMATION_PATTERN.test(document.body?.innerText || '')
    );
  }

  function looksLikeApplicationPage() {
    return Boolean(
      extractStructuredJobPosting().role
      || JOB_PAGE_PATTERN.test(`${window.location.href} ${document.title}`)
      || CONFIRMATION_PATTERN.test(document.body?.innerText || '')
    );
  }

  function hasStrongJobEvidence() {
    const application = extract();
    return Boolean(
      application.jobId
      || (application.role && application.company)
      || extractStructuredJobPosting().role
    );
  }

  window.ApplyFlowExtractor = { version: 2, extract };
  initAutoCapture();
})();
