import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { mountNameVote } from '../assets/name-vote/ballot.js';
import { validateNameVote } from '../server/utils/name-vote.mjs';
import { summarizeVotes } from '../scripts/summarize-name-votes.mjs';

const definition = JSON.parse(readFileSync(new URL('../assets/name-vote/ballot.json', import.meta.url)));
const html = readFileSync(new URL('../assets/name-vote/content.html', import.meta.url), 'utf8');
const [first, second] = definition.companions[0].names;
const rejected = (status, reason) => Response.json({ error: true, statusCode: status, data: reason && { reason } }, { status });
const accepted = ballot => Response.json({ accepted: true, receipt: ballot.submissionId }, { status: 201 });

// Exercise the mounted handlers without a browser or a real vote endpoint.
function client(t, post, token = () => Response.json({ token: 'test' })) {
  const storage = new Map();
  const requests = [];
  class Element {
    handlers = {};
    value = '';
    addEventListener(type, handler) { this.handlers[type] = handler; }
    append() {}
    replaceChildren() {}
    showModal() { this.open = true; }
    close() { this.open = false; }
  }
  const globals = {
    location: new URL('https://example.test/projects/a-new-adventure'),
    HTMLFormElement: Element, HTMLDialogElement: Element,
    document: { createElement: () => new Element() },
    sessionStorage: {
      setItem: (k, v) => storage.set(k, v), getItem: k => storage.get(k), removeItem: k => storage.delete(k),
    },
    fetch: async (url, options) => {
      if (url.pathname === '/api/name-vote-token') return token();
      const ballot = JSON.parse(options.body);
      requests.push(ballot);
      return post(ballot, requests.length);
    },
  };
  for (const [name, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original);
      else delete globalThis[name];
    });
  }
  function mount({ endpoint = '/api/name-vote', names = [first, second] } = {}) {
    const elements = Object.fromEntries(Array.from(html.matchAll(/ id="([^"]+)"/g), m => ['#' + m[1], new Element()]));
    const form = elements['#naming-form'];
    const choices = names.map(value => ({ name: definition.companions[0].id, value, checked: false }));
    form.dataset = { campaign: definition.id, voteEndpoint: endpoint };
    form.querySelector = key => elements[key];
    form.querySelectorAll = key => key === 'fieldset' ? [] : choices;
    const unmount = mountNameVote(form);
    const submit = elements['#submit-ballot'];
    return {
      choices, submit, unmount, storage, requests, remount: mount,
      suggestion: elements['#suggestion'],
      status: elements['#ballot-status'], message: elements['#submission-message'], error: elements['#form-error'],
      review: () => form.handlers.submit({ preventDefault() {} }),
      send: () => submit.handlers.click(),
      close: () => elements['#close-review'].handlers.click(),
      choose(index) {
        choices.forEach((box, i) => { box.checked = i === index; });
        form.handlers.input();
      },
    };
  }
  const page = mount();
  page.choose(0);
  page.review();
  return page;
}

test('closing review while sending keeps choices locked and prevents a second POST', async t => {
  let finish;
  const response = new Promise(resolve => { finish = resolve; });
  const page = client(t, async ballot => { await response; return accepted(ballot); });
  const sending = page.send();
  page.close();
  assert.ok(page.choices.every(box => box.disabled));
  assert.equal(page.suggestion.disabled, true);
  page.choose(1); // even a synthetic input event should not change the snapshot
  await page.send();
  finish();
  await sending;
  assert.equal(page.requests.length, 1);
  assert.equal(page.choices[0].checked, true);
  assert.equal(page.storage.size, 0);
  assert.equal(page.submit.textContent, 'Ballot received');
});

test('lost reply, reload and rate-limited retry preserve one identical, countable ballot', async t => {
  const rows = [];
  const page = client(t, (ballot, attempt) => {
    if (attempt === 2) return new Response(null, { status: 429 });
    rows.push(validateNameVote(ballot, definition));
    if (attempt === 1) throw new Error('lost response after append');
    return accepted(ballot);
  });
  page.suggestion.value = 'Example';
  await page.send();
  page.unmount();
  const restored = page.remount();
  assert.equal(restored.suggestion.value, 'Example');
  assert.equal(restored.choices[0].disabled, true);
  restored.review();
  await restored.send();
  assert.equal(restored.choices[0].disabled, true);
  restored.choose(1);
  await restored.send();
  assert.equal(restored.storage.size, 0);
  assert.deepEqual(restored.requests[2], restored.requests[0]);
  const result = summarizeVotes(rows, definition);
  assert.equal(result.uniqueBallots, 1);
  assert.equal(result.duplicateRows, 1);
  assert.deepEqual(result.issues, []);
});

test('a receipt for a different UUID cannot clear the pending ballot', async t => {
  const page = client(t, () => Response.json({ accepted: true, receipt: 'wrong' }));
  await page.send();
  assert.equal(page.storage.size, 1);
  assert.equal(page.submit.disabled, false);
  assert.equal(page.choices[0].disabled, true);
});

test('a first pre-write rejection permits editing, a confirmed vote gets a new ID on edit', async t => {
  const page = client(t, (ballot, attempt) => attempt === 1 ? new Response(null, { status: 429 }) : accepted(ballot));
  await page.send();
  assert.equal(page.choices[0].disabled, false);
  page.close();
  page.choose(1);
  page.review();
  await page.send();
  assert.deepEqual(Object.values(page.requests[1].choices), [[second]]);
  page.close();
  page.choose(0);
  page.review();
  await page.send();
  assert.notEqual(page.requests[1].submissionId, page.requests[2].submissionId);
});

// Each case below left the ballot locked with no way out except closing the tab.
const lost = () => { throw new Error('lost response'); };

test('voting closed on retry unlocks the ballot, and resending it later still counts once', async t => {
  const rows = [];
  let open = true;
  const page = client(t, (ballot, attempt) => {
    if (!open) return rejected(503, 'closed');
    rows.push(validateNameVote(ballot, definition));
    return attempt === 1 ? lost() : accepted(ballot);
  });
  await page.send();
  assert.equal(page.choices[0].disabled, true);
  open = false;
  await page.send();
  assert.equal(page.choices[0].disabled, false);
  assert.match(page.message.textContent, /^Voting was closed/);
  assert.equal(page.status.hidden, false);
  // The first try did reach the sheet, so an edited resend must not add a second vote.
  page.close();
  page.choose(1);
  open = true;
  page.review();
  await page.send();
  assert.equal(page.submit.textContent, 'Ballot received');
  assert.equal(page.storage.size, 0);
  assert.equal(new Set(page.requests.map(ballot => ballot.submissionId)).size, 1);
  const result = summarizeVotes(rows, definition);
  assert.equal(rows.length, 2);
  assert.equal(result.uniqueBallots, 1);
  assert.equal(result.summary.find(row => row[1] === first)[2], 1);
  assert.equal(result.summary.find(row => row[1] === second)[2], 0);
});

test('an unlocked ballot that never reached the sheet is not lost when it is edited and resent', async t => {
  const rows = [];
  const page = client(t, (ballot, attempt) => {
    if (attempt === 1) return lost();
    if (attempt === 2) return rejected(503, 'closed');
    rows.push(validateNameVote(ballot, definition));
    return accepted(ballot);
  });
  await page.send();
  await page.send();
  page.unmount();
  const restored = page.remount(); // the unlocked draft and its ID survive a reload
  assert.equal(restored.choices[0].checked, true);
  assert.equal(restored.choices[0].disabled, false);
  assert.match(restored.status.textContent, /^Voting was closed/);
  restored.choose(1);
  restored.review();
  await restored.send();
  assert.equal(restored.requests[2].submissionId, restored.requests[0].submissionId);
  const result = summarizeVotes(rows, definition);
  assert.equal(result.uniqueBallots, 1);
  assert.equal(result.summary.find(row => row[1] === second)[2], 1);
});

test('voting closed at the page stamp also unlocks a restored ballot', async t => {
  let open = true;
  const page = client(t, lost, () => open ? Response.json({ token: 'test' }) : rejected(503, 'closed'));
  await page.send();
  page.unmount();
  open = false;
  const restored = page.remount();
  assert.equal(restored.choices[0].disabled, true);
  restored.review();
  await restored.send();
  assert.equal(restored.requests.length, 1);
  assert.equal(restored.choices[0].disabled, false);
  assert.match(restored.message.textContent, /^Voting was closed/);
});

test('a page loaded while voting is closed does not lock an unconfirmed ballot', async t => {
  const page = client(t, lost);
  await page.send();
  page.unmount();
  const closed = page.remount({ endpoint: '' });
  assert.equal(closed.choices[0].checked, true);
  assert.equal(closed.choices[0].disabled, false);
  assert.match(closed.status.textContent, /^Voting was closed/);
});

test('a ballot the server no longer accepts unlocks on retry, but an old page stamp does not', async t => {
  const page = client(t, (ballot, attempt) => attempt === 1 ? lost() : rejected(400, attempt === 2 ? undefined : 'invalid'));
  await page.send();
  await page.send();
  assert.equal(page.choices[0].disabled, true);
  await page.send();
  assert.equal(page.choices[0].disabled, false);
  assert.match(page.message.textContent, /Reload this page/);
  page.unmount();
  const restored = page.remount();
  assert.equal(restored.choices[0].disabled, false);
  assert.doesNotMatch(restored.status.textContent, /Reload this page/);
});

test('a reload that drops a chosen name unlocks the ballot instead of trapping an empty one', async t => {
  const page = client(t, (ballot, attempt) => attempt === 1 ? lost() : accepted(ballot));
  await page.send();
  page.unmount();
  const restored = page.remount({ names: [second] });
  assert.equal(restored.choices[0].disabled, false);
  assert.match(restored.status.textContent, /^The ballot has changed/);
  restored.choose(0);
  restored.review();
  await restored.send();
  assert.equal(restored.submit.textContent, 'Ballot received');
  assert.equal(restored.requests[1].submissionId, restored.requests[0].submissionId);
});

test('retries that may still succeed keep the ballot locked', async t => {
  const replies = [lost, () => rejected(429), () => rejected(502), () => new Response('busy', { status: 503 })];
  const page = client(t, (ballot, attempt) => replies[attempt - 1]());
  for (const _ of replies) {
    await page.send();
    assert.equal(page.choices[0].disabled, true);
    assert.equal(page.submit.textContent, 'Retry this ballot');
  }
});
