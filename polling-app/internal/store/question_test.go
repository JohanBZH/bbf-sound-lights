package store_test

import (
	"errors"
	"slices"
	"testing"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/store"
	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/vote"
)

func TestWaitingList(t *testing.T) {
	s := newStore(t)

	if list, err := s.WaitingList(t.Context()); err != nil || len(list) != 0 {
		t.Fatalf("empty list: %v, %v", list, err)
	}

	first := addQuestion(t, s, "Le roi doit-il partir ?", "Oui", "Non")
	second := addQuestion(t, s, "Qui hérite de l'épée ?", "L'aînée", "Le cadet", "Personne")

	if first.Status != vote.Waiting || first.RoomID != 0 || first.Counts != nil || first.Outcome != nil {
		t.Errorf("a new question should wait, with no room and no result: %+v", first)
	}

	list, err := s.WaitingList(t.Context())
	if err != nil {
		t.Fatalf("waiting list: %v", err)
	}
	if len(list) != 2 || list[0].ID != first.ID || list[1].ID != second.ID {
		t.Fatalf("waiting list = %+v, want the two questions in the order they were added", list)
	}
	// What was written comes back unchanged, accents and apostrophes included.
	if list[1].Text != "Qui hérite de l'épée ?" ||
		!slices.Equal(list[1].Options, []string{"L'aînée", "Le cadet", "Personne"}) {
		t.Errorf("read back %q %q", list[1].Text, list[1].Options)
	}
}

func TestPushQuestion(t *testing.T) {
	s := newStore(t)
	ctx := t.Context()
	first := addQuestion(t, s, "Première ?", "Oui", "Non")
	second := addQuestion(t, s, "Deuxième ?", "Oui", "Non")

	if _, err := s.PushQuestion(ctx, first.ID); !errors.Is(err, vote.ErrRoomClosed) {
		t.Errorf("push without a room: error = %v, want ErrRoomClosed", err)
	}
	if _, err := s.PushQuestion(ctx, 999); !errors.Is(err, store.ErrNotFound) {
		t.Errorf("push an unknown question: error = %v, want ErrNotFound", err)
	}

	room := openRoom(t, s, 150)
	pushed := push(t, s, first)
	if pushed.Status != vote.Open || pushed.RoomID != room.ID || !pushed.OpenedAt.Equal(showTime) {
		t.Errorf("pushed question: %+v", pushed)
	}
	if v := version(t, s); v != room.Version+1 {
		t.Errorf("version = %d after a push, want %d", v, room.Version+1)
	}
	if list, _ := s.WaitingList(ctx); len(list) != 1 || list[0].ID != second.ID {
		t.Errorf("waiting list after the push = %+v, want only the second question", list)
	}

	if _, err := s.PushQuestion(ctx, second.ID); !errors.Is(err, vote.ErrAnotherOpen) {
		t.Errorf("second push: error = %v, want ErrAnotherOpen", err)
	}
	if _, err := s.PushQuestion(ctx, first.ID); !errors.Is(err, vote.ErrNotAllowed) {
		t.Errorf("pushing the open question again: error = %v, want ErrNotAllowed", err)
	}
	// A refused push changes nothing, the version included.
	if v := version(t, s); v != room.Version+1 {
		t.Errorf("version = %d after refused pushes, want %d", v, room.Version+1)
	}
}

func TestCloseQuestion(t *testing.T) {
	tests := []struct {
		name        string
		choices     []int // one vote per phone
		wantCounts  []int
		wantKind    vote.Kind
		wantLeaders []int
	}{
		{"one vote of difference", []int{0, 0, 1}, []int{2, 1, 0}, vote.Winner, []int{0}},
		{"exact tie", []int{0, 2, 2, 0}, []int{2, 0, 2}, vote.Tie, []int{0, 2}},
		{"nobody voted", nil, []int{0, 0, 0}, vote.NoVote, nil},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			s := newStore(t)
			ctx := t.Context()
			room := openRoom(t, s, 150)
			join(t, s, room, len(tt.choices))
			q := push(t, s, addQuestion(t, s, "Qui ?", "A", "B", "C"))
			cast(t, s, q, tt.choices...)

			if _, err := s.CloseQuestion(ctx, 999); !errors.Is(err, store.ErrNotFound) {
				t.Errorf("close an unknown question: error = %v, want ErrNotFound", err)
			}

			before := version(t, s)
			closed, err := s.CloseQuestion(ctx, q.ID)
			if err != nil {
				t.Fatalf("close: %v", err)
			}
			if closed.Status != vote.Closed || !closed.ClosedAt.Equal(showTime) {
				t.Errorf("closed question: status %q, closed at %v", closed.Status, closed.ClosedAt)
			}
			if !slices.Equal(closed.Counts, tt.wantCounts) {
				t.Errorf("counts = %v, want %v", closed.Counts, tt.wantCounts)
			}
			if closed.Outcome == nil {
				t.Fatal("a closed question must have an outcome")
			}
			if closed.Outcome.Kind != tt.wantKind || !slices.Equal(closed.Outcome.Leaders, tt.wantLeaders) {
				t.Errorf("outcome = %+v, want %s %v", *closed.Outcome, tt.wantKind, tt.wantLeaders)
			}
			if v := version(t, s); v != before+1 {
				t.Errorf("version = %d after closing, want %d", v, before+1)
			}

			if _, err := s.CloseQuestion(ctx, q.ID); !errors.Is(err, vote.ErrNotAllowed) {
				t.Errorf("closing twice: error = %v, want ErrNotAllowed", err)
			}
			// The phones are free again: the next question can be pushed.
			push(t, s, addQuestion(t, s, "Et ensuite ?", "A", "B"))
		})
	}
}

func TestCancelQuestion(t *testing.T) {
	s := newStore(t)
	ctx := t.Context()
	room := openRoom(t, s, 150)
	join(t, s, room, 3)

	waiting := addQuestion(t, s, "Pas encore posée ?", "Oui", "Non")
	if _, err := s.CancelQuestion(ctx, waiting.ID); !errors.Is(err, vote.ErrNotAllowed) {
		t.Errorf("cancelling a waiting question: error = %v, want ErrNotAllowed", err)
	}

	q := push(t, s, addQuestion(t, s, "Qui ?", "A", "B"))
	cast(t, s, q, 1, 1, 0)

	cancelled, err := s.CancelQuestion(ctx, q.ID)
	if err != nil {
		t.Fatalf("cancel: %v", err)
	}
	if cancelled.Status != vote.Cancelled {
		t.Errorf("status = %q, want cancelled", cancelled.Status)
	}
	if !slices.Equal(cancelled.Counts, []int{1, 2}) {
		t.Errorf("counts = %v, want [1 2]: a cancelled question keeps them", cancelled.Counts)
	}
	if cancelled.Outcome != nil {
		t.Errorf("outcome = %+v, want none for a cancelled question", *cancelled.Outcome)
	}
	push(t, s, waiting) // the phones are free again
}

func TestCounts(t *testing.T) {
	s := newStore(t)
	room := openRoom(t, s, 150)
	join(t, s, room, 4)
	q := addQuestion(t, s, "Qui ?", "A", "B", "C")

	if c := counts(t, s, q); !slices.Equal(c, []int{0, 0, 0}) {
		t.Errorf("counts of a waiting question = %v, want [0 0 0]", c)
	}
	q = push(t, s, q)
	cast(t, s, q, 2, 2, 0, 2)
	if c := counts(t, s, q); !slices.Equal(c, []int{1, 0, 3}) {
		t.Errorf("live counts = %v, want [1 0 3]", c)
	}
	if _, err := s.Counts(t.Context(), 999); !errors.Is(err, store.ErrNotFound) {
		t.Errorf("counts of an unknown question: error = %v, want ErrNotFound", err)
	}

	// The votes of one question never count for the next.
	if _, err := s.CloseQuestion(t.Context(), q.ID); err != nil {
		t.Fatalf("close: %v", err)
	}
	next := push(t, s, addQuestion(t, s, "Et ensuite ?", "A", "B", "C"))
	cast(t, s, next, 1)
	if c := counts(t, s, next); !slices.Equal(c, []int{0, 1, 0}) {
		t.Errorf("counts of the next question = %v, want [0 1 0]", c)
	}
	if c := counts(t, s, q); !slices.Equal(c, []int{1, 0, 3}) {
		t.Errorf("counts of the closed question = %v, want [1 0 3]", c)
	}
}
