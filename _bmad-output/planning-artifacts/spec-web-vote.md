# Secret vote on the web: specification and decisions

Written 2026-12-26. Status: draft, waiting for the decisions in section 12.

A small website, separate from the desktop app, on which the public votes in secret from their
phones. Three kinds of people use it: spectators vote, the admin pushes the questions and
watches everything, the MC sees the results.

How to use this document: sections 1 to 4 say what it does, 5 to 9 how, 10 how it is run.
Section 12 lists every choice with my recommendation; tick one box per line and tell me.

## 1. Scope

In scope: one show at a time, single-choice questions with 2 to 6 options, anonymous votes,
results for the MC, French wording for the public in the same sober style as the audience
screen ("Choix", not a winner).

Out of scope: accounts for spectators, nicknames, scores or rankings between spectators,
timers with points, images or sound in questions, several simultaneous shows, payment.

Depends on: the public having mobile data in the venue (your decision: the N300 stays reserved
for the lights). If the venue has no coverage, this feature does not work, and the noise vote
is the fallback. That risk cannot be designed away; it can be checked at each venue in one
minute with a phone.

## 2. The three roles

Spectator. Scans a QR code or types a short address and a code. Sees "waiting", then a question
with its options, taps one, sees "your choice is recorded". No name is asked, nothing is
installed.

Admin. Signs in. Prepares the questions before the show. During the show: opens the room, sees
how many phones are connected, pushes a question, sees votes arrive, closes it, decides when
the result is released. Can cancel a question, and close the room.

MC. Opens one link on a phone or tablet. Sees, large, the current question and, once the admin
closes the vote (or live, see decision W6), the result. Changes nothing.

## 3. Functional requirements

Room

- WR1. The admin creates a room; it gets a join code and a QR code. One open room at a time.
- WR2. A spectator joins with the code, or directly through the QR code's link.
- WR3. A room ends when the admin closes it, or by itself after a set time without activity.
  Its votes are deleted with it (see section 8).

Questions

- WR4. A question has a text and 2 to 6 options. Questions are written in advance and can be
  edited until pushed; one can also be written on the spot.
- WR5. A question goes: draft, open, closed, then optionally revealed. One question open at a
  time.
- WR6. Pushing a question shows it on every connected phone within 2 seconds on a normal
  mobile connection.

Voting

- WR7. One vote per phone per question. Whether it can be changed while the question is open
  is decision W5.
- WR8. A vote is acknowledged on the phone. A vote that could not be sent says so and offers
  to retry; it never looks recorded when it is not.
- WR9. A phone that joins, or comes back from sleep, while a question is open gets it at once.
- WR10. After closing, late votes are refused with a clear message.

Results

- WR11. The admin sees, live: phones connected, votes received per option.
- WR12. The MC sees the result as bars and the name of the choice, with the same rule as the
  audience screen: options too close to tell apart give "Le choix est partagé". What "too
  close" means for counted votes is decision W7.
- WR13. Spectators never see who voted what. Whether they see the result on their phone is
  decision W8.

Failure

- WR14. If the service is unreachable, each role sees a plain message and the page retries by
  itself. Nothing needs to be reloaded by hand.
- WR15. A restart of the service in the middle of a show loses no vote already acknowledged.

## 4. Screens

Spectator (French, one column, large type, works on a 320-pixel-wide phone):

- Join: « Entrez le code » and a field. Skipped when arriving by QR code.
- Waiting: « La question arrive ».
- Question: the text, one large button per option.
- Voted: « Votre choix est enregistré », with the option chosen.
- Closed: « Le vote est clos ». Then the result, or back to waiting.
- Problem: « Connexion perdue, nouvelle tentative… ».

Admin (English, like the app's operator screens; desktop first): sign-in; question list with
edit; the live room with the code, the QR code, the counters, and the buttons Push, Close,
Reveal, Cancel.

MC (French or English, decision W10; landscape tablet or phone): the current question, the
bars, the outcome in one line.

## 5. How it works

### 5.1 The idea that makes it robust

The server holds one small document, the room's public state: its phase, the open question and
its options, and a version number that goes up at every change. Every client only ever does two
things: get the current state, and be told when the version changes. A phone that was asleep, a
page that was reloaded and a phone that just arrived are then the same case: fetch the state,
draw it. No client depends on having seen every message.

### 5.2 Telling the phones: three ways

|                           | Polling                                                        | Server-sent events (SSE)                                                                 | WebSocket                                                 |
| ------------------------- | -------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| How                       | each phone asks "anything new since version N?" every 2 to 3 s | each phone keeps one HTTP response open; the server writes a line when something changes | a two-way socket                                          |
| Delay to see a question   | up to the polling interval                                     | well under a second                                                                      | well under a second                                       |
| On a poor mobile link     | each request stands alone; nothing to keep alive               | the browser reconnects by itself; needs a heartbeat and no buffering in the proxy        | reconnection is yours to write                            |
| Server load at 300 phones | about 100 to 150 small requests per second                     | 300 idle connections                                                                     | 300 idle connections                                      |
| Code                      | least                                                          | little                                                                                   | most; needed only if phones had to talk back in real time |

Votes go by an ordinary POST in all three. Recommendation, high confidence: SSE, with the
state fetch of 5.1 on every (re)connection. It is one-directional, which is all that is needed,
it is plain HTTP, and its reconnection is built into browsers. Polling is the fallback if a
venue's network turns out to mangle long responses; because of 5.1, switching is a few lines.

Two details that cost an evening when missed: a reverse proxy buffers responses by default and
must be told not to for the event stream, and an idle stream is cut by mobile networks after a
while, so the server sends a comment line every 20 seconds or so.

### 5.3 One vote per phone

On first visit the page receives a long random token, kept in the browser. A vote is stored
under (question, token), so sending it twice changes nothing: a retry after a lost answer is
harmless (WR8).

What this does not do, plainly: it does not stop a determined person from voting again from a
private window or a second browser. Stopping that needs identity (a phone number, a ticket
code), which costs friction and collects personal data. For a show, my opinion is that the
token is the right trade. If cheating ever becomes a real problem, a per-ticket code is the
next step, not an IP rule.

Why not "one vote per IP address": on mobile data, hundreds of phones share a handful of public
addresses. An IP rule would refuse honest spectators. For the same reason, rate limits by
address must be generous.

### 5.4 The join code is not a password

Its job is to keep out people who are not in the room, not to protect anything. Six digits,
with a limit on wrong tries per address, stop random visitors. The admin and MC pages are
protected separately and properly (section 8).

## 6. Data

```
room      code, status (open | closed), created_at, last_activity_at, state_version
question  id, room, position, text, options[2..6], status (draft | open | closed | revealed)
vote      question, token_hash, option_index, updated_at      primary key (question, token_hash)
```

Counts are computed from the votes when read; there is no counter to drift out of step.

## 7. Interface

Public

- `POST /api/join` with the code: sets the token, answers the room's public state.
- `GET /api/state`: the public state (phase, question, options, version, own vote if any).
- `GET /api/events`: the SSE stream; one event per change, carrying the new version.
- `POST /api/vote` with the question id and the option index.

Admin (signed in)

- Questions: list, create, edit, delete, reorder.
- Room: open, close; question: push, close, reveal, cancel.
- `GET /api/admin/events`: counters, live.

MC (bearer of the MC link)

- `GET /api/mc/state` and `GET /api/mc/events`.

Health

- `GET /healthz` for monitoring; `GET /metrics` if decision W13 keeps metrics.

## 8. Security and privacy

- HTTPS only. Without it, mobile browsers warn and some operators inject content.
- Admin: one account, password set at deployment, stored hashed; session cookie that scripts
  cannot read, sent only over HTTPS and only to this site; sign-in attempts limited. No default
  password, ever.
- MC: a link containing a long random secret, created with the room and dead with it. Read-only
  by construction: the MC routes have no write.
- Every write route checks who is asking; the admin routes are not merely hidden.
- Input: lengths capped, option index checked against the question, request size capped.
  Question text is always inserted as text, never as HTML.
- No third-party script, font or analytics. The typeface is served by the site itself.
- Rate limits: per token for votes, per address (generous) for joins and sign-ins.
- Personal data: none is asked. The token is random and stored hashed. Addresses are not
  written to the database; access logs keep them a short time for abuse handling, or not at
  all (decision W12). Votes are deleted with the room. Opinion: this keeps the service on the
  light side of data-protection rules, and a two-line notice on the join page saying so is
  good practice; I am not giving legal advice.
- The admin page shows counts, never tokens.

## 9. Quality targets

- 300 phones connected and voting within 30 seconds, on a small server, without errors. The
  real audience size is yours to tell me (question 2 below); 300 is my assumption for "small
  live events".
- Spectator page under 100 kB in total, usable on a slow 3G-like link: first screen in under
  3 seconds. This rules out a heavy front-end framework on the spectator side.
- Works on the current and previous major versions of Safari on iOS and Chrome on Android.
- Readable outdoors and by people with poor eyesight: large type, strong contrast, buttons at
  least 48 pixels high, no information carried by colour alone.
- Tested by: unit tests on the vote and result rules; an integration test of each route; an
  end-to-end test with three browsers (admin, MC, spectator); a load test simulating 300
  phones on a throttled network, run against the real server before the first show.

## 10. Building and running it

This is where most of the DevOps learning is, whatever language is chosen: packaging, a reverse
proxy with certificates, configuration and secrets, logs, health checks, backups, a deployment
you can repeat and undo, and a load test.

### 10.1 Language and framework

|                         | Node.js and TypeScript                                  | Go                                                    | Rust                             |
| ----------------------- | ------------------------------------------------------- | ----------------------------------------------------- | -------------------------------- |
| Fit with this project   | same language as the app; rules and types can be shared | new language                                          | already used for the sound meter |
| What ships              | the runtime plus your code, in a container              | one small static binary                               | one small static binary          |
| Effort for this service | lowest                                                  | low to moderate                                       | highest                          |
| What it teaches         | little that is new                                      | the language most infrastructure tools are written in | more Rust, async this time       |

Recommendation, medium confidence: Node.js (the current LTS line is 26) with TypeScript and a
small HTTP framework. The service is tiny in any language; I would spend the learning time on
section 10.3 rather than on a new language. The assumption is that DevOps practice, not a new
language, is what you want from this. If you want Go on your CV, this is a good-sized first
project for it, and I will teach it the same way.

Front end: three plain pages with a little TypeScript, no framework (recommended; meets the
page-weight target and has nothing to keep up to date), or React for the admin page only if
its editing screens grow.

### 10.2 Storage

|                           | In memory, with a file snapshot         | SQLite              | PostgreSQL                                  |
| ------------------------- | --------------------------------------- | ------------------- | ------------------------------------------- |
| Survives a restart (WR15) | only as well as the snapshot is written | yes                 | yes                                         |
| Operations                | nothing                                 | one file to back up | a second service to run, secure and back up |
| Enough for 300 phones     | yes                                     | yes                 | yes                                         |

Recommendation, high confidence: SQLite. One file, real transactions, trivial backup, and no
second service. PostgreSQL earns its cost when several servers share the data, which is not
this.

### 10.3 Hosting

I do not know what your server is, and the right answer depends on it (question 1 below).

- A machine you administer (a VPS or a home server with a public address): a container for the
  service, and a reverse proxy in front that obtains and renews the HTTPS certificate by
  itself. Deployment is a script: build the image, upload, restart, check `/healthz`, and go
  back to the previous image if the check fails. Recommended if this is what you have.
- Shared web hosting (PHP and MySQL, no long-running process): none of the above runs there.
  The service would have to be written in PHP with polling instead of SSE. Workable, less
  pleasant, and it changes decisions W1, W2 and W3.
- A home server without a public address: needs a tunnel or a relay; I would not put a show
  on a home connection.

Either way: a domain or sub-domain name, the secrets (admin password hash, cookie key) given
through the environment and never committed, a nightly copy of the database file, logs you can
read during a show, and an external check that tells you when the site is down.

About automation: you removed CI from the desktop app on purpose, so I am not proposing it
again there. For this service a deployment script run by hand is enough to start; a pipeline is
an option, not a requirement (decision W14).

### 10.4 Where the code lives

A separate repository (recommended: its own life cycle, its own deployment, nothing of the
desktop app's build is involved), or a folder of this one (simpler if types are shared).

## 11. Link with the desktop app

None is needed for a first version: the MC reads the result on a tablet and says it.

Two additions, each small, both later:

- The join screen on the audience window: the address, the code and a QR code, drawn by the
  desktop app from a room address typed or pasted by the operator.
- The result on the audience window: the desktop app reads the MC stream and shows it with the
  "Choix" screens that already exist (bars, « Votre choix », « Le choix est partagé »). This
  needs the show computer to have internet during the show; see the note on two networks in
  the lights specification, section 4.

## 12. Decisions

Tick one box per line. My recommendation is first and marked.

- **W1. Language** (10.1)
  - [ ] Node.js and TypeScript (recommended, medium confidence)
  - [ ] Go
  - [ ] Rust
  - [ ] PHP (only if the server is shared hosting)
- **W2. How phones are told** (5.2)
  - [ ] SSE, with a state fetch on every connection (recommended, high confidence)
  - [ ] Polling every 2 to 3 seconds
  - [ ] WebSocket
- **W3. Storage** (10.2)
  - [ ] SQLite (recommended, high confidence)
  - [ ] In memory with a snapshot file
  - [ ] PostgreSQL
- **W4. Join code**
  - [ ] 6 digits, plus a QR code that skips typing (recommended)
  - [ ] 4 digits (easier to say aloud, easier to guess)
  - [ ] QR code only, no typed code
- **W5. Changing one's vote while the question is open**
  - [ ] Allowed; the last choice counts (recommended: forgiving of slips of the finger, and the
        code is the same)
  - [ ] Not allowed; the first choice is final
- **W6. When the MC sees the counts**
  - [ ] Live, as votes arrive (recommended: the MC can comment and decide when to close)
  - [ ] Only once the admin closes the question
- **W7. When is a result "partagé"**
  - [ ] When the two leading options are within 5 percent of the votes cast, and always on an
        exact tie (recommended as a starting value; it is one setting)
  - [ ] Only on an exact tie
  - [ ] Never: the option with the most votes is the choice
- **W8. Do spectators see the result on their phone**
  - [ ] No; the result belongs to the stage (recommended: it keeps eyes on the MC)
  - [ ] Yes, once revealed by the admin
- **W9. Who releases the result**
  - [ ] The admin, with a Reveal button (recommended with W8 "yes"; unused with W8 "no")
  - [ ] It shows as soon as the question closes
- **W10. Language of the admin and MC pages**
  - [ ] Admin in English like the desktop app, MC in French (recommended)
  - [ ] Both in French
  - [ ] Both in English
- **W11. Front end**
  - [ ] Plain pages with a little TypeScript (recommended)
  - [ ] React for the admin page, plain pages for the others
- **W12. Addresses in access logs**
  - [ ] Kept 7 days, then deleted (recommended: enough to understand an abuse)
  - [ ] Not logged at all
- **W13. Monitoring**
  - [ ] A health check and readable logs (recommended to start)
  - [ ] Also a metrics endpoint and a dashboard (more to learn, more to run)
- **W14. Deployment**
  - [ ] A script run by hand, with a health check and a way back (recommended to start)
  - [ ] A pipeline that deploys on push
- **W15. Repository** (10.4)
  - [ ] Its own repository (recommended)
  - [ ] A folder of this one
- **W16. First version scope**
  - [ ] Everything in section 3, no link with the desktop app (recommended)
  - [ ] The above plus the join screen on the audience window
  - [ ] The above plus the result on the audience window

Questions only you can answer:

1. What is your server: a machine you administer (which system, how much memory), or shared
   hosting? Does it already serve other sites, and behind which web server?
2. How many spectators at most?
3. Do you have a domain name to use, and can you create a sub-domain?
4. Are the admin and the MC always two different people on two devices?

## 13. Order of work once decided

1. The rules as pure functions with tests: counting, the "partagé" rule, the question life
   cycle.
2. Storage and the public routes; the spectator page.
3. The admin routes and page; the MC page.
4. Hardening: limits, sign-in, headers.
5. Packaging and the first deployment; the load test against the real server.
6. A rehearsal with ten real phones on mobile data.

## 14. Sources and what is not verified

- Node.js release lines (26 is the LTS line at the end of 2026, 24 in maintenance):
  https://nodejs.org/en/about/previous-releases
- Verified by reasoning, not by test: the load figures of 5.2 (300 phones polling every 2 to
  3 seconds is 100 to 150 requests per second).
- Not verified: how each mobile operator treats long-lived responses in your venues; the
  behaviour of Safari on iOS with an event stream when the phone sleeps (the design of 5.1
  makes the answer unimportant, and the rehearsal of step 6 checks it); anything about your
  server.
- The 5 percent of decision W7 is a starting value I chose, not a measured threshold.
