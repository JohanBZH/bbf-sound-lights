package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"slices"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/vote"
)

// ErrStaleOrder is returned when a new order for the waiting list does not name exactly the
// questions that are in it: someone else changed the list in the meantime.
var ErrStaleOrder = errors.New("the waiting list changed, reload it")

// UpdateQuestion replaces the text and options of a waiting question.
func (s *Store) UpdateQuestion(ctx context.Context, id int64, content vote.Question) (Question, error) {
	options, err := toJSON(content.Options)
	if err != nil {
		return Question{}, err
	}
	var updated Question
	err = s.tx(ctx, func(tx *sql.Tx) error {
		q, err := questionByID(ctx, tx, id)
		if err != nil {
			return err
		}
		if err := vote.CheckEdit(q.Status); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx,
			"UPDATE question SET text = ?, options = ? WHERE id = ?", content.Text, options, id); err != nil {
			return fmt.Errorf("update question: %w", err)
		}
		if updated, err = questionByID(ctx, tx, id); err != nil {
			return err
		}
		return bumpStaff(ctx, tx)
	})
	return updated, err
}

// DeleteQuestion removes a waiting question for good.
func (s *Store) DeleteQuestion(ctx context.Context, id int64) error {
	return s.tx(ctx, func(tx *sql.Tx) error {
		q, err := questionByID(ctx, tx, id)
		if err != nil {
			return err
		}
		if err := vote.CheckEdit(q.Status); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, "DELETE FROM question WHERE id = ?", id); err != nil {
			return fmt.Errorf("delete question: %w", err)
		}
		return bumpStaff(ctx, tx)
	})
}

// Reorder puts the waiting list in the order of ids, which must name every waiting question
// once. Checking that inside the transaction is what makes two admins dragging at the same
// time safe: the second one is told to reload instead of silently undoing the first.
func (s *Store) Reorder(ctx context.Context, ids []int64) error {
	return s.tx(ctx, func(tx *sql.Tx) error {
		rows, err := tx.QueryContext(ctx,
			"SELECT id FROM question WHERE status = ? ORDER BY id", string(vote.Waiting))
		if err != nil {
			return err
		}
		var current []int64
		for rows.Next() {
			var id int64
			if err := rows.Scan(&id); err != nil {
				rows.Close()
				return err
			}
			current = append(current, id)
		}
		// The rows must be closed before the next statement: there is one connection, and
		// it cannot run an UPDATE while it is still walking a SELECT.
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}

		// slices.Sorted would need Go's iterators; a sorted copy says the same thing.
		wanted := slices.Clone(ids)
		slices.Sort(wanted)
		if !slices.Equal(wanted, current) {
			return ErrStaleOrder
		}
		for place, id := range ids {
			if _, err := tx.ExecContext(ctx,
				"UPDATE question SET position = ? WHERE id = ?", place+1, id); err != nil {
				return fmt.Errorf("reorder: %w", err)
			}
		}
		return bumpStaff(ctx, tx)
	})
}

// AskAgain copies a closed or cancelled question to the end of the waiting list.
func (s *Store) AskAgain(ctx context.Context, id int64) (Question, error) {
	var copied Question
	err := s.tx(ctx, func(tx *sql.Tx) error {
		q, err := questionByID(ctx, tx, id)
		if err != nil {
			return err
		}
		if err := vote.CheckAgain(q.Status); err != nil {
			return err
		}
		newID, err := insertWaiting(ctx, tx, q.Text, q.Options, s.Now().Unix())
		if err != nil {
			return err
		}
		if copied, err = questionByID(ctx, tx, newID); err != nil {
			return err
		}
		return bumpStaff(ctx, tx)
	})
	return copied, err
}

func insertWaiting(ctx context.Context, q querier, text string, options []string, now int64) (int64, error) {
	encoded, err := toJSON(options)
	if err != nil {
		return 0, err
	}
	res, err := q.ExecContext(ctx,
		`INSERT INTO question (text, options, position, status, created_at)
		 VALUES (?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM question), ?, ?)`,
		text, encoded, string(vote.Waiting), now)
	if err != nil {
		return 0, fmt.Errorf("insert question: %w", err)
	}
	return res.LastInsertId()
}

// ---------- Proposals ----------

// Propose records a question proposed by the MC. It waits for the admin's decision and is not
// in the waiting list yet.
func (s *Store) Propose(ctx context.Context, userID int64, content vote.Question) (Question, error) {
	options, err := toJSON(content.Options)
	if err != nil {
		return Question{}, err
	}
	var proposed Question
	err = s.tx(ctx, func(tx *sql.Tx) error {
		res, err := tx.ExecContext(ctx,
			`INSERT INTO question (text, options, position, status, created_at, proposed_by)
			 VALUES (?, ?, 0, ?, ?, ?)`,
			content.Text, options, string(vote.Proposed), s.Now().Unix(), userID)
		if err != nil {
			return fmt.Errorf("insert proposal: %w", err)
		}
		id, err := res.LastInsertId()
		if err != nil {
			return err
		}
		if proposed, err = questionByID(ctx, tx, id); err != nil {
			return err
		}
		return bumpStaff(ctx, tx)
	})
	return proposed, err
}

// PendingProposals returns the proposals the admin has not decided on, oldest first.
func (s *Store) PendingProposals(ctx context.Context) ([]Question, error) {
	return s.questions(ctx,
		"SELECT "+questionColumns+" FROM question WHERE status = ? ORDER BY id", string(vote.Proposed))
}

// ProposalsBy returns what one account proposed, newest first, whatever became of it.
func (s *Store) ProposalsBy(ctx context.Context, userID int64) ([]Question, error) {
	return s.questions(ctx,
		"SELECT "+questionColumns+" FROM question WHERE proposed_by = ? ORDER BY id DESC LIMIT 50", userID)
}

// AcceptProposal moves a proposal to the end of the waiting list. When content is not nil the
// admin edited the proposal, and the edited text is what is kept.
func (s *Store) AcceptProposal(ctx context.Context, id int64, content *vote.Question) (Question, error) {
	var accepted Question
	err := s.tx(ctx, func(tx *sql.Tx) error {
		q, err := questionByID(ctx, tx, id)
		if err != nil {
			return err
		}
		next, err := vote.Next(q.Status, vote.Accept)
		if err != nil {
			return err
		}
		text, options := q.Text, q.Options
		if content != nil {
			text, options = content.Text, content.Options
		}
		encoded, err := toJSON(options)
		if err != nil {
			return err
		}
		_, err = tx.ExecContext(ctx,
			`UPDATE question
			 SET status = ?, text = ?, options = ?,
			     position = (SELECT COALESCE(MAX(position), 0) + 1 FROM question)
			 WHERE id = ?`, string(next), text, encoded, id)
		if err != nil {
			return fmt.Errorf("accept proposal: %w", err)
		}
		if accepted, err = questionByID(ctx, tx, id); err != nil {
			return err
		}
		return bumpStaff(ctx, tx)
	})
	return accepted, err
}

// RejectProposal refuses a proposal. It stays in the database so the MC sees what became of it.
func (s *Store) RejectProposal(ctx context.Context, id int64) error {
	return s.tx(ctx, func(tx *sql.Tx) error {
		q, err := questionByID(ctx, tx, id)
		if err != nil {
			return err
		}
		next, err := vote.Next(q.Status, vote.Reject)
		if err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx,
			"UPDATE question SET status = ? WHERE id = ?", string(next), id); err != nil {
			return fmt.Errorf("reject proposal: %w", err)
		}
		return bumpStaff(ctx, tx)
	})
}

// ---------- Results ----------

// LastResult returns the question most recently closed in a room, or ErrNotFound.
func (s *Store) LastResult(ctx context.Context, roomID int64) (Question, error) {
	return scanQuestion(s.db.QueryRowContext(ctx,
		"SELECT "+questionColumns+` FROM question
		 WHERE room = ? AND status = 'closed' ORDER BY closed_at DESC, id DESC LIMIT 1`, roomID))
}

// Show is one past room with the questions that were asked in it.
type Show struct {
	Room      Room
	Questions []Question
}

// History returns the last rooms, newest first, each with its closed and cancelled questions
// in the order they were asked.
func (s *Store) History(ctx context.Context) ([]Show, error) {
	shows := []Show{}
	err := s.tx(ctx, func(tx *sql.Tx) error {
		rows, err := tx.QueryContext(ctx,
			"SELECT "+roomColumns+" FROM room ORDER BY id DESC LIMIT 50")
		if err != nil {
			return err
		}
		for rows.Next() {
			room, err := scanRoom(rows)
			if err != nil {
				rows.Close()
				return err
			}
			shows = append(shows, Show{Room: room, Questions: []Question{}})
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		for i := range shows {
			shows[i].Questions, err = queryQuestions(ctx, tx,
				"SELECT "+questionColumns+` FROM question
				 WHERE room = ? AND status IN ('closed', 'cancelled') ORDER BY opened_at, id`,
				shows[i].Room.ID)
			if err != nil {
				return err
			}
		}
		return nil
	})
	return shows, err
}

func (s *Store) questions(ctx context.Context, query string, args ...any) ([]Question, error) {
	return queryQuestions(ctx, s.db, query, args...)
}

func queryQuestions(ctx context.Context, q querier, query string, args ...any) ([]Question, error) {
	rows, err := q.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []Question{}
	for rows.Next() {
		item, err := scanQuestion(rows)
		if err != nil {
			return nil, err
		}
		list = append(list, item)
	}
	return list, rows.Err()
}
