package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/vote"
)

// Question is a question as the database holds it: its content, where it stands, and, once it
// is over, its result.
type Question struct {
	ID       int64
	Text     string
	Options  []string
	Status   vote.Status
	Position int64         // order in the waiting list
	RoomID   int64         // 0 while the question waits; ids start at 1
	OpenedAt time.Time     // the zero time until pushed
	ClosedAt time.Time     // the zero time until closed or cancelled
	Counts   []int         // nil until closed or cancelled, then one count per option
	Outcome  *vote.Outcome // nil until closed. A pointer, because nil can say "none yet"
	// ProposedBy is the account that proposed the question, 0 when the admin wrote it.
	ProposedBy int64
}

const questionColumns = "id, text, options, position, status, room, opened_at, closed_at, counts, outcome, proposed_by"

func scanQuestion(row scanner) (Question, error) {
	var (
		q               Question
		options, status string
		room            sql.NullInt64
		proposer        sql.NullInt64
		opened, closed  sql.NullInt64
		counts, outcome sql.NullString
	)
	err := row.Scan(&q.ID, &q.Text, &options, &q.Position, &status,
		&room, &opened, &closed, &counts, &outcome, &proposer)
	if errors.Is(err, sql.ErrNoRows) {
		return Question{}, ErrNotFound
	}
	if err != nil {
		return Question{}, err
	}

	q.Status = vote.Status(status)
	q.RoomID = room.Int64 // 0 when the column is NULL
	q.ProposedBy = proposer.Int64
	if opened.Valid {
		q.OpenedAt = fromUnix(opened.Int64)
	}
	if closed.Valid {
		q.ClosedAt = fromUnix(closed.Int64)
	}
	if err := json.Unmarshal([]byte(options), &q.Options); err != nil {
		return Question{}, fmt.Errorf("question %d: read options: %w", q.ID, err)
	}
	if counts.Valid {
		if err := json.Unmarshal([]byte(counts.String), &q.Counts); err != nil {
			return Question{}, fmt.Errorf("question %d: read counts: %w", q.ID, err)
		}
	}
	if outcome.Valid {
		q.Outcome = new(vote.Outcome)
		if err := json.Unmarshal([]byte(outcome.String), q.Outcome); err != nil {
			return Question{}, fmt.Errorf("question %d: read outcome: %w", q.ID, err)
		}
	}
	return q, nil
}

func questionByID(ctx context.Context, q querier, id int64) (Question, error) {
	return scanQuestion(q.QueryRowContext(ctx,
		"SELECT "+questionColumns+" FROM question WHERE id = ?", id))
}

// toJSON writes v as JSON text. It returns a string and not bytes on purpose: the driver sends
// bytes as a BLOB, and a STRICT table refuses a BLOB in a TEXT column.
func toJSON(v any) (string, error) {
	b, err := json.Marshal(v)
	return string(b), err
}

// AddQuestion puts a question at the end of the waiting list. It takes a vote.Question, which
// by convention was built by vote.NewQuestion: checking the content is not the store's job.
func (s *Store) AddQuestion(ctx context.Context, content vote.Question) (Question, error) {
	options, err := toJSON(content.Options)
	if err != nil {
		return Question{}, err
	}

	var added Question
	err = s.tx(ctx, func(tx *sql.Tx) error {
		// The position is computed by the statement that inserts, so two questions added
		// together cannot both be given the same place.
		res, err := tx.ExecContext(ctx,
			`INSERT INTO question (text, options, position, status, created_at)
			 VALUES (?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM question), ?, ?)`,
			content.Text, options, string(vote.Waiting), s.Now().Unix())
		if err != nil {
			return fmt.Errorf("insert question: %w", err)
		}
		id, err := res.LastInsertId()
		if err != nil {
			return err
		}
		if added, err = questionByID(ctx, tx, id); err != nil {
			return err
		}
		return bumpStaff(ctx, tx)
	})
	return added, err
}

// Question returns one question, or ErrNotFound.
func (s *Store) Question(ctx context.Context, id int64) (Question, error) {
	return questionByID(ctx, s.db, id)
}

// OpenQuestion returns the question that is on the phones, or ErrNotFound when there is none.
func (s *Store) OpenQuestion(ctx context.Context) (Question, error) {
	return scanQuestion(s.db.QueryRowContext(ctx,
		"SELECT "+questionColumns+" FROM question WHERE status = 'open'"))
}

// WaitingList returns the questions that wait to be pushed, in order.
func (s *Store) WaitingList(ctx context.Context) ([]Question, error) {
	rows, err := s.db.QueryContext(ctx,
		"SELECT "+questionColumns+" FROM question WHERE status = ? ORDER BY position",
		string(vote.Waiting))
	if err != nil {
		return nil, fmt.Errorf("waiting list: %w", err)
	}
	// With a single connection, forgetting this line would not leak a little memory: it
	// would keep the connection busy and freeze the whole service.
	defer rows.Close()

	list := []Question{}
	for rows.Next() {
		q, err := scanQuestion(rows)
		if err != nil {
			return nil, err
		}
		list = append(list, q)
	}
	// Next returns false at the end of the list and also when reading fails. Only Err tells
	// the two apart.
	return list, rows.Err()
}

// PushQuestion sends a waiting question to the phones. It refuses with vote.ErrNotAllowed
// when the question is not waiting, vote.ErrRoomClosed when no room is open, and
// vote.ErrAnotherOpen when a question is already on the phones.
func (s *Store) PushQuestion(ctx context.Context, id int64) (Question, error) {
	var pushed Question
	err := s.tx(ctx, func(tx *sql.Tx) error {
		q, err := questionByID(ctx, tx, id)
		if err != nil {
			return err
		}
		next, err := vote.Next(q.Status, vote.Push)
		if err != nil {
			return err
		}

		// The store gathers the facts; the rule decides. "No room" is a fact here, not yet
		// a refusal, so that the order of the refusals stays written in one place.
		room, err := openRoom(ctx, tx)
		if err != nil && !errors.Is(err, ErrNoRoom) {
			return err
		}
		roomOpen := err == nil
		var anotherOpen bool
		err = tx.QueryRowContext(ctx,
			"SELECT EXISTS (SELECT 1 FROM question WHERE status = 'open')").Scan(&anotherOpen)
		if err != nil {
			return err
		}
		if err := vote.CheckPush(roomOpen, anotherOpen); err != nil {
			return err
		}

		_, err = tx.ExecContext(ctx,
			"UPDATE question SET status = ?, room = ?, opened_at = ? WHERE id = ?",
			string(next), room.ID, s.Now().Unix(), id)
		if err != nil {
			return fmt.Errorf("push question: %w", err)
		}
		if err := s.bump(ctx, tx, room.ID); err != nil {
			return err
		}
		pushed, err = questionByID(ctx, tx, id)
		return err
	})
	return pushed, err
}

// CloseQuestion ends the vote on the open question: its counts are frozen and its outcome is
// decided, all in one transaction. A vote that arrives during the close is either counted or
// refused; it cannot be acknowledged and then left out.
func (s *Store) CloseQuestion(ctx context.Context, id int64) (Question, error) {
	var closed Question
	err := s.tx(ctx, func(tx *sql.Tx) error {
		var err error
		closed, err = s.finish(ctx, tx, id, vote.Close)
		return err
	})
	return closed, err
}

// CancelQuestion withdraws the open question. Its counts are kept, no outcome is decided.
func (s *Store) CancelQuestion(ctx context.Context, id int64) (Question, error) {
	var cancelled Question
	err := s.tx(ctx, func(tx *sql.Tx) error {
		var err error
		cancelled, err = s.finish(ctx, tx, id, vote.Cancel)
		return err
	})
	return cancelled, err
}

// finish applies vote.Close or vote.Cancel to a question, inside the caller's transaction.
func (s *Store) finish(ctx context.Context, tx *sql.Tx, id int64, action vote.Action) (Question, error) {
	q, err := questionByID(ctx, tx, id)
	if err != nil {
		return Question{}, err
	}
	next, err := vote.Next(q.Status, action)
	if err != nil {
		return Question{}, err
	}

	counts, err := liveCounts(ctx, tx, id, len(q.Options))
	if err != nil {
		return Question{}, err
	}
	countsJSON, err := toJSON(counts)
	if err != nil {
		return Question{}, err
	}
	// An `any` that holds nil is sent to the database as NULL.
	var outcomeJSON any
	if next == vote.Closed {
		if outcomeJSON, err = toJSON(vote.Decide(counts)); err != nil {
			return Question{}, err
		}
	}

	_, err = tx.ExecContext(ctx,
		"UPDATE question SET status = ?, closed_at = ?, counts = ?, outcome = ? WHERE id = ?",
		string(next), s.Now().Unix(), countsJSON, outcomeJSON, id)
	if err != nil {
		return Question{}, fmt.Errorf("%s question: %w", action, err)
	}
	if err := s.bump(ctx, tx, q.RoomID); err != nil {
		return Question{}, err
	}
	return questionByID(ctx, tx, id)
}

// Counts returns the votes per option: counted from the votes while the question is open, read
// from the question once it is over.
func (s *Store) Counts(ctx context.Context, id int64) ([]int, error) {
	var counts []int
	err := s.tx(ctx, func(tx *sql.Tx) error {
		q, err := questionByID(ctx, tx, id)
		if err != nil {
			return err
		}
		if q.Counts != nil {
			counts = q.Counts
			return nil
		}
		counts, err = liveCounts(ctx, tx, id, len(q.Options))
		return err
	})
	return counts, err
}

// liveCounts counts the votes of a question, one figure per option. There is no stored counter
// to keep in step with the votes: the votes are the only truth while the question is open.
func liveCounts(ctx context.Context, q querier, id int64, options int) ([]int, error) {
	rows, err := q.QueryContext(ctx,
		"SELECT option_index, COUNT(*) FROM vote WHERE question = ? GROUP BY option_index", id)
	if err != nil {
		return nil, fmt.Errorf("count votes: %w", err)
	}
	defer rows.Close()

	// The query only returns the options that received a vote. Starting from a slice of
	// zeros gives the others their 0.
	counts := make([]int, options)
	for rows.Next() {
		var index, n int
		if err := rows.Scan(&index, &n); err != nil {
			return nil, err
		}
		if index < options {
			counts[index] = n
		}
	}
	return counts, rows.Err()
}
