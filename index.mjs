// @ts-check
// hiring-manager: a career-ops plugin.
//
// One job you applied for in, the one person there most likely hiring for it out. It prints what it found and returns
// no postings, so nothing is ever added to the pipeline, and it writes no file: saving a contact or writing to somebody
// is career-ops' own step, with the candidate's yes.
//
// `search` is the hook that takes words, so both questions go through it:
//   search "<the posting's address>"  or  search "<title> at <company>"   who it probably is, without their full name
//   search "open <token>"             or  search "open <token> with email"   that person's name and profile
//
// The engine stops a hook after 15 seconds and a first lookup takes 20 to 40. The API therefore answers "working" within
// WAIT seconds and finishes on its side; the same command a little later prints the answer.

const API = 'https://peoplesearch.im/api/v1';
const WAIT = 9;
const TIMEOUT_MS = 13_500;
const OPEN = /^open\s+([\w-]{22,})(\s+with\s+(?:their\s+)?(?:work\s+)?e-?mail)?$/i;

const HOW_SURE = {
  named: 'the posting names them',
  likely: 'likely, not certain',
  guess: 'a guess',
};
const PART = { manager: 'would lead this job', above: 'a level above', recruiter: 'recruits there' };

/** Text from outside on one line: a name, a title or a reason can never start a line of its own. */
const clean = (v, max = 400) => String(v ?? '').replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/** What the API said when it refused: the guarded fetch puts the first 300 characters of the answer in its error. */
function refusal(err) {
  const text = String(err?.message ?? err);
  const said = /"message":"((?:[^"\\]|\\.)*)/.exec(text)?.[1]?.replace(/\\(.)/g, '$1');
  if (err?.status === 401) return 'PEOPLESEARCH_API_KEY was not accepted. Make a new one at https://peoplesearch.im/developers and put it in .env.';
  // Anything else that answered (a page, a proxy) is only its status: its body is nothing to read out.
  if (!said) return clean(err?.status ? `HTTP ${err.status}` : text, 300);
  return clean(said, 300);
}

/** A limit of the account is an answer, not a crash: it is said on a line of its own and the command ends normally. The
 *  words are ours: what the API adds about buying more has no place in a career-ops run. */
class Limit extends Error {}
function limit(err) {
  if (err.status === 402) return 'Not done: your PeopleSearch.im account has too few credits left for this. Nothing was used.';
  const opens = /at about (\d{1,2}:\d{2} UTC on \d{1,2} [A-Z][a-z]+)/.exec(String(err.message))?.[1];
  return `Not looked up: the daily limit is reached. Nothing was used. ${opens ? `It opens again at about ${opens}.` : 'Try again later.'}`;
}

/** @param {any} ctx @param {string} path @param {object} body @param {string} late what to say when no answer came in time */
async function call(ctx, path, body, late) {
  try {
    return await ctx.fetchJson(`${API}/${path}`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${ctx.env.PEOPLESEARCH_API_KEY}`,
        'content-type': 'application/json',
        'user-agent': 'career-ops-plugin-hiring-manager/0.1.0',
      },
      body: JSON.stringify(body),
      timeoutMs: TIMEOUT_MS,
    });
  } catch (err) {
    if (err?.name === 'AbortError') throw new Error(late);
    throw err?.status === 429 || err?.status === 402 ? new Limit(limit(err)) : new Error(refusal(err));
  }
}

function jobLines(job) {
  if (!job) return [];
  const usually = (job.usually ?? []).map((t) => clean(t, 80)).filter(Boolean);
  return [
    `Job: ${clean(job.title, 160)} at ${clean(job.employer, 120)}${job.place ? `, ${clean(job.place, 120)}` : ''}`,
    ...(job.reportsTo ? [`The posting says it reports to: ${clean(job.reportsTo, 160)}`] : usually.length ? [`A job like this usually reports to: ${usually.join(' or ')}`] : []),
    ...(job.agency ? ['The employer named hires for a client, so the person who decides may work elsewhere.'] : []),
  ];
}

const personLine = (p) => `${clean(p.name, 80)}, ${clean(p.title, 160)}${p.location ? `, ${clean(p.location, 120)}` : ''}${PART[p.part] ? ` (${PART[p.part]})` : ''}`;

/** The answer as lines. Exported for the tests. */
export function answerLines(a) {
  const lines = jobLines(a.job);
  if (a.status === 'working') return [...lines, `Still looking. Run the same command again in ${Number(a.retryAfterSeconds) || 20} seconds.`];
  if (a.status !== 'found' || !a.person) return [...lines, clean(a.message) || 'Nobody was found for this job.'];
  const { person, others = [] } = a;
  return [
    ...lines,
    `Person: ${personLine(person)}`,
    `How sure: ${HOW_SURE[person.sure] ?? 'a guess'}`,
    ...(person.why ? [`Why them: ${clean(person.why)}`] : []),
    ...(person.doubt ? [`What cannot be told: ${clean(person.doubt)}`] : []),
    `Full name and profile: search "open ${clean(person.token, 200)}"`,
    ...others.slice(0, 2).map((o) => `Try after them: ${personLine(o)}. search "open ${clean(o.token, 200)}"`),
  ];
}

/** An opened person as lines. Exported for the tests. */
export function personLines(r) {
  const p = r.profile ?? {};
  const email = p.emailStatus === 'found' && p.email ? clean(p.email, 200)
    : p.emailStatus === 'searching' ? 'still being looked up: run the same command again in a minute'
    : p.emailStatus === 'unconfirmed' ? `${clean(p.email, 200)} accepts mail, but nothing shows that it is theirs`
    : p.emailStatus && p.emailStatus !== 'idle' ? 'none could be confirmed' : null;
  return [
    `Name: ${clean(p.name, 120)}`,
    `Title: ${clean(p.title, 160)}${p.company ? ` at ${clean(p.company, 120)}` : ''}`,
    ...(p.location ? [`Place: ${clean(p.location, 120)}`] : []),
    ...(p.linkedinUrl ? [`Profile: ${clean(p.linkedinUrl, 300)}`] : []),
    ...(email ? [`Work email: ${email}`] : []),
    ...(typeof r.balance === 'number' ? [`Credits left on your account: ${r.balance}`] : []),
  ];
}

/** The question as the API takes it: a person to open, or a job in words, by its posting's address, or both. Exported for
 *  the tests. */
export function readQuery(query) {
  const words = clean(query, 900);
  const open = OPEN.exec(words);
  if (open) return { open: open[1], withEmail: Boolean(open[2]) };
  const post = /https?:\/\/\S+/i.exec(words)?.[0] ?? '';
  const job = clean(words.replace(post, ' '), 260);
  return { ...(job ? { job } : {}), ...(post ? { post } : {}) };
}

/** @param {string} query @param {any} ctx */
async function run(query, ctx) {
  const asked = readQuery(query);
  if (asked.open) {
    if (ctx.dryRun) {
      ctx.log(`Would open one person${asked.withEmail ? ' and look up their work email' : ''} on your account (--dry-run: nothing opened).`);
      return;
    }
    const opened = await call(ctx, 'reveal', { token: asked.open, withEmail: asked.withEmail },
      'No answer in time. Run the same command again in a minute: opening the same person again uses nothing.');
    personLines(opened).forEach((line) => ctx.log(line));
    return;
  }
  const answer = await call(ctx, 'hiring-manager', { ...asked, wait: WAIT },
    'No answer in time. Run the same command again in 20 seconds.');
  answerLines(answer).forEach((line) => ctx.log(line));
}

export default {
  /** @param {string} query @param {any} ctx */
  async search(query, ctx) {
    try {
      await run(query, ctx);
    } catch (err) {
      if (!(err instanceof Limit)) throw err;
      ctx.log(err.message);
    }
    return [];
  },
};
