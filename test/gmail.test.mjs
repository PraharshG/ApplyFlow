import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGmailSearchQueries,
  buildGmailSearchQuery,
  getGmailMessage,
  getGmailMessages,
  listGmailMessages,
  listGmailMessagesForQueries
} from '../extension/shared/gmail.js';

test('Gmail search query includes lifecycle replies without excluding employer categories too early', () => {
  const query = buildGmailSearchQuery(90);

  assert.match(query, /interview/);
  assert.match(query, /not selected/);
  assert.match(query, /coding challenge/);
  assert.doesNotMatch(query, /-university/);
  assert.doesNotMatch(query, /-college/);
});

test('Gmail search uses deep scan plus targeted queries including ATS and recruiter replies', () => {
  const queries = buildGmailSearchQueries(90);

  assert.match(queries[0], /in:anywhere/);
  assert.ok(queries.length >= 5);
  assert.match(queries.join(' '), /from:greenhouse-mail\.io/);
  assert.match(queries.join(' '), /subject:"next steps"/);
  assert.match(queries.join(' '), /interest in employment/);
});

test('Gmail search can disable deep scan for targeted-only syncs', () => {
  const queries = buildGmailSearchQueries(90, { deepScan: false });

  assert.ok(queries.length >= 4);
  assert.doesNotMatch(queries.join(' '), /in:anywhere/);
});

test('lists Gmail messages across pages up to the requested limit', async () => {
  const requests = [];
  const fetchImpl = async (url) => {
    requests.push(new URL(url));
    const pageToken = requests.at(-1).searchParams.get('pageToken');
    return {
      ok: true,
      async json() {
        if (!pageToken) {
          return {
            messages: [{ id: '1' }, { id: '2' }],
            nextPageToken: 'next'
          };
        }
        return {
          messages: [{ id: '3' }]
        };
      }
    };
  };

  const messages = await listGmailMessages('token', { query: 'jobs', maxResults: 3 }, fetchImpl);

  assert.deepEqual(messages.map((message) => message.id), ['1', '2', '3']);
  assert.equal(requests.length, 2);
  assert.equal(requests[1].searchParams.get('pageToken'), 'next');
});

test('lists more than 500 Gmail messages using Gmail pagination', async () => {
  const requests = [];
  const fetchImpl = async (url) => {
    requests.push(new URL(url));
    const pageToken = requests.at(-1).searchParams.get('pageToken');
    return {
      ok: true,
      async json() {
        if (!pageToken) {
          return {
            messages: Array.from({ length: 500 }, (_, index) => ({ id: `first-${index}` })),
            nextPageToken: 'next'
          };
        }
        return {
          messages: [{ id: 'second-0' }]
        };
      }
    };
  };

  const messages = await listGmailMessages('token', { query: 'jobs', maxResults: 501 }, fetchImpl);

  assert.equal(messages.length, 501);
  assert.equal(requests.length, 2);
  assert.equal(requests[0].searchParams.get('maxResults'), '500');
  assert.equal(requests[1].searchParams.get('maxResults'), '1');
});

test('lists Gmail messages from multiple queries and deduplicates by message id', async () => {
  const fetchImpl = async (url) => {
    const query = new URL(url).searchParams.get('q');
    const messagesByQuery = {
      confirmations: [{ id: 'application-1' }, { id: 'shared-reply' }],
      replies: [{ id: 'shared-reply' }, { id: 'recruiter-reply' }],
      ats: [{ id: 'ats-reply' }]
    };
    return {
      ok: true,
      async json() {
        return { messages: messagesByQuery[query] || [] };
      }
    };
  };

  const messages = await listGmailMessagesForQueries(
    'token',
    { queries: ['confirmations', 'replies', 'ats'], maxResults: 4 },
    fetchImpl
  );

  assert.deepEqual(messages.map((message) => message.id), [
    'application-1',
    'shared-reply',
    'recruiter-reply',
    'ats-reply'
  ]);
});

test('broad deep-scan query gets full scan budget before targeted queries', async () => {
  const requests = [];
  const fetchImpl = async (url) => {
    const parsedUrl = new URL(url);
    requests.push(parsedUrl);
    const query = parsedUrl.searchParams.get('q');
    return {
      ok: true,
      async json() {
        if (query.includes('in:anywhere')) {
          return {
            messages: [{ id: 'broad-1' }, { id: 'broad-2' }, { id: 'broad-3' }]
          };
        }
        return { messages: [{ id: 'targeted-1' }] };
      }
    };
  };

  const messages = await listGmailMessagesForQueries(
    'token',
    { queries: ['in:anywhere newer_than:90d', 'interview'], maxResults: 3 },
    fetchImpl
  );

  assert.deepEqual(messages.map((message) => message.id), ['broad-1', 'broad-2', 'broad-3']);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].searchParams.get('maxResults'), '3');
});

test('fetches Gmail message details with bounded concurrency', async () => {
  let active = 0;
  let maxActive = 0;
  const fetchImpl = async (url) => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    await new Promise((resolve) => setTimeout(resolve, 5));
    active -= 1;
    return {
      ok: true,
      async json() {
        return { id: new URL(url).pathname.split('/').at(-1) };
      }
    };
  };

  const messages = await getGmailMessages(
    'token',
    [{ id: '1' }, { id: '2' }, { id: '3' }, { id: '4' }, { id: '5' }],
    { concurrency: 2, fetchImpl }
  );

  assert.equal(messages.length, 5);
  assert.equal(maxActive, 2);
});

test('retries transient Gmail concurrent request errors', async () => {
  let attempts = 0;
  const fetchImpl = async () => {
    attempts += 1;
    if (attempts === 1) {
      return {
        ok: false,
        status: 429,
        async json() {
          return { error: { message: 'Too many concurrent requests for user.' } };
        }
      };
    }
    return {
      ok: true,
      async json() {
        return { id: 'gmail-1' };
      }
    };
  };

  const message = await getGmailMessage('token', 'gmail-1', fetchImpl, { baseDelayMs: 0 });

  assert.equal(message.id, 'gmail-1');
  assert.equal(attempts, 2);
});
