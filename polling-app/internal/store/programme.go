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

// MaxProgrammes bounds the list. Nobody prepares fifty evenings; the bound exists so that a
// mistake in a client cannot fill the disk one programme at a time.
const MaxProgrammes = 50

var (
	ErrNoProgramme       = errors.New("no such programme")
	ErrProgrammeExists   = errors.New("a programme already has this name")
	ErrTooManyProgrammes = errors.New("there are already 50 programmes: delete one first")
)

// Programme is a prepared evening as the database holds it.
type Programme struct {
	ID        int64
	Name      string
	Limit     int
	Questions []vote.Question
	UpdatedAt time.Time
}

// storedQuestion is the shape of one question inside the questions column. vote.Question has
// no JSON names of its own on purpose: how the rules name a field and how the file stores it
// are two decisions, and this one must not change by accident.
type storedQuestion struct {
	Text    string   `json:"text"`
	Options []string `json:"options"`
}

func encodeQuestions(questions []vote.Question) (string, error) {
	stored := make([]storedQuestion, 0, len(questions))
	for _, q := range questions {
		stored = append(stored, storedQuestion{Text: q.Text, Options: q.Options})
	}
	return toJSON(stored)
}

const programmeColumns = "id, name, max_participants, questions, updated_at"

func scanProgramme(row scanner) (Programme, error) {
	var (
		p         Programme
		questions string
		updated   int64
	)
	err := row.Scan(&p.ID, &p.Name, &p.Limit, &questions, &updated)
	if errors.Is(err, sql.ErrNoRows) {
		return Programme{}, ErrNoProgramme
	}
	if err != nil {
		return Programme{}, err
	}
	var stored []storedQuestion
	if err := json.Unmarshal([]byte(questions), &stored); err != nil {
		return Programme{}, fmt.Errorf("questions of programme %d: %w", p.ID, err)
	}
	p.Questions = make([]vote.Question, 0, len(stored))
	for _, q := range stored {
		p.Questions = append(p.Questions, vote.Question{Text: q.Text, Options: q.Options})
	}
	p.UpdatedAt = fromUnix(updated)
	return p, nil
}

// Programmes lists every programme, by name.
func (s *Store) Programmes(ctx context.Context) ([]Programme, error) {
	rows, err := s.db.QueryContext(ctx, "SELECT "+programmeColumns+" FROM programme ORDER BY name")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []Programme{}
	for rows.Next() {
		p, err := scanProgramme(rows)
		if err != nil {
			return nil, err
		}
		list = append(list, p)
	}
	return list, rows.Err()
}

// Programme returns one programme, or ErrNoProgramme.
func (s *Store) Programme(ctx context.Context, id int64) (Programme, error) {
	return scanProgramme(s.db.QueryRowContext(ctx, "SELECT "+programmeColumns+" FROM programme WHERE id = ?", id))
}

// nameTaken says whether another programme than except already has this name.
func nameTaken(ctx context.Context, q querier, name string, except int64) (bool, error) {
	var n int
	err := q.QueryRowContext(ctx, "SELECT COUNT(*) FROM programme WHERE name = ? AND id <> ?", name, except).Scan(&n)
	return n > 0, err
}

// CreateProgramme saves a new programme. content comes from vote.NewProgramme.
func (s *Store) CreateProgramme(ctx context.Context, content vote.Programme) (Programme, error) {
	questions, err := encodeQuestions(content.Questions)
	if err != nil {
		return Programme{}, err
	}
	var created Programme
	err = s.tx(ctx, func(tx *sql.Tx) error {
		var n int
		if err := tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM programme").Scan(&n); err != nil {
			return err
		}
		if n >= MaxProgrammes {
			return ErrTooManyProgrammes
		}
		if taken, err := nameTaken(ctx, tx, content.Name, 0); err != nil {
			return err
		} else if taken {
			return ErrProgrammeExists
		}
		now := s.Now().Unix()
		res, err := tx.ExecContext(ctx,
			`INSERT INTO programme (name, max_participants, questions, created_at, updated_at)
			 VALUES (?, ?, ?, ?, ?)`, content.Name, content.Limit, questions, now, now)
		if err != nil {
			return fmt.Errorf("insert programme: %w", err)
		}
		id, err := res.LastInsertId()
		if err != nil {
			return err
		}
		if created, err = scanProgramme(tx.QueryRowContext(ctx,
			"SELECT "+programmeColumns+" FROM programme WHERE id = ?", id)); err != nil {
			return err
		}
		return bumpStaff(ctx, tx)
	})
	return created, err
}

// UpdateProgramme replaces a programme as a whole: its name, its limit and its questions. The
// last save wins; with one admin there is nobody to overwrite.
func (s *Store) UpdateProgramme(ctx context.Context, id int64, content vote.Programme) (Programme, error) {
	questions, err := encodeQuestions(content.Questions)
	if err != nil {
		return Programme{}, err
	}
	var updated Programme
	err = s.tx(ctx, func(tx *sql.Tx) error {
		if taken, err := nameTaken(ctx, tx, content.Name, id); err != nil {
			return err
		} else if taken {
			return ErrProgrammeExists
		}
		res, err := tx.ExecContext(ctx,
			"UPDATE programme SET name = ?, max_participants = ?, questions = ?, updated_at = ? WHERE id = ?",
			content.Name, content.Limit, questions, s.Now().Unix(), id)
		if err != nil {
			return fmt.Errorf("update programme: %w", err)
		}
		if n, err := res.RowsAffected(); err != nil {
			return err
		} else if n == 0 {
			return ErrNoProgramme
		}
		if updated, err = scanProgramme(tx.QueryRowContext(ctx,
			"SELECT "+programmeColumns+" FROM programme WHERE id = ?", id)); err != nil {
			return err
		}
		return bumpStaff(ctx, tx)
	})
	return updated, err
}

// DeleteProgramme removes a programme. The rooms that were opened with it keep their
// questions: those were copies.
func (s *Store) DeleteProgramme(ctx context.Context, id int64) error {
	return s.tx(ctx, func(tx *sql.Tx) error {
		res, err := tx.ExecContext(ctx, "DELETE FROM programme WHERE id = ?", id)
		if err != nil {
			return err
		}
		if n, err := res.RowsAffected(); err != nil {
			return err
		} else if n == 0 {
			return ErrNoProgramme
		}
		return bumpStaff(ctx, tx)
	})
}

// OpenRoomWith opens a room that takes the name and the limit of a programme, and puts the
// programme's questions at the end of the waiting list, in order.
//
// All of it happens in one transaction, and that is the reason programmes live in this
// database and not in a file of the admin's computer: a client that sent the questions one
// request at a time could lose its connection half-way and leave half a list. Here the room
// and every question exist, or none of them does.
func (s *Store) OpenRoomWith(ctx context.Context, programmeID int64) (Room, error) {
	code, err := newCode()
	if err != nil {
		return Room{}, err
	}
	var room Room
	err = s.tx(ctx, func(tx *sql.Tx) error {
		p, err := scanProgramme(tx.QueryRowContext(ctx,
			"SELECT "+programmeColumns+" FROM programme WHERE id = ?", programmeID))
		if err != nil {
			return err
		}
		// A limit saved under older bounds must not open a room the load test never covered.
		if err := vote.CheckLimit(p.Limit); err != nil {
			return err
		}
		if room, err = s.insertRoom(ctx, tx, p.Name, code, p.Limit); err != nil {
			return err
		}
		now := s.Now().Unix()
		for _, q := range p.Questions {
			if _, err := insertWaiting(ctx, tx, q.Text, q.Options, now); err != nil {
				return err
			}
		}
		return bumpStaff(ctx, tx)
	})
	return room, err
}
