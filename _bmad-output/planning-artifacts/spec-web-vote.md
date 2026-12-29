# Secret vote on the web: specification

Written 2026-12-26, revised 2026-12-27 (fourth revision). Status: decided. Section 15 lists
four small questions that do not block the start.

A small web service on which the public votes in secret from their phones. Three kinds of
people use it: spectators vote, the admin pushes the questions and watches everything, the MC
sees the results and proposes questions.

Sections 1 to 4 say what it does, 5 to 10 how it is built, 11 to 14 how it is run. Where a
fact comes from a source, the source is in section 16. Where it is my inference or opinion, it
says so.

Three diagrams show the design; open them in a browser. They live in `docs/`, which git
ignores, with the JSON each one is built from:

- [Architecture](../../docs/web-vote-diagrams/architecture.html): the parts and who connects to whom.
- [One question, from proposal to result](../../docs/web-vote-diagrams/sequence.html): the messages.
- [Life of a question](../../docs/web-vote-diagrams/lifecycle.html): its states and who moves it.

## 0. What is settled

Decided by you on 2026-12-27:

|                             | Decision                                                                                                                                               |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Language                    | Go                                                                                                                                                     |
| Server                      | an old machine at home, reached today over SSH and WireGuard                                                                                           |
| Audience                    | 50 to 150 spectators at once                                                                                                                           |
| Domain                      | `missgameever.fun`, bought at Hostinger on 2026-12-27 (section 11.9)                                                                                   |
| Network for the public      | mobile data; the N300 stays reserved for the lights                                                                                                    |
| Result rule (W7)            | "ex æquo" only on an exact tie; a single vote decides                                                                                                  |
| Observability (W13)         | a small metrics dashboard; Scalar to document and try the endpoints                                                                                    |
| Packaging (W14)             | a Docker container                                                                                                                                     |
| History                     | questions and results are kept in the database                                                                                                         |
| Passwords                   | Argon2id, 12 characters minimum, of any kind                                                                                                           |
| MC                          | has an account; a phone or tablet can be remembered                                                                                                    |
| Proposals                   | the MC proposes questions and options; the admin accepts, edits, queues                                                                                |
| Audience limit              | an admin setting, 150 by default                                                                                                                       |
| Privacy notice              | a separate page behind a discreet link at the bottom of the spectator page                                                                             |
| Desktop app (W16)           | one backend; web pages for the public, the MC and the admin; an admin panel in the desktop app as a second client of the same interface (section 10.5) |
| Path to home (H)            | a Cloudflare Tunnel; the admin signs in through the same public door (section 11)                                                                      |
| Home machine                | Ubuntu 26, Docker already running on it                                                                                                                |
| Show computer               | always has internet during a show, so the desktop panel can be the main admin screen                                                                   |
| Per-phone votes (W18)       | deleted when the room closes; questions, counts and outcomes are kept                                                                                  |
| Contact on the privacy page | "See the MC after the show", shown in French                                                                                                           |

Settled from my recommendations. Each one is cheap to reverse; tell me which to overrule.

|     | Decision                                                                         | Why          |
| --- | -------------------------------------------------------------------------------- | ------------ |
| W2  | Phones are told by server-sent events, and fetch the state on every connection   | section 5.2  |
| W3  | SQLite, through a driver written in Go                                           | section 10.3 |
| W4  | Join by a 6-digit code, or by a QR code that skips typing                        | section 5.4  |
| W5  | A vote can be changed while the question is open; the last one counts            | section 5.3  |
| W6  | The MC sees the counts live                                                      |              |
| W8  | Spectators never see the result on their phone                                   |              |
| W10 | Admin pages in English like the desktop app, MC and spectator pages in French    |              |
| W11 | Plain pages with a little plain JavaScript, no build step                        | section 10.4 |
| W12 | The service records no address, neither in its database nor in its log           | section 8    |
| W15 | A folder of this repository, `polling-app/`                                      | section 10.1 |
| W17 | The admin interface is JSON from the first day, described by an OpenAPI document | section 10.5 |
| W19 | The web admin is built first, the desktop panel second                           | section 10.5 |

## 1. Scope

In scope: one show at a time, single-choice questions with 2 to 6 options, anonymous votes,
results for the MC, a history of past questions and results, French wording for the public in
the same sober style as the audience screen.

Out of scope: accounts for spectators, nicknames, scores or rankings between spectators,
timers with points, images or sound in questions, several simultaneous shows, payment.

Depends on two things outside the software. The public needs mobile data in the venue, which
can be checked at each venue in one minute with a phone. And the home machine and its internet
line must be up during the show (section 11). When either fails, the noise vote of the desktop
app is the fallback: the feature is lost for the evening, nothing else is.

## 2. The three roles

Spectator. Scans a QR code or types a short address and a code. Sees "waiting", then a question
with its options, taps one, sees "your choice is recorded". No name is asked, nothing is
installed.

Admin. Signs in with the admin account. Prepares the waiting list before the show, accepts or
rejects the MC's proposals. During the show: opens the room, sees how many phones are
connected, pushes a question, sees votes arrive, closes it. Manages the MC account, the
remembered devices and the audience limit. Works from the web page, and later from a panel of
the desktop app.

MC. Signs in once with the MC account on an Android phone or an iPad, which can then be
remembered. Sees, large, the current question, the counts as they arrive, and the outcome once
the question is closed. Can propose a question with its options at any time; cannot push,
close or edit anything else.

## 3. Functional requirements

Room

- WR1. The admin creates a room; it gets a join code and a QR code. One open room at a time.
- WR2. A spectator joins with the code, or directly through the QR code's link.
- WR3. A room ends when the admin closes it, or by itself after a set time without activity.
  Its per-phone votes are deleted then; its questions and their results stay (section 6).
- WR16. A room has a limit on the number of phones, set by the admin: 150 by default, between
  10 and 300, changeable while the room is open. A phone beyond the limit is told the room is
  full. A phone that already joined always gets back in.

Questions

- WR4. A question has a text of at most 200 characters and 2 to 6 options of at most 60
  characters each, all different.
- WR5. A question goes: proposed (by the MC) or written (by the admin), waiting list, open,
  closed. Side exits: rejected, cancelled. One question open at a time. The diagram "Life of a
  question" shows every transition.
- WR6. Pushing a question shows it on every connected phone within 2 seconds on a normal
  mobile connection.
- WR17. The MC proposes a question and its options. The admin is told at once, and can accept
  it as it is, accept it after editing the text or the options, or reject it. An accepted
  proposal joins the waiting list. The MC sees what became of each proposal.
- WR18. The waiting list is ordered; the admin can edit, reorder and delete its questions until
  they are pushed.

Voting

- WR7. One vote per phone per question. It can be changed while the question is open.
- WR8. A vote is acknowledged on the phone. A vote that could not be sent says so and offers
  to retry; it never looks recorded when it is not.
- WR9. A phone that joins, or comes back from sleep, while a question is open gets it at once.
- WR10. After closing, late votes are refused with a clear message.

Results

- WR11. The admin sees, live: phones connected, votes received per option.
- WR12. The MC sees the counts as bars, and once the question is closed the name of the choice
  that got the most votes. One vote of difference is enough. Only an exact tie between the
  leading options gives « Ex æquo », with the tied options named. No vote at all gives
  « Aucun vote ».
- WR13. Spectators never see who voted what, nor the counts, nor the outcome.
- WR19. Closed and cancelled questions stay in the database with their counts, their outcome
  and the date of the show. The admin can read this history.

Accounts

- WR20. Two roles with accounts: admin and MC. Passwords have at least 12 characters and are
  stored with Argon2id. There is no default password.
- WR21. On signing in, the MC's device can be remembered for 90 days. The admin sees the
  remembered devices and can forget any of them. Changing a password forgets all the devices of
  that account.
- WR24. The admin prepares programmes (a name, an audience limit, up to 30 questions in order),
  at most 50, and opens a room with one of them.

Operation

- WR22. The admin has a status page with live figures of the service (section 10.6).
- WR23. The interface is described by an OpenAPI document, shown and testable through a
  Scalar page reserved to the admin (section 10.6).

Failure

- WR14. If the service is unreachable, each role sees a plain message and the page retries by
  itself. Nothing needs to be reloaded by hand.
- WR15. A restart of the service in the middle of a show loses no vote already acknowledged.

## 4. Screens

Spectator (French, one column, large type, works on a 320-pixel-wide phone):

- Join: « Entrez le code » and a field. Skipped when arriving by QR code.
- Full: « La salle est complète ».
- Waiting: « La question arrive ».
- Question: the text, one large button per option.
- Voted: « Votre choix est enregistré », with the option chosen, which can still be changed.
- Closed: « Le vote est clos », then back to waiting.
- Problem: « Connexion perdue, nouvelle tentative… ».
- At the very bottom of every spectator screen, small and quiet: « Données personnelles »,
  a link to a separate page that says in a few lines what is and is not kept (section 8).

Admin (English, desktop first): sign-in; the waiting list with edit and reorder; the MC's
proposals with Accept, Edit and Reject; the live room with the code, the QR code, the counters
and the buttons Push, Close, Cancel; settings (audience limit, MC account, remembered devices);
history; status; the Scalar page.

MC (French, landscape tablet or phone): sign-in with « Se souvenir de cet appareil »; the
current question, the bars, the outcome in one line; a second tab « Proposer » with a form
(text, 2 to 6 options) and the list of their proposals with « en attente », « acceptée »,
« refusée ».

## 5. How it works

### 5.1 The idea that makes it robust

The server holds one small document, the room's public state: its phase, the open question and
its options, and a version number that goes up at every change. Every client only ever does two
things: get the current state, and be told when the version changes. A phone that was asleep, a
page that was reloaded and a phone that just arrived are then the same case: fetch the state,
draw it. No client depends on having seen every message.

### 5.2 Telling the phones

Three ways exist: each phone asking every few seconds (polling), each phone keeping one HTTP
response open on which the server writes a line when something changes (server-sent events,
SSE), or a two-way socket (WebSocket). Votes go by an ordinary POST in all three.

SSE is chosen, with high confidence: the flow is one-directional, it is plain HTTP, and browsers
reconnect by themselves. With 150 phones it means 150 idle connections, which is nothing for a
Go server (section 10.2). Polling stays as the fallback if a venue's network mangles long
responses; because of 5.1, switching is a few lines on the page.

How the service itself learns that the state changed: it looks. A small loop reads the room's
version from the database four times a second and announces any change to the open streams.
Whoever wrote the change (an admin request, a terminal command, a timer) reaches the phones
without having to remember to say so; the price is a delay of up to a quarter of a second. And
the stream is an accelerator, never a dependency: each page also asks for the state on a timer,
every 10 seconds while its stream works and every 3 while it does not.

Two details that cost an evening when missed. Anything between the phone and the service (a
reverse proxy, a tunnel) may hold a response back until it is complete, and must be told not to
for the event stream. Cloudflare's tunnel documents exactly that: it buffers unless the response
is declared as an event stream. And an idle stream gets cut: mobile networks do it, and
Cloudflare is reported to cut after about 100 seconds of silence. The server therefore writes a
comment line every 20 seconds.

### 5.3 One vote per phone

On first visit the page receives a long random token, kept in the browser. A vote is stored
under (question, token), so sending it twice changes nothing: a retry after a lost answer is
harmless (WR8), and a changed vote is the same write with another option.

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

### 5.5 The audience limit counts browsers, not people

The limit of WR16 is enforced when a phone joins: the service counts the tokens that joined
this room, inside the same transaction that adds the new one. A token is a browser. Someone who
joins again from a private window takes a second place, so a limit set exactly to the number of
seats will refuse the last honest spectators. Set it above the headcount. Its real use is to
keep the load inside what was tested: 300 is the ceiling because it is what the load test of
section 9 covers, and raising the ceiling means running that test again at the new figure.

## 6. Data

```
user         id, name, role (admin | mc), password_hash, created_at, disabled_at
session      id_hash, user, label, remembered, created_at, last_seen_at, expires_at
room         id, name, code, status (open | closed), max_participants,
             created_at, closed_at, last_activity_at, state_version
participant  room, token_hash, joined_at                    primary key (room, token_hash)
question     id, text, options[2..6], position, proposed_by,
             status (proposed | waiting | open | closed | cancelled | rejected),
             room, opened_at, closed_at, counts[], outcome
vote         question, token_hash, option_index, updated_at  primary key (question, token_hash)
programme    id, name, max_participants, questions[0..30], created_at, updated_at
```

A programme is an evening prepared in advance (decided 2026-12-28, kept on the server so that
both admin screens see the same list and the nightly copy covers it). It is a template: opening
a room with it copies its questions to the waiting list, and the copies live their own life.
Its questions sit in one column, as a question's options do, because they are always read and
written together; replacing a programme sends all of it, and the last save wins.

While a question is open its counts are computed from the votes when read; there is no counter
to drift out of step. Closing a question is one transaction: the status changes, the counts are
copied into the question, the outcome is computed from them. From then on the result does not
depend on the votes.

That is what allows W18: when the room closes, the `vote` and `participant` rows of that room
are deleted, and the questions keep their text, options, counts, outcome and dates. The reason
is privacy at no cost to you: the rows that could show that one phone voted A then B then A
across an evening are gone, and everything you asked to keep is still there.

A question waits without a room and receives its room when pushed. Asking a closed question
again copies it into the waiting list as a new question, so the first result is never
overwritten.

## 7. Interface

The full description lives in the OpenAPI document (section 10.6). In outline:

Public

- `POST /api/join` with the code: sets the token, answers the room's public state, or says the
  room is full.
- `GET /api/state`: the public state (phase, question, options, version, own vote if any).
- `GET /api/events`: the SSE stream; one event per change, carrying the new version.
- `POST /api/vote` with the question id and the option index.
- `GET /confidentialite`: the privacy page.

Sign-in, for both accounts

- `POST /api/session` with name, password and "remember"; `DELETE /api/session`; `GET /api/me`.
  The desktop app adds `"token": true` and receives the session in the answer instead of a
  cookie.

MC (signed in as MC, and as MC only)

- `GET /api/mc/state` and `GET /api/mc/events`.
- `GET /api/mc/proposals`, `POST /api/mc/proposals`.

Admin (signed in as admin)

- Waiting list: list, create, edit, delete, reorder. Proposals: accept (with optional edits),
  reject.
- Room: open, close, change the limit, the QR code as an image. Question: push, close, cancel,
  ask again (a copy goes back to the waiting list).
- `GET /api/admin/events`: counters and new proposals, live.
- Accounts: create or reset the MC account. Devices: list, forget.
- History: past rooms and their questions with results.
- Programmes: list, create, read, replace as a whole, delete. Opening a room with `programme`
  gives it the programme's name and limit and copies its questions to the waiting list, in one
  transaction.
- `GET /api/admin/metrics`: the figures of the status page.
- `GET /api/openapi.yaml` and `GET /api/docs`: the document and the Scalar page.

Health

- `GET /healthz`: answers 200 when the service can read its database. Used by the deployment
  script, by the container's own health check and by the check before a show.

## 8. Security and privacy

Passwords and sign-in

- Argon2id, the current recommended function for passwords: it is slow and needs a set amount
  of memory per attempt, which is what defeats guessing on graphics cards. OWASP's floor is
  19 MiB of memory, 2 passes, 1 thread. Starting values here: 64 MiB, 3 passes, 2 threads, to be
  measured on the home machine and adjusted so one check takes between 0.2 and 0.5 second. The
  parameters are stored inside each hash, so they can be raised later without resetting
  anything.
- Each check costs that memory, so sign-in is itself a way to exhaust the machine. The service
  runs at most two checks at once and queues the rest, and limits attempts per account and per
  address. It slows a guesser down but never locks the account: a lockout would let anyone keep
  the MC out by typing wrong passwords.
- 12 characters minimum, of any kind, with no rule on composition; length is what counts. A
  password of 12 digits only is weak, and the rule does not forbid it: use a phrase.
- The first admin account is created by a command run on the server, which asks for the
  password. The admin creates the MC account from the admin page.

Sessions and remembered devices

- Signing in creates a session: a long random identifier, stored hashed on the server, sent to
  the browser as a cookie that scripts cannot read, sent only over HTTPS and only to this site.
  A plain session lasts 12 hours. A remembered device lasts 90 days, extended when it is used
  (at most once an hour, to spare a write per request). Changing a password signs every device
  of that account out.
- A random identifier needs only a fast hash (SHA-256), unlike a password: it cannot be
  guessed, so there is nothing to slow down.
- The admin page lists the remembered devices with a label ("iPad, Safari"), the date of last
  use, and a button to forget each one. A lost tablet is handled there.
- What a remembered MC device can do if it falls into other hands: read live counts and send
  proposals. Not push, close or edit. That is why remembering is reasonable for the MC. An
  admin browser is never remembered: the service ignores the request, whatever page sends it.
  The desktop app is the exception, since its token is kept by the operating system and not
  by a browser (section 10.5).
- The two roles are separate, not ranked (decided 2026-12-28). The admin's session is refused
  on the MC's routes as the MC's is on the admin's, and the MC's page turns an admin away.
  Before that, the admin's password worked on the MC's page, where "remember this device" is
  offered: a tablet could end up holding an admin session for 90 days.
- The desktop app uses the same sessions, carried in a header instead of a cookie.

Requests

- HTTPS only. Without it, mobile browsers warn and some operators inject content.
- Every write route checks who is asking and with which role; the admin routes are not merely
  hidden. A request that arrives with the cookie from another site is refused: the cookie's
  same-site rule, plus a check of the page the request comes from. A request authenticated by
  the header does not need that check, since no other site can make a browser send that header.
- Input: lengths capped, option index checked against the question, request size capped.
  Question text, including what the MC proposes, is always inserted as text, never as HTML.
- No third-party script, font or analytics. The typeface and the Scalar page's script are
  served by the service itself.
- Rate limits, each a bucket that holds a few requests and refills at a steady pace: sign-in,
  10 then one per 30 s per address and 20 then one per 15 s per account; wrong join codes, 30
  then one per 10 s per address (right codes cost nothing, so a full house arriving through
  one operator's shared address is not slowed); votes, 20 then two per second per phone;
  proposals, 10 then one per 20 s per account. A refusal is a 429 with the time to wait. The
  figures are constants in `internal/httpapi/limits.go`. The limit per account has a price: a
  sustained attack from many addresses on the MC's name can delay the MC's own sign-in. A
  remembered device does not sign in again and is not affected.
- Behind a proxy or a tunnel the service sees the intermediary's address: the real one is read
  from the header named by `POLLING_CLIENT_ADDRESS`, and only because nothing else can reach
  the service. An IPv6 address is counted by its /64, the block one subscriber receives.
- Every answer carries a content security policy that allows scripts, styles and fonts from
  the service itself and nothing inline, plus the usual headers against framing and type
  guessing; over HTTPS, the header that tells browsers to refuse plain HTTP for a year.

Privacy

- No personal data is asked from spectators. The token is random and stored hashed. The
  service records no address: not in the database, and not in its request log, which holds the
  method, the path, the status and the duration. An address is used in memory only, to limit
  how often one source may try a code or a password. Per-phone votes are deleted when the room
  closes.
- The privacy page says this in a few lines, and names Cloudflare, the intermediary that
  carries the traffic and does see addresses, as any host would. Its contact line is
  configuration (`POLLING_CONTACT`); for this show: « Adressez-vous à la maîtresse de cérémonie
  après le spectacle ». Opinion: this keeps the service on
  the light side of data-protection rules; I am not giving legal advice.
- The admin and MC pages show counts, never tokens.

The machine

- The service runs in a container as an unprivileged user, on a read-only file system, with no
  Linux capability, and sees one directory: its database. The disk you share over WireGuard is
  never mounted into it.
- The service's Docker network is declared internal: it has no route out, neither to the
  internet nor to the other machines of your home network, and only `cloudflared` sits on it.
  Verified on the laptop.
- `cloudflared` needs the internet, and by default a container that has it can also reach the
  home network. A firewall rule on the host forbids that (`deploy/firewall.sh`). It is a
  second line: it matters only if `cloudflared` itself were taken over. Written, not tried on
  the server.

## 9. Quality targets

- 150 phones connected and voting within 30 seconds without errors; tested at 300, twice the
  need. Capacity is not the risk here, the home line is (section 11).
- Spectator page under 100 kB in total, usable on a slow link: first screen in under 3 seconds.
- Works on the current and previous major versions of Safari on iOS and iPadOS and Chrome on
  Android.
- Readable by people with poor eyesight: large type, strong contrast, buttons at least 48
  pixels high, no information carried by colour alone.
- Tested by: unit tests on the question life cycle, the tie rule and the limit; a test of each
  route against a real temporary database; a test that the routes and the OpenAPI document
  describe the same thing; the race detector on the whole suite; an end-to-end test with three
  browsers (admin, MC, spectator); a load test simulating 300 phones, run against the real
  server through the real path before the first show; a rehearsal with ten real phones.

## 10. Building it in Go

Go's current release is 1.27.5 (2026-12-04). The laptop has 1.26.8, from the distribution's
package; the module asks for 1.26 or later, and the container is built with the current release.

### 10.1 Layout

A folder of this repository, with its own module. The desktop app's tooling (TypeScript,
ESLint, Prettier, Vitest, the packager) must be told to ignore it, which is one line each.
Keeping both in one repository pays once the desktop panel exists: the interface document sits
next to its two users.

```
polling-app/
  go.mod
  api/openapi.yaml      the interface, written by hand, the contract with the desktop app
  cmd/server/main.go    reads the configuration, opens the database, starts and stops the server
  internal/vote/        the rules: question life cycle, counting, tie, limit. No I/O
  internal/store/       SQLite: schema, queries, transactions
  internal/auth/        Argon2id, sessions, remembered devices
  internal/hub/         tells every open event stream that the state changed
  internal/metrics/     counters in memory
  internal/httpapi/     routes, roles, limits, headers
  web/                  templates, stylesheet, the page scripts, Scalar; compiled into the binary
  deploy/               container file, Compose file, deployment script
  loadtest/             the 300 fake phones
```

The standard library is enough for the web part: since Go 1.22 its router matches a method and
a path with parameters (`POST /api/vote`, `GET /api/questions/{id}`), and it contains HTML
templates, structured logging and everything SSE needs. No web framework: fewer things to
learn at once, and what you learn is the language itself. Outside modules: the SQLite driver,
Argon2id (from the Go team's own extension library), a QR code generator.

### 10.2 What this project teaches in Go, in the order you will meet it

1. Packages, types, errors as values, table-driven tests: writing `internal/vote` first, with
   no network and no database.
2. `database/sql`, transactions, and tests against a real temporary database.
3. HTTP handlers, middleware as a function that wraps a handler, JSON in and out, the
   `httptest` package.
4. Goroutines and channels, on the one place that needs them: the hub. Each open event stream
   is a goroutine waiting on a channel; a change of state is a send to all of them. A phone
   that goes away cancels its request's context, and its goroutine must end. This is the core
   concurrency lesson, and the race detector (`go test -race`) checks your work.
5. A semaphore made of a channel, to run at most two password checks at once.
6. Graceful shutdown: on a stop signal, refuse new requests, finish the votes in flight, close
   the streams, close the database. This is what makes WR15 true.
7. `embed`: the pages are compiled into the binary, so what ships is one file.

Why 150 idle connections cost nothing: a goroutine starts with a few kilobytes of stack and
the runtime parks it without holding an operating-system thread. That is my understanding of
the runtime, and the load test verifies the consequence.

### 10.3 Storage

SQLite: one file, real transactions, trivial backup, no second service to run and secure.
PostgreSQL earns its cost when several servers share the data, which is not this.

Two drivers exist for Go. One wraps the original C library, which requires a C compiler at
build time (cgo). The other is the same library translated to Go: no C anywhere, so the binary
is fully static and the container image can be nearly empty. It is reported slower, between
10 % and 2 times depending on the workload. At 150 votes per question that difference is
invisible, so the Go one is chosen for the simpler build. Medium confidence; the switch is one
import line.

SQLite allows one writer at a time. The service opens it in write-ahead-log mode, sets a
timeout for a busy database, and uses a single connection for everything, reads included: Go
queues the callers itself and no request ever meets a locked database. Giving reads a pool of
their own is the next move if the load test of section 9 asks for it. A commit waits for the
disk to confirm the write (`synchronous = FULL`), which is what makes WR15 hold across a power
cut and costs one disk flush per vote; the same load test, run on the home machine, says
whether its disk keeps up.

The tables are created and changed by numbered migration files compiled into the binary and
applied at start, each in its own transaction; the file records how many were applied. A
deployed migration is never edited. A binary that meets a database newer than it knows refuses
to start.

### 10.4 Pages

Server-rendered pages and plain JavaScript: fetch the state, open the event stream, post. No
TypeScript, no bundler, no framework: with a Go server there is otherwise no JavaScript
toolchain in this service, and adding one for this little code is not worth its upkeep. The
stylesheet reuses the stone and the Cinzel typeface of the audience screen.

The admin page is the largest of the three. It stays plain on purpose, because the comfortable
admin screen will be the desktop panel (10.5).

### 10.5 The desktop app as a second client

Your question was the cost of rewriting if the admin ends up in the desktop app. The answer
depends on one choice made now, which is why W17 exists.

If the web admin were built as forms that the server renders, a desktop panel would later need
a second, parallel interface on the server: that is the rewrite. If the admin pages are instead
a client of a JSON interface from the first day, the desktop panel is a second client of the
same interface, and the server does not change. The structure you describe (one backend; web
pages for the public, the MC and the admin; admin in the desktop app too) is that second case,
and I agree with it.

What it then costs:

| Where       | Work                                                                                                                                                    |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Server      | accept a session in a header as well as in a cookie; designed in from the start                                                                         |
| Desktop app | a new feature of about the size of "Ambiance": a service in the main process (requests and the event stream), its bridge, a store slice, a panel, tests |
| Shared      | the TypeScript types of the desktop side are generated from `api/openapi.yaml`                                                                          |
| Built twice | the live room screen (list, Push, Close, counters) exists on the web and on the desktop                                                                 |

The web admin is not thrown away when the panel exists. It is the way to test the service
alone, the place for rare tasks (accounts, devices, history), and the fallback when the show
computer has no internet: the admin then runs the vote from a phone.

You confirmed that the show computer always has internet during a show, next to the N300 used
for the lights. The desktop panel can therefore be the main admin screen, and the web admin
from a phone stays the fallback for the evening when that connection fails.

Order (W19): the service and its web admin first, the desktop panel after. The panel needs the
interface to have stopped moving, and the web admin makes a show possible before the panel
exists. Building the panel first instead would save part of the admin page and remove the
fallback; I do not recommend it.

On the desktop side the session identifier is kept by the operating system's keychain through
Electron's `safeStorage`, never in a settings file, and the main process makes the requests,
as it does for everything that touches the network.

### 10.6 Metrics and interface documentation

Metrics. The service counts in memory, with atomic counters and a small ring of recent
durations: open streams by role, phones joined against the limit, votes in the last minute,
requests and errors in the last five minutes, the median and 95th percentile of the time to
record a vote, stream reconnections, the size of the database file, uptime, version, number of
goroutines, memory in use. `GET /api/admin/metrics` returns them as JSON and the status page
redraws every two seconds while it is shown. They reset when the service restarts, which is acceptable for
watching one show.

The usual industry answer is different: expose the same figures in the Prometheus format and
draw them with Grafana. It teaches more of what a DevOps role uses, and it adds two services to
an old machine for a dashboard read a few evenings a year. Recommendation: the small built-in
page now, as you asked; the Prometheus format later as an exercise, which is one more route and
changes nothing else.

Documentation. `api/openapi.yaml` is an OpenAPI 3.1 document written by hand: every route, its
parameters, its answers, who may call it. Scalar is a page that reads such a document and shows
it as a reference with a "try it" panel that sends real requests. It is one script and one line
of configuration. The script is copied into the service at a fixed version (1.89.0, in
`web/static/vendor/scalar`) and served by it, not loaded from a public address, to keep the
rule "no third-party script". It weighs 4.9 MB, about as much as the rest of the program; its
telemetry and assistant features are switched off, and in the browser check the page made no
request to another site. The page is reserved to the admin and is the only one whose content
policy allows inline styles, which Scalar needs.

Two cautions. A hand-written document drifts from the code unless something checks it: a test
compares the registered routes with the document and fails on any difference. And "try it" on
the real service during a show sends real pushes and real closes; try things on the copy that
runs on your laptop.

Writing the document before the handlers (rather than generating it from them) is a deliberate
choice: it is the contract the desktop app will be written against, and it makes you decide the
interface before the code.

## 11. Reaching a machine at home

### 11.1 The problem

Your machine sits behind your home router. The router has one public address and gives private
ones to the machines inside (network address translation). A connection from inside to outside
works; a connection from outside reaches the router, which drops it unless told where to send
it.

You chose B on 2026-12-27, with the admin signing in through the same public door as everyone
else. The comparison is kept below because it says what was accepted and what would make A the
better choice one day. You had used both before, so neither taught more than the other, and
the choice rested on risk and upkeep alone.

```
A  phone -> home router (ports 80, 443 forwarded) -> Caddy -> service        all at home

B  phone -> Cloudflare -> tunnel opened from home by cloudflared -> service
```

The two set aside: a rented front door with WireGuard, and everything on a rented server. They
cost 4 to 6 EUR a month. The second stays the way out if the home line disappoints, since the
container moves as it is.

### 11.2 What A changes at home, and its risks

Today your router forwards one port, for WireGuard. WireGuard does not answer a packet that is
not signed by a known key, so to anyone scanning, that port looks closed. Forwarding 80 and 443
is a different kind of opening: a web server answers everybody.

1. The machine becomes a public web server. Scanners find a new address within hours. As soon
   as the certificate is issued, the domain name is published in the public certificate logs,
   and the probing follows the name. What they reach is Caddy and, behind it, your service.
   Both are in memory-safe Go, which removes a whole class of flaws, not all of them.
2. That machine holds your disk. A flaw that gives code execution lands on the machine with
   your files, inside your home network. The isolation of section 8 is what stands between the
   two, and with A it is the only layer.
3. Your home address becomes public and tied to the show's name. It gives an approximate
   location, and it gives a target: anyone, a spectator included, can flood that address with a
   rented service for a few euros. Nothing absorbs it; the vote stops, and so does the internet
   of the household. The probability is low for a small show, and you have no defence if it
   happens (11.6).
4. It depends on your line having an address of its own. Your WireGuard suggests it does, if it
   reaches home directly. Some providers give a shared address with only a range of ports,
   where 80 and 443 are not yours; to check before buying anything.
5. If the address changes, the name must follow (dynamic DNS). A change during a show means the
   site is gone for the phones until the old answer expires from their resolvers. Rare, and
   possible.
6. You run the front door: Caddy to keep up to date, the router's forwarding to keep in place
   (a replaced or reset box loses it), logs full of probes to read past.

What A keeps for you: nobody else can read the traffic, nothing depends on a company, the
domain's name servers can be anywhere, and the path is one hop shorter.

### 11.3 What B gains, and what it costs

Gains over A, point by point:

1. Nothing is opened. `cloudflared` runs next to the service and dials out to Cloudflare; the
   router forwards no port for this. A scan of your address finds what it finds today.
2. Your home address is not published. The name points to Cloudflare.
3. A flood hits Cloudflare, whose business is to absorb it.
4. The kind of address your line has no longer matters: shared, changing, or a new box, the
   tunnel reconnects from inside. No dynamic DNS.
5. One part less to run. Cloudflare holds the certificate and ends the HTTPS connection, so
   Caddy is not needed; the Compose file is the service and `cloudflared`.
6. A second lock is available for the admin pages (Cloudflare Access), if ever wanted. Not
   needed to start.

Costs:

1. Cloudflare ends the HTTPS connection, so it can read everything: the votes, which carry no
   identity, and also the admin and MC passwords as they are typed. That is the real price.
2. The domain's DNS moves to Cloudflare. You do not have to buy the domain there: you buy it
   from any registrar and, at that registrar, replace the name servers by the two Cloudflare
   gives you. Every DNS record of that domain is then managed at Cloudflare, on the free plan.
   Keeping the DNS elsewhere and pointing a single name at Cloudflare exists, and is reserved
   to its Business plan. Simplest: a domain bought only for this service, which is the case
   of `missgameever.fun` (section 11.9).
3. One more dependency during a show: an incident at Cloudflare, or a problem with your
   account, stops the vote.
4. The event stream needs care: declared as an event stream so the tunnel does not hold it
   back, and the 20-second line so it is not cut. Both are already in the design, and the load
   test runs through the tunnel to prove it.
5. `cloudflared` is a second container to keep up to date, and its token is a secret to store
   like a password.

### 11.4 What neither changes

- The damage once someone runs code in the service is the same. In both cases the intruder is
  in the same container, with the same rights, the same view of your home network and the same
  way out to the internet. What limits the damage is section 8, not the path (11.7).
- The show depends on your home: the line, the power, the machine, with nobody there to restart
  anything. The failure is bounded (the noise vote replaces it) and can be detected before the
  doors open. It remains the weakest link of the design.
- Electricity: an old desktop left on all year draws, at an assumed 30 to 60 W idle, 260 to
  525 kWh, which at an assumed 0.25 EUR per kWh is 65 to 130 EUR a year. If the machine is on
  anyway for the disk, the extra cost is nil.

### 11.5 Decision: B

It was my recommendation, with fairly high confidence.

|                                    | A: forward ports            | B: Cloudflare Tunnel           |
| ---------------------------------- | --------------------------- | ------------------------------ |
| Answers strangers at home          | yes, on 80 and 443          | no                             |
| Home address public                | yes                         | no                             |
| A flood takes down                 | the vote and the home line  | nothing at home                |
| Needs an address of its own        | yes                         | no                             |
| Survives a new box or new address  | after reconfiguring         | by itself                      |
| Parts to run                       | service, Caddy, dynamic DNS | service, cloudflared           |
| Who else can read the traffic      | nobody                      | Cloudflare, passwords included |
| Depends on, besides home           | nothing                     | Cloudflare                     |
| Layers between a flaw and the disk | the container               | the container                  |
| Monthly cost                       | none                        | none                           |

The reasoning: learning is equal since you have done both, so what decides is that this machine
holds your files and sits in your home. B leaves the home network exactly as exposed as it is
today and removes three ways for a show to fail (address change, box reset, flood). Its price
is that a company can read votes that carry no identity, and two passwords.

What would reverse it: if you do not want any third party able to read the admin password, or
do not want a show to depend on Cloudflare. Then A is the honest choice, with the isolation of
section 8 treated as mandatory rather than prudent, and a check of your line first.

Whatever the choice, the service itself is identical: it listens on a local port and knows
nothing of how visitors arrive. Changing later is changing the Compose file.

### 11.6 A flood, without a third party

Two different attacks share the name.

The first fills the line. Packets are sent to your address faster than your line can carry
them. Nothing at home can help: when a packet reaches your router to be dropped, it has already
used the line. It can only be filtered before your line, by someone with more capacity than the
attacker: your internet provider, or a company whose business it is. So for this kind there is
no defence without a third party; I do not know whether your provider filters anything on a
home line.

The second exhausts the machine instead of the line: thousands of connections left open,
requests sent one byte at a time, or requests chosen because they are expensive (a sign-in
costs 64 MiB and half a second). This kind you handle alone, and the design already does most
of it: time limits on every request, a cap on connections and on requests per address, at most
two password checks at once, the audience limit on open streams, and the kernel's own
protection against half-open connections.

What exists between "alone" and "Cloudflare reads everything" is a third party that carries
the traffic without being able to read it:

- A small rented server that forwards the encrypted connection to your home through WireGuard
  without opening it. HTTPS still ends on your machine, your home address is not published, and
  some hosts include flood filtering in the price (OVH is known for it; I did not check the
  terms). This is the "rented front door" set aside in 11.1, 4 to 6 EUR a month.
- Tailscale Funnel does the same for free: its relays pass the encrypted connection and your
  machine ends HTTPS. But it only works with a name under Tailscale's own domain, not yours,
  and its traffic is subject to limits that Tailscale does not publish. I would not put 150
  phones on it without a test.

A sober reading of the risk: for a small show a flood is unlikely, and its cost is bounded, the
vote lost for the evening and the home connection down while it lasts. If you accept that, the
flood is not a reason to refuse A. The two stronger reasons are the published address and the
port that answers strangers.

### 11.7 Running code on the machine: likelihood and damage

Your question was whether an attack that gives execution would do more damage with A than
with B. Damage: no, practically the same. Likelihood of getting there: somewhat higher with A.

Damage. The intruder lands in the service's container either way. What they can then reach is
decided by section 8 (unprivileged user, read-only file system, no capability, the database as
only directory, no route to the home network), which is identical in both. The secrets within
reach are of the same weight: with A, Caddy's certificate key; with B, the tunnel's token, which
would let someone answer in your name until you revoke it.

Likelihood. With A two of your programs read whatever strangers send: Caddy, then the service.
Anyone can also talk to your address directly, without knowing the domain. With B the first
program to read a stranger's bytes is Cloudflare's, which rejects malformed traffic and some
known attack patterns before anything reaches home; only requests for your domain arrive, and
they arrive already parsed and re-emitted. That removes part of the attack surface, not all of
it: a flaw in your own handlers (a bad check of a role, a query built wrongly) is reached
exactly as easily through the tunnel. I cannot put a number on the difference.

What actually reduces the damage, in both cases, in increasing order of strength:

1. Section 8 as written, firewall rule included.
2. Running the containers under a user-namespace mapping or rootless Docker, so that "root in
   the container" is nobody on the host.
3. A virtual machine on the same computer for this service, with the disk never attached to
   it. A container shares the host's kernel; a virtual machine does not. Free, a few hundred
   megabytes of memory, and a real lesson in itself.
4. Another machine for the service, on its own network segment. The only option that takes the
   disk out of the picture entirely, and the only one that costs hardware: a small board
   computer with its power supply and storage is in the region of 60 to 100 EUR (from memory,
   not checked).

### 11.8 The admin over WireGuard: considered, not adopted

You declined this on 2026-12-27: the admin signs in through the public door, and Cloudflare can
therefore read the admin password as it is typed. That is the accepted price of B. The idea is
kept here because adding it later changes nothing else.

The idea: the admin never goes through the public door.

The service listens on two ports. The public one carries the spectator routes and the MC
routes and is the only one given to the tunnel or to Caddy. The private one carries the admin
routes, the status page and the Scalar page, and is bound to the WireGuard interface of the
machine: it does not exist for anyone who is not on your VPN. In Go this is two servers started
from the same program, a dozen lines.

Consequences:

- The admin password and every admin action never pass through Cloudflare. With B, Cloudflare
  then reads anonymous votes and the MC's password, whose account can only read counts and
  propose.
- The admin interface cannot be attacked from the internet at all, with A as with B. The most
  powerful routes are the least reachable.
- The admin's device needs WireGuard running: the show computer (which needs internet for the
  panel anyway) and a phone as the fallback. You already use it.
- The MC stays on the public door, so the tablet needs nothing installed.

The cost is that the admin path depends on your WireGuard reaching home, as your disk does
today, and that it is a second thing to check before a show.

### 11.9 The domain: `missgameever.fun`

Bought at Hostinger on 2026-12-27. Hostinger stays the registrar: it is where the domain is
renewed and where its name servers are declared. Everything else moves to Cloudflare.

The address of the service is the bare domain, `https://missgameever.fun`, for the three roles:
spectators at `/`, the MC at `/mc`, the admin at `/admin`. Decided on 2026-12-28. Names of
their own (`admin.missgameever.fun`, `mc.missgameever.fun`) were considered and not adopted:
the service accepts writes from one origin, and separating them means routing by host, a list
of allowed origins and one cookie per host. It would keep a flaw in the spectator page away
from the admin session, which makes it a reasonable later exercise, not a need.

The domain is configuration, never code. The service reads its public address from its
environment (for the link inside the QR code, the origin check of section 8 and the cookies),
so the same binary runs on `localhost` during development and in the tests.

To do once, before step 9 of section 15, in this order:

1. Create a Cloudflare account and add `missgameever.fun` to it, on the free plan. Cloudflare
   shows two name servers.
2. At Hostinger, if DNSSEC is switched on for the domain, switch it off first. Left on, it
   keeps pointing at Hostinger's keys and the domain stops resolving after the next step.
3. At Hostinger, replace the domain's name servers by the two from Cloudflare.
4. Wait until Cloudflare shows the domain as active: usually within the hour, up to a day or
   two.
5. At Cloudflare, remove the records imported from Hostinger that point to its parking page.
   The record for the service is created by the tunnel itself at step 9.
6. Optional and worth five minutes: the domain sends no mail, so say so with two TXT records
   (an SPF record `v=spf1 -all` on the domain and a DMARC record `v=DMARC1; p=reject` on
   `_dmarc`). Nobody can then send mail that passes for it.

Not checked: the exact names of these screens at Hostinger, and the renewal price of a `.fun`
domain, which is often several times the first year's. Look at it before the first renewal,
and switch automatic renewal on or set a reminder: a domain that lapses takes the service with
it.

## 12. Packaging and deployment

A Docker container, decided. The image is built in two stages: one compiles the binary, the
second is nearly empty and receives only that file, so the image is a few megabytes and
contains no shell for an intruder to use. The service runs as an unprivileged user on a
read-only file system (section 8); its database is the only writable directory, on a named
volume.

A Compose file describes the whole: the service and `cloudflared`. Only `cloudflared` can
reach the service; no port is published on the machine. The tunnel's routing rule is a file
of the repository (`deploy/cloudflared.yml`) rather than a setting in Cloudflare's dashboard:
it is versioned with the rest and can be checked without an account. The other way, a tunnel
created in the dashboard and run with a token, is fewer steps and works as well. If you ever move to A, `cloudflared` is
replaced by Caddy (current release 2.11.9), which obtains and renews the certificate by itself;
its documented behaviour is to pass an event stream through, reports of exceptions exist, so
its configuration would say so explicitly.

Deployment is one script run by hand from your laptop: build the image for the server's
processor, send it over SSH, copy the database file, start the new image, call `/healthz`,
and go back to the previous image if the check fails. The copy matters: a new version may
migrate the database at start, and the previous version refuses a database newer than itself
(section 10.3), so going back means putting the copy back too. Configuration and secrets (the tunnel's token, the path of the database) come
from the environment and are never committed. The variables are listed by `server help`; in
production `POLLING_PUBLIC_URL` is `https://missgameever.fun`, which also switches the cookies
to HTTPS only. The Compose file caps the size of the container's log. The first admin account is created once by a
command inside the container. A nightly copy of the database file is the backup; it now holds
the history as well as the waiting list.

The image holds one file, so the program carries its own tools: `server healthcheck` is what
Docker runs to ask whether the service is well, `server backup` copies the database while the
service runs, `server restore` puts a copy back. The files and the steps of a first
deployment are in `polling-app/deploy/README.md`, which also lists what was verified on the
laptop and what could not be.

A pipeline that builds and deploys on push is a natural later exercise for this service. It
does not bring back the CI you removed from the desktop app.

## 13. Running a show

Before the doors open, from a phone on mobile data, not on Wi-Fi:

1. Open the site: the join page loads over HTTPS without a warning.
2. Sign in as admin, open a room, scan the QR code with a second phone.
3. Push a test question, vote, see the count move on the MC's device, close it.
4. Close the test room and open the real one.

If step 1 fails, the cause is at home or on the way there (section 11.4), and the evening uses
the noise vote.

During the show the status page shows the number of open streams. A sudden drop to zero is the
service or the line going away; phones reconnect by themselves when it comes back, and no
acknowledged vote is lost.

## 14. Costs and later additions

### 14.1 Needed for a first working version

- The domain name, `missgameever.fun`: bought. Its renewal price is the only recurring cost
  of the service, and is not checked here (section 11.9).
- Nothing else: Cloudflare's tunnel is on its free plan (to confirm on the day you sign up).

### 14.2 Can wait

- The Prometheus format and Grafana; a deployment pipeline; an external monitor that alerts
  when the site is down.
- Passkeys for the MC and the admin: sign-in by fingerprint or face, which both an Android
  phone and an iPad support, and which cannot be phished. More code than a remembered session.
- The join screen (address, code, QR code) and the result on the audience window of the
  desktop app, with the "Choix" screens that already exist.

## 15. Order of work

Each step ends with something that runs and is tested.

1. Install Go; `internal/vote`: the life cycle, the tie rule and the limit as pure functions
   with table-driven tests.
2. `internal/store`: schema and queries, tested against a temporary database.
3. `api/openapi.yaml` for the public routes, then those routes and the spectator page, without
   live updates: join, state, vote.
4. The hub and the event stream; the race detector on the whole suite.
5. `internal/auth`: Argon2id, sessions, remembered devices; the admin interface and its page.
6. The MC page and the proposals.
7. Metrics and the status page; the Scalar page; the test that compares routes and document.
8. Hardening: limits, headers, sizes, graceful shutdown.
9. The container, the Compose file, the tunnel to `missgameever.fun`, the first deployment.
10. The load test through the real path, then a rehearsal with ten real phones on mobile data.
11. The admin panel in the desktop app.

State on 2026-12-28: steps 1 to 9 are done. The service answers at `https://missgameever.fun`
from the home server, behind the tunnel, with the firewall rules and the nightly copy in place.
Checked from one phone on mobile data: the event stream passes through Cloudflare. Not yet
tried on the server: a restart of the machine, a restore from a copy, a second deployment.

## 16. Sources and what is not verified

Read on 2026-12-27 unless noted. Prices are snapshots, not quotes.

- Go's current release, 1.27.5, from the project's own version file: https://go.dev/dl/
- Caddy's current release, 2.11.9: https://github.com/caddyserver/caddy/releases
- Caddy and event streams: https://caddyserver.com/docs/caddyfile/directives/reverse_proxy and
  a report of an exception, https://github.com/caddyserver/caddy/issues/6293
- Cloudflare Tunnel buffers a response unless it is declared as an event stream (Cloudflare's
  own troubleshooting page):
  https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/troubleshoot-tunnels/common-errors
- Cloudflare and idle streams (third-party accounts, which give 100 or 125 seconds):
  https://stackharbor.com/en/knowledge-base/cffix-websockets-sse-behind-cloudflare/ and
  https://smartscope.blog/en/Infrastructure/sse-timeout-mitigation-cloudflare-alb/
- Argon2id and its minimum settings: OWASP's password storage cheat sheet,
  https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html
- Safari and long-lived cookies: WebKit's notes say the 7-day limit applies to cookies written
  by scripts and advise setting sign-in cookies from the server, unreadable by scripts:
  https://webkit.org/blog/8613/intelligent-tracking-prevention-2-1/ ; later exceptions for
  responses that look third-party are described at
  https://snowplow.io/blog/tracking-cookies-length
- Scalar's plain HTML integration: https://scalar.com/products/api-references/integrations/html-js
  The copy in the repository is `dist/browser/standalone.js` of the npm package
  `@scalar/api-reference` 1.89.0, unchanged.
- `cloudflared` 2026.12.2, the current tag of its image on 2026-12-28:
  https://hub.docker.com/r/cloudflare/cloudflared/tags
- Cloudflare: a domain kept on other name servers needs a Business plan:
  https://developers.cloudflare.com/dns/zone-setups/partial-setup/
- Tailscale Funnel: the relays do not decrypt, names under its own domain only, unpublished
  limits: https://tailscale.com/docs/features/tailscale-funnel
- The SQLite driver written in Go, and its measured cost: https://pkg.go.dev/modernc.org/sqlite
  and https://github.com/cvilsmeier/go-sqlite-bench/blob/master/README.md

Not verified: that Cloudflare's free plan still includes tunnels on the day you sign up, and
its exact idle limit; the renewal price of the domain; your home line (address of its own or shared, how
stable); the idle power of your machine and your electricity price, both assumed in 11.4; that
a remembered session really lasts 90 days on your iPad (the sources say it should, since the
cookie is set by the server; sign in, wait more than a week, look); the behaviour of Safari with an event stream when
the device sleeps (the design of 5.1 makes the answer unimportant, and the rehearsal checks
it); how each mobile operator treats long responses in your venues; the Argon2id timings on
your machine (66 ms on the laptop with the starting values, which says nothing of the
server); everything that needs Cloudflare or the server, listed at the end of
`polling-app/deploy/README.md`.
