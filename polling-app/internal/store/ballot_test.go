package store_test

import (
	"errors"
	"path/filepath"
	"slices"
	"sync"
	"testing"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/store"
	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/vote"
)

func TestVote(t *testing.T) {
	s := newStore(t)
	ctx := t.Context()
	room := openRoom(t, s, 150)
	join(t, s, room, 2)
	q := addQuestion(t, s, "Qui ?", "A", "B", "C")

	if err := s.Vote(ctx, phone(0), q.ID, 0); !errors.Is(err, vote.ErrNotOpen) {
		t.Errorf("vote before the push: error = %v, want ErrNotOpen", err)
	}
	q = push(t, s, q)

	refused := []struct {
		name   string
		token  store.TokenHash
		id     int64
		choice int
		want   error
	}{
		{"unknown question", phone(0), 999, 0, store.ErrNotFound},
		{"option that does not exist", phone(0), q.ID, 3, vote.ErrNoOption},
		{"negative option", phone(0), q.ID, -1, vote.ErrNoOption},
		{"browser that never joined", phone(7), q.ID, 0, store.ErrNotParticipant},
	}
	for _, tt := range refused {
		t.Run(tt.name, func(t *testing.T) {
			if err := s.Vote(ctx, tt.token, tt.id, tt.choice); !errors.Is(err, tt.want) {
				t.Errorf("error = %v, want %v", err, tt.want)
			}
		})
	}
	if c := counts(t, s, q); !slices.Equal(c, []int{0, 0, 0}) {
		t.Fatalf("counts = %v after refused votes, want [0 0 0]", c)
	}

	// The same vote sent twice, as after a lost answer, counts once.
	cast(t, s, q, 0, 1)
	cast(t, s, q, 0, 1)
	if c := counts(t, s, q); !slices.Equal(c, []int{1, 1, 0}) {
		t.Errorf("counts = %v after a repeated vote, want [1 1 0]", c)
	}

	// A changed vote moves; it does not add.
	cast(t, s, q, 2)
	if c := counts(t, s, q); !slices.Equal(c, []int{0, 1, 1}) {
		t.Errorf("counts = %v after a changed vote, want [0 1 1]", c)
	}

	if _, err := s.CloseQuestion(ctx, q.ID); err != nil {
		t.Fatalf("close: %v", err)
	}
	if err := s.Vote(ctx, phone(1), q.ID, 0); !errors.Is(err, vote.ErrNotOpen) {
		t.Errorf("late vote: error = %v, want ErrNotOpen", err)
	}
	if c := counts(t, s, q); !slices.Equal(c, []int{0, 1, 1}) {
		t.Errorf("counts = %v after a late vote, want [0 1 1]", c)
	}
}

func TestStateFor(t *testing.T) {
	s := newStore(t)
	ctx := t.Context()

	if _, err := s.StateFor(ctx, phone(0)); !errors.Is(err, store.ErrNoRoom) {
		t.Errorf("no room: error = %v, want ErrNoRoom", err)
	}
	room := openRoom(t, s, 150)
	if _, err := s.StateFor(ctx, phone(0)); !errors.Is(err, store.ErrNotParticipant) {
		t.Errorf("not joined: error = %v, want ErrNotParticipant", err)
	}
	join(t, s, room, 3)

	// state reads the state of phone 0 and fails the test if it cannot.
	state := func() store.State {
		t.Helper()
		st, err := s.StateFor(ctx, phone(0))
		if err != nil {
			t.Fatalf("state: %v", err)
		}
		return st
	}

	waiting := state()
	if waiting.Question != nil || waiting.Choice != nil || waiting.Room.ID != room.ID {
		t.Errorf("state while waiting: %+v", waiting)
	}

	q := push(t, s, addQuestion(t, s, "Qui ?", "A", "B"))
	asked := state()
	if asked.Question == nil || asked.Question.ID != q.ID || asked.Choice != nil {
		t.Fatalf("state after the push: question %+v, choice %v", asked.Question, asked.Choice)
	}
	if asked.Room.Version <= waiting.Room.Version {
		t.Errorf("the version did not go up at the push: %d then %d", waiting.Room.Version, asked.Room.Version)
	}

	cast(t, s, q, 1, 0)
	voted := state()
	if voted.Choice == nil || *voted.Choice != 1 {
		t.Errorf("own vote = %v, want 1", voted.Choice)
	}
	// Each phone is told its own vote and nobody else's. Phone 1 voted 0, phone 2 did not vote.
	if other, err := s.StateFor(ctx, phone(1)); err != nil || other.Choice == nil || *other.Choice != 0 {
		t.Errorf("phone 1: own vote = %v, err = %v, want 0", other.Choice, err)
	}
	if silent, err := s.StateFor(ctx, phone(2)); err != nil {
		t.Errorf("phone 2: %v", err)
	} else if silent.Choice != nil {
		t.Errorf("phone 2 has not voted and is shown the vote %d", *silent.Choice)
	}
	// A vote does not change what the phones show, so it must not wake them all up.
	if voted.Room.Version != asked.Room.Version {
		t.Errorf("a vote changed the version: %d then %d", asked.Room.Version, voted.Room.Version)
	}

	if _, err := s.CloseQuestion(ctx, q.ID); err != nil {
		t.Fatalf("close: %v", err)
	}
	after := state()
	if after.Question != nil || after.Choice != nil {
		t.Errorf("state after closing: %+v", after)
	}
	if after.Room.Version <= voted.Room.Version {
		t.Errorf("the version did not go up at the close: %d then %d", voted.Room.Version, after.Room.Version)
	}
}

// 150 phones vote at the same instant, change their mind, and send the second vote twice.
// Every phone must count exactly once, on its last choice.
func TestVotesTogether(t *testing.T) {
	s := newStore(t)
	const phones = 150
	room := openRoom(t, s, phones)
	join(t, s, room, phones)
	q := push(t, s, addQuestion(t, s, "Qui ?", "A", "B", "C"))

	var wg sync.WaitGroup
	for i := range phones {
		wg.Go(func() {
			for _, choice := range []int{0, i % 3, i % 3} {
				if err := s.Vote(t.Context(), phone(i), q.ID, choice); err != nil {
					t.Errorf("phone %d votes %d: %v", i, choice, err)
				}
			}
		})
	}
	wg.Wait()

	if c := counts(t, s, q); !slices.Equal(c, []int{50, 50, 50}) {
		t.Errorf("counts = %v, want [50 50 50]", c)
	}
}

// WR15: the service stops in the middle of a question and starts again. Nothing that was
// acknowledged may be lost, and the show goes on where it was.
func TestAShowSurvivesARestart(t *testing.T) {
	path := filepath.Join(t.TempDir(), "show.db")
	ctx := t.Context()

	first := openAt(t, path)
	room := openRoom(t, first, 150)
	join(t, first, room, 3)
	q := push(t, first, addQuestion(t, first, "Qui ?", "A", "B"))
	cast(t, first, q, 1, 1, 0)
	if err := first.Close(); err != nil {
		t.Fatalf("stop: %v", err)
	}

	second := openAt(t, path)
	if c := counts(t, second, q); !slices.Equal(c, []int{1, 2}) {
		t.Errorf("counts after the restart = %v, want [1 2]", c)
	}
	state, err := second.StateFor(ctx, phone(0))
	if err != nil {
		t.Fatalf("state after the restart: %v", err)
	}
	if state.Room.Code != room.Code || state.Question == nil || state.Question.ID != q.ID {
		t.Errorf("the room or its open question changed across the restart: %+v", state)
	}
	if state.Choice == nil || *state.Choice != 1 {
		t.Errorf("own vote after the restart = %v, want 1", state.Choice)
	}

	// A phone can still change its vote, and the question can still be closed.
	cast(t, second, q, 0)
	closed, err := second.CloseQuestion(ctx, q.ID)
	if err != nil {
		t.Fatalf("close after the restart: %v", err)
	}
	if !slices.Equal(closed.Counts, []int{2, 1}) || closed.Outcome.Kind != vote.Winner {
		t.Errorf("result after the restart: counts %v, outcome %+v", closed.Counts, closed.Outcome)
	}
}
