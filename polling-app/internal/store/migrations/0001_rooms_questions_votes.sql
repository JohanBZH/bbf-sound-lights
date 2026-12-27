-- The show itself: rooms, the phones that joined, questions, votes.
-- Accounts and sessions come in a later migration.
--
-- Times are whole seconds since 1970 (UTC). A column that may be empty holds NULL.
--
-- STRICT makes SQLite refuse a value of the wrong type. Without it, SQLite stores the text
-- 'abc' in an INTEGER column without complaint.

CREATE TABLE room (
    id               INTEGER PRIMARY KEY,
    name             TEXT    NOT NULL,
    code             TEXT    NOT NULL,
    status           TEXT    NOT NULL CHECK (status IN ('open', 'closed')),
    max_participants INTEGER NOT NULL CHECK (max_participants > 0),
    -- Goes up at every change the phones must show (section 5.1 of the spec).
    state_version    INTEGER NOT NULL DEFAULT 1,
    created_at       INTEGER NOT NULL,
    last_activity_at INTEGER NOT NULL,
    closed_at        INTEGER
) STRICT;

-- "One open room at a time", held by the database itself. The index only contains the rows
-- whose status is 'open', and it is unique on a column that is the same for all of them: a
-- second open room cannot be inserted, whatever the Go code does.
CREATE UNIQUE INDEX one_open_room ON room (status) WHERE status = 'open';

-- A browser that joined a room. The token itself is never stored, only its SHA-256.
-- The primary key is what makes joining twice harmless, and what the audience limit counts.
CREATE TABLE participant (
    room       INTEGER NOT NULL REFERENCES room (id) ON DELETE CASCADE,
    token_hash TEXT    NOT NULL,
    joined_at  INTEGER NOT NULL,
    PRIMARY KEY (room, token_hash)
) STRICT, WITHOUT ROWID;

CREATE TABLE question (
    id         INTEGER PRIMARY KEY,
    text       TEXT    NOT NULL,
    -- A JSON array of 2 to 6 texts. Options are always read and written together with their
    -- question and never searched on their own, so a table of their own would add a join to
    -- every read and bring nothing.
    options    TEXT    NOT NULL,
    -- Order in the waiting list.
    position   INTEGER NOT NULL,
    status     TEXT    NOT NULL
               CHECK (status IN ('proposed', 'waiting', 'open', 'closed', 'cancelled', 'rejected')),
    -- Empty while the question waits; set when it is pushed.
    room       INTEGER REFERENCES room (id),
    created_at INTEGER NOT NULL,
    opened_at  INTEGER,
    closed_at  INTEGER,
    -- Written once, when the question is closed or cancelled: a JSON array of numbers, one per
    -- option. From then on the result does not depend on the vote table.
    counts     TEXT,
    -- Written once, when the question is closed: {"kind": "...", "leaders": [...]}.
    outcome    TEXT
) STRICT;

-- "One open question at a time", by the same means as for rooms.
CREATE UNIQUE INDEX one_open_question ON question (status) WHERE status = 'open';

-- One row per browser per question: the primary key is the rule "one vote per phone".
-- A changed vote overwrites the row; a vote sent twice changes nothing.
CREATE TABLE vote (
    question     INTEGER NOT NULL REFERENCES question (id) ON DELETE CASCADE,
    token_hash   TEXT    NOT NULL,
    option_index INTEGER NOT NULL CHECK (option_index >= 0),
    updated_at   INTEGER NOT NULL,
    PRIMARY KEY (question, token_hash)
) STRICT, WITHOUT ROWID;
