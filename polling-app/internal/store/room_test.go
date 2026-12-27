package store_test

import (
	"errors"
	"regexp"
	"sync"
	"testing"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/store"
	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/vote"
)

func TestOpenRoom(t *testing.T) {
	s := newStore(t)
	ctx := t.Context()

	if _, err := s.CurrentRoom(ctx); !errors.Is(err, store.ErrNoRoom) {
		t.Fatalf("before any room: error = %v, want ErrNoRoom", err)
	}
	if _, err := s.OpenRoom(ctx, "Trop petite", vote.MinLimit-1); !errors.Is(err, vote.ErrLimitRange) {
		t.Errorf("limit under the minimum: error = %v, want ErrLimitRange", err)
	}

	room := openRoom(t, s, 150)
	if !regexp.MustCompile(`^[0-9]{6}$`).MatchString(room.Code) {
		t.Errorf("code = %q, want six digits", room.Code)
	}
	if !room.Open || room.Limit != 150 || room.Version != 1 || room.Name != "Soirée du 15" {
		t.Errorf("unexpected room: %+v", room)
	}
	if !room.CreatedAt.Equal(showTime) || !room.ClosedAt.IsZero() {
		t.Errorf("created %v, closed %v", room.CreatedAt, room.ClosedAt)
	}

	if _, err := s.OpenRoom(ctx, "Une deuxième", 150); !errors.Is(err, store.ErrRoomAlreadyOpen) {
		t.Errorf("second room: error = %v, want ErrRoomAlreadyOpen", err)
	}

	if err := s.CloseRoom(ctx, room.ID); err != nil {
		t.Fatalf("close room: %v", err)
	}
	if next := openRoom(t, s, 150); next.ID == room.ID {
		t.Errorf("the next show reused room %d", room.ID)
	}
}

func TestJoin(t *testing.T) {
	s := newStore(t)
	ctx := t.Context()

	if _, err := s.Join(ctx, "123456", phone(0)); !errors.Is(err, store.ErrWrongCode) {
		t.Errorf("no room: error = %v, want ErrWrongCode", err)
	}

	room := openRoom(t, s, 10)
	wrong := "000000"
	if room.Code == wrong {
		wrong = "000001"
	}
	if _, err := s.Join(ctx, wrong, phone(0)); !errors.Is(err, store.ErrWrongCode) {
		t.Errorf("wrong code: error = %v, want ErrWrongCode", err)
	}

	join(t, s, room, 10)
	join(t, s, room, 10) // the same ten again: nothing must change
	if n, _ := s.Participants(ctx, room.ID); n != 10 {
		t.Errorf("participants = %d, want 10", n)
	}

	if _, err := s.Join(ctx, room.Code, phone(10)); !errors.Is(err, vote.ErrRoomFull) {
		t.Errorf("eleventh phone: error = %v, want ErrRoomFull", err)
	}
	if _, err := s.Join(ctx, room.Code, phone(3)); err != nil {
		t.Errorf("a phone already in must get back into a full room: %v", err)
	}

	if err := s.SetLimit(ctx, room.ID, 11); err != nil {
		t.Fatalf("raise the limit: %v", err)
	}
	if _, err := s.Join(ctx, room.Code, phone(10)); err != nil {
		t.Errorf("eleventh phone after the limit was raised: %v", err)
	}
}

// Sixty phones arrive at the same instant in a room for ten. Exactly ten must get in. Run with
// -race, this also checks that the store can be used from many goroutines.
func TestJoinTogether(t *testing.T) {
	s := newStore(t)
	room := openRoom(t, s, 10)

	const phones = 60
	results := make([]error, phones)
	var wg sync.WaitGroup
	for i := range phones {
		// wg.Go starts the function in a new goroutine and counts it; wg.Wait below
		// returns once all of them are done. Each goroutine writes to its own cell of the
		// slice, so they share nothing.
		wg.Go(func() {
			_, results[i] = s.Join(t.Context(), room.Code, phone(i))
		})
	}
	wg.Wait()

	in, full := 0, 0
	for i, err := range results {
		switch {
		case err == nil:
			in++
		case errors.Is(err, vote.ErrRoomFull):
			full++
		default:
			t.Errorf("phone %d: unexpected error %v", i, err)
		}
	}
	if in != 10 || full != phones-10 {
		t.Errorf("%d got in and %d were refused, want 10 and %d", in, full, phones-10)
	}
	if n, _ := s.Participants(t.Context(), room.ID); n != 10 {
		t.Errorf("participants = %d, want 10", n)
	}
}

func TestSetLimit(t *testing.T) {
	s := newStore(t)
	ctx := t.Context()
	room := openRoom(t, s, 150)

	if err := s.SetLimit(ctx, room.ID, vote.MaxLimit+1); !errors.Is(err, vote.ErrLimitRange) {
		t.Errorf("limit over the maximum: error = %v, want ErrLimitRange", err)
	}
	if err := s.SetLimit(ctx, room.ID+1, 100); !errors.Is(err, store.ErrNoRoom) {
		t.Errorf("unknown room: error = %v, want ErrNoRoom", err)
	}
	if err := s.SetLimit(ctx, room.ID, 100); err != nil {
		t.Fatalf("set limit: %v", err)
	}
	if got, _ := s.CurrentRoom(ctx); got.Limit != 100 {
		t.Errorf("limit = %d, want 100", got.Limit)
	}

	// Lowering the limit under the present count throws nobody out.
	join(t, s, room, 20)
	if err := s.SetLimit(ctx, room.ID, 10); err != nil {
		t.Fatalf("lower the limit: %v", err)
	}
	if n, _ := s.Participants(ctx, room.ID); n != 20 {
		t.Errorf("participants = %d after lowering the limit, want 20", n)
	}
	if _, err := s.Join(ctx, room.Code, phone(20)); !errors.Is(err, vote.ErrRoomFull) {
		t.Errorf("newcomer over the lowered limit: error = %v, want ErrRoomFull", err)
	}
}

func TestCloseRoom(t *testing.T) {
	s := newStore(t)
	ctx := t.Context()
	room := openRoom(t, s, 150)
	join(t, s, room, 3)

	waiting := addQuestion(t, s, "Pour plus tard ?", "Oui", "Non")
	asked := push(t, s, addQuestion(t, s, "Le roi doit-il partir ?", "Oui", "Non"))
	cast(t, s, asked, 0, 0, 1)

	if err := s.CloseRoom(ctx, room.ID+1); !errors.Is(err, store.ErrNoRoom) {
		t.Errorf("closing another room: error = %v, want ErrNoRoom", err)
	}
	if err := s.CloseRoom(ctx, room.ID); err != nil {
		t.Fatalf("close room: %v", err)
	}

	// The question that was on the phones is closed, with its result.
	got, err := s.Question(ctx, asked.ID)
	if err != nil {
		t.Fatalf("read question: %v", err)
	}
	if got.Status != vote.Closed || got.Outcome == nil || got.Outcome.Kind != vote.Winner {
		t.Errorf("question after the room closed: status %q, outcome %+v", got.Status, got.Outcome)
	}
	// The result is still readable although the votes it came from are deleted.
	if c := counts(t, s, asked); len(c) != 2 || c[0] != 2 || c[1] != 1 {
		t.Errorf("counts = %v, want [2 1]", c)
	}

	if n, _ := s.Participants(ctx, room.ID); n != 0 {
		t.Errorf("participants = %d after closing, want 0", n)
	}
	if _, err := s.StateFor(ctx, phone(0)); !errors.Is(err, store.ErrNoRoom) {
		t.Errorf("state after closing: error = %v, want ErrNoRoom", err)
	}
	if _, err := s.Join(ctx, room.Code, phone(0)); !errors.Is(err, store.ErrWrongCode) {
		t.Errorf("joining a closed room: error = %v, want ErrWrongCode", err)
	}

	// A question that was still waiting waits for the next show.
	if list, _ := s.WaitingList(ctx); len(list) != 1 || list[0].ID != waiting.ID {
		t.Errorf("waiting list after closing = %+v, want the one waiting question", list)
	}

	if err := s.CloseRoom(ctx, room.ID); !errors.Is(err, store.ErrNoRoom) {
		t.Errorf("closing twice: error = %v, want ErrNoRoom", err)
	}
}
