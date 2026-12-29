package store

import (
	"context"
	"crypto/rand"
	"database/sql"
	"errors"
	"fmt"
	"math/big"
	"time"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/vote"
)

// Room is one evening's show.
type Room struct {
	ID        int64
	Name      string
	Code      string // six digits, what spectators type to get in
	Open      bool
	Limit     int   // how many browsers may join
	Version   int64 // goes up at every change the phones must show
	CreatedAt time.Time
	ClosedAt  time.Time // the zero time while the room is open
}

const roomColumns = "id, name, code, status, max_participants, state_version, created_at, closed_at"

func scanRoom(row scanner) (Room, error) {
	var (
		r       Room
		status  string
		created int64
		closed  sql.NullInt64 // a column that may hold NULL needs a type that can say so
	)
	err := row.Scan(&r.ID, &r.Name, &r.Code, &status, &r.Limit, &r.Version, &created, &closed)
	if err != nil {
		return Room{}, err
	}
	r.Open = status == "open"
	r.CreatedAt = fromUnix(created)
	if closed.Valid {
		r.ClosedAt = fromUnix(closed.Int64)
	}
	return r, nil
}

// openRoom returns the room that is open, or ErrNoRoom.
func openRoom(ctx context.Context, q querier) (Room, error) {
	row := q.QueryRowContext(ctx, "SELECT "+roomColumns+" FROM room WHERE status = 'open'")
	r, err := scanRoom(row)
	if errors.Is(err, sql.ErrNoRows) {
		return Room{}, ErrNoRoom
	}
	return r, err
}

// newCode draws six digits. It uses the operating system's source of randomness, so the next
// code cannot be worked out from earlier ones, and rand.Int, so every code is equally likely.
func newCode() (string, error) {
	n, err := rand.Int(rand.Reader, big.NewInt(1_000_000))
	if err != nil {
		return "", fmt.Errorf("draw a room code: %w", err)
	}
	return fmt.Sprintf("%06d", n), nil
}

// OpenRoom starts a show. It refuses with ErrRoomAlreadyOpen while another room is open, and
// with vote.ErrLimitRange when limit is out of bounds.
func (s *Store) OpenRoom(ctx context.Context, name string, limit int) (Room, error) {
	if err := vote.CheckLimit(limit); err != nil {
		return Room{}, err
	}
	code, err := newCode()
	if err != nil {
		return Room{}, err
	}

	var room Room
	err = s.tx(ctx, func(tx *sql.Tx) error {
		var err error
		if room, err = s.insertRoom(ctx, tx, name, code, limit); err != nil {
			return err
		}
		return bumpStaff(ctx, tx)
	})
	return room, err
}

// insertRoom creates the open room inside a transaction, or refuses with ErrRoomAlreadyOpen.
// It is shared by the two ways of opening one: empty, and with a programme.
func (s *Store) insertRoom(ctx context.Context, tx *sql.Tx, name, code string, limit int) (Room, error) {
	_, err := openRoom(ctx, tx)
	if err == nil {
		return Room{}, ErrRoomAlreadyOpen
	}
	if !errors.Is(err, ErrNoRoom) {
		return Room{}, err
	}

	now := s.Now().Unix()
	res, err := tx.ExecContext(ctx,
		`INSERT INTO room (name, code, status, max_participants, created_at, last_activity_at)
		 VALUES (?, ?, 'open', ?, ?, ?)`,
		name, code, limit, now, now)
	if err != nil {
		return Room{}, fmt.Errorf("insert room: %w", err)
	}
	id, err := res.LastInsertId()
	if err != nil {
		return Room{}, err
	}
	return scanRoom(tx.QueryRowContext(ctx, "SELECT "+roomColumns+" FROM room WHERE id = ?", id))
}

// CurrentRoom returns the open room, or ErrNoRoom.
func (s *Store) CurrentRoom(ctx context.Context) (Room, error) {
	return openRoom(ctx, s.db)
}

// Pulse says where the show stands with the smallest possible read: the id of the latest room,
// the version of its public state, and whether it is open. Before the first room it returns
// zeros. The hub calls it several times a second to notice changes, whoever made them.
//
// The answer never comes back to an earlier value: a new room has a higher id, and every
// public change, closing the room included, raises the version. That matters to a caller that
// only compares two answers. If "no room open" were always the same answer, a room opened and
// closed between two looks would go unnoticed.
func (s *Store) Pulse(ctx context.Context) (roomID, version int64, open bool, err error) {
	err = s.db.QueryRowContext(ctx,
		"SELECT id, state_version, status = 'open' FROM room ORDER BY id DESC LIMIT 1").
		Scan(&roomID, &version, &open)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, 0, false, nil
	}
	return roomID, version, open, err
}

// SetLimit changes the audience limit of the open room. Lowering it under the number of
// browsers already in throws nobody out; it only stops newcomers (see vote.CheckJoin).
func (s *Store) SetLimit(ctx context.Context, roomID int64, limit int) error {
	if err := vote.CheckLimit(limit); err != nil {
		return err
	}
	res, err := s.db.ExecContext(ctx,
		"UPDATE room SET max_participants = ? WHERE id = ? AND status = 'open'", limit, roomID)
	if err != nil {
		return fmt.Errorf("set limit: %w", err)
	}
	// The WHERE clause is the check: when it matched no row, the room is not the open one.
	if n, err := res.RowsAffected(); err != nil {
		return err
	} else if n == 0 {
		return ErrNoRoom
	}
	return bumpStaff(ctx, s.db)
}

// Join lets a browser into the open room. Joining again is allowed and changes nothing.
// It refuses with ErrWrongCode, or with vote.ErrRoomFull.
//
// The count, the rule and the insert sit in one transaction. If they did not, two phones
// arriving together could both read "149 of 150" and both get in.
func (s *Store) Join(ctx context.Context, code string, token TokenHash) (Room, error) {
	var room Room
	err := s.tx(ctx, func(tx *sql.Tx) error {
		r, err := openRoom(ctx, tx)
		if errors.Is(err, ErrNoRoom) || (err == nil && r.Code != code) {
			// One answer for "no room" and "not this code": a stranger trying codes
			// learns nothing about whether a show is running.
			return ErrWrongCode
		}
		if err != nil {
			return err
		}

		in, err := isParticipant(ctx, tx, r.ID, token)
		if err != nil {
			return err
		}
		count, err := countParticipants(ctx, tx, r.ID)
		if err != nil {
			return err
		}
		if err := vote.CheckJoin(in, count, r.Limit); err != nil {
			return err
		}
		if !in {
			_, err := tx.ExecContext(ctx,
				"INSERT INTO participant (room, token_hash, joined_at) VALUES (?, ?, ?)",
				r.ID, string(token), s.Now().Unix())
			if err != nil {
				return fmt.Errorf("insert participant: %w", err)
			}
			if err := bumpStaff(ctx, tx); err != nil {
				return err
			}
		}
		room = r
		return nil
	})
	return room, err
}

// Participants returns how many browsers joined the room.
func (s *Store) Participants(ctx context.Context, roomID int64) (int, error) {
	return countParticipants(ctx, s.db, roomID)
}

func countParticipants(ctx context.Context, q querier, roomID int64) (int, error) {
	var n int
	err := q.QueryRowContext(ctx,
		"SELECT COUNT(*) FROM participant WHERE room = ?", roomID).Scan(&n)
	return n, err
}

func isParticipant(ctx context.Context, q querier, roomID int64, token TokenHash) (bool, error) {
	var in bool
	err := q.QueryRowContext(ctx,
		"SELECT EXISTS (SELECT 1 FROM participant WHERE room = ? AND token_hash = ?)",
		roomID, string(token)).Scan(&in)
	return in, err
}

// CloseRoom ends the show: a question still open is closed with its result, then the rows
// that tie a browser to its votes are deleted. The questions keep their counts and outcomes.
func (s *Store) CloseRoom(ctx context.Context, roomID int64) error {
	return s.tx(ctx, func(tx *sql.Tx) error {
		r, err := openRoom(ctx, tx)
		if err != nil {
			return err
		}
		if r.ID != roomID {
			return ErrNoRoom
		}

		// The order matters: the counts must be copied into the question before the votes
		// they are computed from are deleted.
		var open int64
		err = tx.QueryRowContext(ctx,
			"SELECT id FROM question WHERE status = 'open' AND room = ?", roomID).Scan(&open)
		switch {
		case err == nil:
			if _, err := s.finish(ctx, tx, open, vote.Close); err != nil {
				return err
			}
		case !errors.Is(err, sql.ErrNoRows):
			return err
		}

		_, err = tx.ExecContext(ctx,
			"DELETE FROM vote WHERE question IN (SELECT id FROM question WHERE room = ?)", roomID)
		if err != nil {
			return fmt.Errorf("delete votes: %w", err)
		}
		if _, err := tx.ExecContext(ctx, "DELETE FROM participant WHERE room = ?", roomID); err != nil {
			return fmt.Errorf("delete participants: %w", err)
		}

		now := s.Now().Unix()
		_, err = tx.ExecContext(ctx,
			`UPDATE room
			 SET status = 'closed', closed_at = ?, last_activity_at = ?,
			     state_version = state_version + 1
			 WHERE id = ?`, now, now, roomID)
		if err != nil {
			return err
		}
		return bumpStaff(ctx, tx)
	})
}

// bump records that the public state of the room changed. What the public sees, the staff
// sees too, so the staff counter moves as well.
func (s *Store) bump(ctx context.Context, tx *sql.Tx, roomID int64) error {
	_, err := tx.ExecContext(ctx,
		"UPDATE room SET state_version = state_version + 1, last_activity_at = ? WHERE id = ?",
		s.Now().Unix(), roomID)
	if err != nil {
		return err
	}
	return bumpStaff(ctx, tx)
}

// bumpStaff records a change that only the admin's and the MC's pages show.
func bumpStaff(ctx context.Context, q querier) error {
	_, err := q.ExecContext(ctx, "UPDATE staff_pulse SET version = version + 1")
	return err
}

// StaffPulse returns a number that goes up at every change the staff pages show: a vote, a
// phone joining, a proposal, an edit of the waiting list, and every public change.
func (s *Store) StaffPulse(ctx context.Context) (int64, error) {
	var v int64
	err := s.db.QueryRowContext(ctx, "SELECT version FROM staff_pulse").Scan(&v)
	return v, err
}

// CloseIdle closes the open room if nothing was pushed or closed in it for longer than idle.
// It is what ends a room that was forgotten after a show. It reports whether a room was closed.
func (s *Store) CloseIdle(ctx context.Context, idle time.Duration) (bool, error) {
	var id int64
	err := s.db.QueryRowContext(ctx,
		"SELECT id FROM room WHERE status = 'open' AND last_activity_at < ?",
		s.Now().Add(-idle).Unix()).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	if err := s.CloseRoom(ctx, id); err != nil && !errors.Is(err, ErrNoRoom) {
		return false, err
	}
	return true, nil
}
