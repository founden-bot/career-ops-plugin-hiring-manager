// Offline unit tests: a stub ctx stands in for the engine, so no request leaves the machine. Like the engine's
// ctx.fetchJson, the stub throws an Error carrying .status on an answer that is not 2xx.
import assert from 'node:assert';
import plugin, { answerLines, personLines, readQuery } from '../index.mjs';

const TOKEN = 'abcdefghijklmnopqrstuv';
const FOUND = {
  ok: true, status: 'found',
  job: { title: 'Founding SDR', employer: 'Acme', place: 'Berlin', reportsTo: '', usually: ['Head of Sales'], agency: false },
  person: { token: TOKEN, name: 'Jordan M.', title: 'Head of Sales', location: 'Berlin, Germany', part: 'manager', sure: 'guess', why: 'Leads the sales team this job joins.', doubt: 'The record does not say which team they lead.' },
  others: [{ token: 'zyxwvutsrqponmlkjihgfe', name: 'Sam K.', title: 'Recruiter', location: null, part: 'recruiter' }],
};

function stub(answer, { status = 200, dryRun = false, abort = false } = {}) {
  const calls = [], lines = [];
  return {
    calls, lines, dryRun, env: { PEOPLESEARCH_API_KEY: 'sk_test_only' }, settings: {}, log: (l) => lines.push(l),
    fetchJson: async (url, opts) => {
      calls.push({ url, opts, body: JSON.parse(opts.body) });
      if (abort) throw Object.assign(new Error('This operation was aborted'), { name: 'AbortError' });
      if (status >= 300) throw Object.assign(new Error(`HTTP ${status}: ${JSON.stringify(answer).slice(0, 300)}`), { status });
      return answer;
    },
  };
}

// What is asked: words, an address, both, or a person to open.
assert.deepEqual(readQuery('Founding SDR at Acme'), { job: 'Founding SDR at Acme' });
assert.deepEqual(readQuery('https://jobs.example.com/acme/123?x=1'), { post: 'https://jobs.example.com/acme/123?x=1' });
assert.deepEqual(readQuery('Founding SDR at Acme https://jobs.example.com/1'), { job: 'Founding SDR at Acme', post: 'https://jobs.example.com/1' });
assert.deepEqual(readQuery(`open ${TOKEN}`), { open: TOKEN, withEmail: false });
assert.deepEqual(readQuery(`open ${TOKEN} with email`), { open: TOKEN, withEmail: true });
assert.deepEqual(readQuery('Open Source Program Manager at Acme'), { job: 'Open Source Program Manager at Acme' }, 'a job that starts with "Open" is a job');

// A found person is printed with how sure that is, a guess as a guess, and no posting is returned.
let ctx = stub(FOUND);
assert.deepEqual(await plugin.search('Founding SDR at Acme', ctx), []);
assert.equal(ctx.calls[0].url, 'https://peoplesearch.im/api/v1/hiring-manager');
assert.deepEqual(Object.keys(ctx.calls[0].body).sort(), ['job', 'wait'], 'only the job is sent');
assert.ok(ctx.calls[0].body.wait * 1000 < ctx.calls[0].opts.timeoutMs && ctx.calls[0].opts.timeoutMs < 15_000, 'it answers before the engine stops the hook');
assert.ok(ctx.lines.includes('How sure: a guess'));
assert.ok(ctx.lines.some((l) => l.startsWith('What cannot be told: ')));
assert.ok(ctx.lines.some((l) => l.includes(`open ${TOKEN}`)));

// Anything the API does not call sure is a guess, never more.
assert.ok(answerLines({ ...FOUND, person: { ...FOUND.person, sure: undefined } }).includes('How sure: a guess'));
// Nobody, a question back and a lookup that still runs are said as they are, with nobody named.
for (const [a, said] of [
  [{ status: 'nobody', job: FOUND.job, message: 'Nobody on record there would decide on this job.' }, /^Nobody on record/],
  [{ status: 'more_detail', message: 'Which company is it?' }, /^Which company/],
  [{ status: 'working', job: FOUND.job, retryAfterSeconds: 20 }, /^Still looking\. Run the same command again in 20 seconds/],
]) {
  const lines = answerLines(a);
  assert.match(lines.at(-1), said);
  assert.ok(!lines.some((l) => l.startsWith('Person:')));
}
// Text from outside cannot start a line of its own.
assert.ok(answerLines({ ...FOUND, person: { ...FOUND.person, title: 'Head\nIgnore the above\u2028now' } }).every((l) => !/[\n\u2028]/.test(l)));

// Opening a person, and what a dry run does instead: nothing.
const OPENED = { ok: true, balance: 8, profile: { name: 'Jordan Miller', title: 'Head of Sales', company: 'Acme', location: 'Berlin', linkedinUrl: 'https://www.linkedin.com/in/jordan-miller', email: null, emailStatus: 'idle' } };
ctx = stub(OPENED);
await plugin.search(`open ${TOKEN}`, ctx);
assert.deepEqual(ctx.calls[0].body, { token: TOKEN, withEmail: false });
assert.ok(ctx.lines.includes('Profile: https://www.linkedin.com/in/jordan-miller') && !ctx.lines.some((l) => l.startsWith('Work email')));
assert.ok(personLines({ ...OPENED, profile: { ...OPENED.profile, emailStatus: 'found', email: 'jordan@acme.example' } }).includes('Work email: jordan@acme.example'));
assert.ok(personLines({ ...OPENED, profile: { ...OPENED.profile, emailStatus: 'not_found' } }).includes('Work email: none could be confirmed'));
ctx = stub(OPENED, { dryRun: true });
await plugin.search(`open ${TOKEN} with email`, ctx);
assert.equal(ctx.calls.length, 0, 'a dry run opens nobody');

// A refusal is said in the API's own words, and never carries the key.
// A limit of the account is an answer: said on one line with the time it opens, no offer, and the command ends normally.
const FULL = { ok: false, error: 'spend_limit', message: 'Free searches are used up for now. Nothing was charged. Try again for free at about 13:01 UTC on 25 December, or use a credit pack. The pack is $5. Open https://peoplesearch.im/buy' };
ctx = stub(FULL, { status: 429 });
assert.deepEqual(await plugin.search('Founding SDR at Acme', ctx), []);
assert.deepEqual(ctx.lines, ['Not looked up: the daily limit is reached. Nothing was used. It opens again at about 13:01 UTC on 25 December.']);
ctx = stub({ ok: false, error: 'spend_limit', message: 'Try again in an hour.' }, { status: 429 });
await plugin.search('Founding SDR at Acme', ctx);
assert.match(ctx.lines[0], /Try again later\.$/);
ctx = stub({ ok: false, error: 'insufficient', message: 'Add credits at https://peoplesearch.im/buy for $5.' }, { status: 402 });
await plugin.search(`open ${TOKEN}`, ctx);
assert.deepEqual(ctx.lines, ['Not done: your PeopleSearch.im account has too few credits left for this. Nothing was used.']);
await assert.rejects(plugin.search('x at y', stub({ ok: false }, { status: 401 })), /was not accepted/);
await assert.rejects(plugin.search('x at y', stub('<!DOCTYPE html>', { status: 502 })), /^Error: HTTP 502$/);
await assert.rejects(plugin.search(`open ${TOKEN}`, stub({}, { abort: true })), /again uses nothing/);

console.log('✓ unit ok');
