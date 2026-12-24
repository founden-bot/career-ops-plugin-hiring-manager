# career-ops-plugin-hiring-manager

A community plugin for [career-ops](https://github.com/career-ops-hq/career-ops).
You applied for a job and heard nothing. It names the one person at that employer
most likely hiring for it, says why, and says how sure that is.

Maintained by [PeopleSearch.im](https://peoplesearch.im), which runs the API this
plugin calls.

## What it does

```bash
node plugins.mjs run hiring-manager search "Founding SDR at Acme"
```

```
Job: Founding SDR at Acme, Berlin
A job like this usually reports to: Head of Sales
Person: Jordan M., Head of Sales, Berlin, Germany (would lead this job)
How sure: a guess
Why them: Leads the sales team this job joins.
What cannot be told: The record does not say which team they lead.
Full name and profile: search "open abcdefghijklmnopqrstuv"
```

- It reads the posting when you give its address, looks at who works there, and
  picks one person, with up to two to try after them.
- `How sure` is one of three: the posting names them, likely, or a guess. A
  guess is never shown as anything else.
- It returns no job postings, so the engine's closing line always reads
  `0 found, 0 new`. That line counts postings, not people.
- It writes no file and sends no message. Saving a contact and writing to
  somebody stay with career-ops and with you.

## How often it is right

We tested the first step, working out which title a job reports to, on 100 real
postings it had never seen, with the sentence that says it hidden. It names two:

| One of the two titles it named | Postings |
| --- | --- |
| Is the one in the posting | 54 |
| Close: a level off, or the same team under another name | 32 |
| Wrong | 14 |

About one hiring manager in four has no record it could find. It then says so, or
shows somebody else as a guess. Treat a guess as a question worth asking: "Are you
the right person to ask about this job?"

## What leaves your machine

One HTTPS request per command to `peoplesearch.im` (the only host in
`allowedHosts`), carrying your key and either the words or address you typed, or
the token of the person to open. Nothing from your CV, tracker, pipeline or
profile is sent.

## Install

```bash
# Once it's in the career-ops registry:
node plugins.mjs add hiring-manager

# Before listing (install from this repo at a pinned commit):
node plugins.mjs add founden-bot/career-ops-plugin-hiring-manager --sha <40-hex-commit>

node plugins.mjs enable hiring-manager            # shows the capability card
node plugins.mjs enable hiring-manager --confirm  # grants it
```

Then put a key in your `.env`, made at <https://peoplesearch.im/developers>:

```
PEOPLESEARCH_API_KEY=
```

## Use

```bash
# By title and employer, with a place when the employer is a large one
node plugins.mjs run hiring-manager search "Data Analyst at Acme, London"

# By the address of the posting
node plugins.mjs run hiring-manager search "https://jobs.example.com/acme/123"

# That person's full name and LinkedIn profile, with or without a work email
node plugins.mjs run hiring-manager search "open abcdefghijklmnopqrstuv"
node plugins.mjs run hiring-manager search "open abcdefghijklmnopqrstuv with email"
```

A first lookup takes 20 to 40 seconds, longer than the engine lets a hook run. The
command then says `Still looking`; run it again after 20 seconds for the answer.

## What your account uses

Looking somebody up uses nothing. Opening a person uses 1 credit of your account,
or 2 with their work email, and the second comes back when no email can be
confirmed. A new account holds 10. Opening the same person again uses nothing.
Lookups on a new account share a daily limit; when it is reached the command says
when it opens again.

## Develop

No dependencies. Both test files run offline:

```bash
node test/smoke.mjs   # the career-ops plugin contract
node test/unit.mjs    # what is sent, what is printed, refusals
```

## License

MIT
