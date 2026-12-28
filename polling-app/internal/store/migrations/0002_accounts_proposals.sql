-- Accounts for the admin and the MC, their sessions, who proposed a question, and a counter
-- that tells the staff pages when to redraw.

CREATE TABLE user (
    id            INTEGER PRIMARY KEY,
    -- NOCASE: "Johan" and "johan" are the same account, at sign-in and for uniqueness.
    name          TEXT    NOT NULL UNIQUE COLLATE NOCASE,
    role          TEXT    NOT NULL CHECK (role IN ('admin', 'mc')),
    -- The whole Argon2id record: parameters, salt and hash in one text (see internal/auth).
    password_hash TEXT    NOT NULL,
    created_at    INTEGER NOT NULL
) STRICT;

-- A signed-in browser or app. As for spectators, the token itself is never stored.
CREATE TABLE session (
    id           INTEGER PRIMARY KEY,
    token_hash   TEXT    NOT NULL UNIQUE,
    user         INTEGER NOT NULL REFERENCES user (id) ON DELETE CASCADE,
    -- What the admin reads in the list of devices: "iPad, Safari".
    label        TEXT    NOT NULL,
    remembered   INTEGER NOT NULL CHECK (remembered IN (0, 1)),
    created_at   INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL,
    expires_at   INTEGER NOT NULL
) STRICT;

CREATE INDEX session_user ON session (user);

-- Who proposed the question; empty for a question written by the admin. The first migration
-- is not edited to add this column: databases that already ran it would never get it.
ALTER TABLE question ADD COLUMN proposed_by INTEGER REFERENCES user (id);

-- One row, one number. It goes up at every change that the admin's or the MC's page shows and
-- the public's does not: a vote, a phone joining, a proposal, an edit of the waiting list. The
-- service watches it, as it watches the room's version for the phones.
CREATE TABLE staff_pulse (
    id      INTEGER PRIMARY KEY CHECK (id = 1),
    version INTEGER NOT NULL
) STRICT;

INSERT INTO staff_pulse (id, version) VALUES (1, 1);
