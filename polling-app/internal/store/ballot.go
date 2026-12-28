package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/vote"
)

// Vote records the choice of a browser on a question. Sending the same vote twice changes
// nothing, and sending another choice replaces the first, as long as the question is open.
//
// It refuses with ErrNotFound, vote.ErrNotOpen (too early or too late), vote.ErrNoOption, and
// ErrNotParticipant when the browser never joined the room. Without that last check, anyone
// could vote with a made-up token and walk around the audience limit.
func (s *Store) Vote(ctx context.Context, token TokenHash, questionID int64, choice int) error {
	return s.tx(ctx, func(tx *sql.Tx) error {
		q, err := questionByID(ctx, tx, questionID)
		if err != nil {
			return err
		}
		if err := vote.CheckVote(q.Status, len(q.Options), choice); err != nil {
			return err
		}
		in, err := isParticipant(ctx, tx, q.RoomID, token)
		if err != nil {
			return err
		}
		if !in {
			return ErrNotParticipant
		}

		// Insert, or if this browser already voted on this question, overwrite. One
		// statement, so there is no moment between "look" and "write" for a second request
		// to slip into. "excluded" names the row that could not be inserted.
		_, err = tx.ExecContext(ctx,
			`INSERT INTO vote (question, token_hash, option_index, updated_at)
			 VALUES (?, ?, ?, ?)
			 ON CONFLICT (question, token_hash) DO UPDATE
			 SET option_index = excluded.option_index, updated_at = excluded.updated_at`,
			questionID, string(token), choice, s.Now().Unix())
		if err != nil {
			return fmt.Errorf("record vote: %w", err)
		}
		// The public sees nothing change, the MC's bars do.
		return bumpStaff(ctx, tx)
	})
}

// State is what one browser needs to draw its screen (section 5.1 of the spec).
type State struct {
	Room     Room
	Question *Question // the open question, nil while the room waits for one
	Choice   *int      // what this browser voted on it, nil when it has not voted
}

// StateFor returns the state of the open room as seen by one browser. It refuses with
// ErrNoRoom, and with ErrNotParticipant when the browser has not joined.
//
// It only reads, and still uses a transaction: the three reads then see the database at one
// single moment. Without it, a push landing between two of them could give a phone the old
// version number together with the new question.
func (s *Store) StateFor(ctx context.Context, token TokenHash) (State, error) {
	var state State
	err := s.tx(ctx, func(tx *sql.Tx) error {
		room, err := openRoom(ctx, tx)
		if err != nil {
			return err
		}
		in, err := isParticipant(ctx, tx, room.ID, token)
		if err != nil {
			return err
		}
		if !in {
			return ErrNotParticipant
		}
		state = State{Room: room}

		q, err := scanQuestion(tx.QueryRowContext(ctx,
			"SELECT "+questionColumns+" FROM question WHERE status = 'open' AND room = ?", room.ID))
		if errors.Is(err, ErrNotFound) {
			return nil
		}
		if err != nil {
			return err
		}
		state.Question = &q

		var choice int
		err = tx.QueryRowContext(ctx,
			"SELECT option_index FROM vote WHERE question = ? AND token_hash = ?",
			q.ID, string(token)).Scan(&choice)
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		state.Choice = &choice
		return nil
	})
	return state, err
}
