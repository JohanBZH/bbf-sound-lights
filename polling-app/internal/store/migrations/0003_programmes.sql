-- Programmes: evenings prepared in advance. A programme is a template. Opening a room with it
-- copies its questions into the waiting list; the copies live their own life from then on, so
-- the history keeps what was really asked even when the programme is edited later.

CREATE TABLE programme (
    id               INTEGER PRIMARY KEY,
    -- NOCASE as for accounts: "Banquet" and "banquet" would be told apart by nobody.
    name             TEXT    NOT NULL UNIQUE COLLATE NOCASE,
    -- The audience limit the room will take.
    max_participants INTEGER NOT NULL,
    -- A JSON array of {"text": ..., "options": [...]}, in the order they will wait. The
    -- questions of a programme are always read and written together and never searched one by
    -- one: the reasoning that keeps a question's options in one column applies one level up.
    -- A table of their own would add a join and a position to keep in order, and bring nothing.
    questions        TEXT    NOT NULL,
    created_at       INTEGER NOT NULL,
    updated_at       INTEGER NOT NULL
) STRICT;
