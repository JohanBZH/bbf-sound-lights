package store_test

import (
	"errors"
	"fmt"
	"testing"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/store"
	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/vote"
)

// programme builds a checked programme of n questions.
func programme(t *testing.T, name string, limit, n int) vote.Programme {
	t.Helper()
	var questions []vote.Question
	for i := range n {
		q, err := vote.NewQuestion(fmt.Sprintf("Question %d ?", i+1), []string{"Oui", "Non"})
		if err != nil {
			t.Fatal(err)
		}
		questions = append(questions, q)
	}
	p, err := vote.NewProgramme(name, limit, questions)
	if err != nil {
		t.Fatal(err)
	}
	return p
}

func TestProgrammes(t *testing.T) {
	s := newStore(t)
	ctx := t.Context()

	if list, err := s.Programmes(ctx); err != nil || len(list) != 0 {
		t.Fatalf("before any programme: %v, %v", list, err)
	}
	before := staffVersion(t, s)

	banquet, err := s.CreateProgramme(ctx, programme(t, "Banquet du roi", 150, 3))
	if err != nil {
		t.Fatalf("create: %v", err)
	}
	if banquet.ID == 0 || banquet.Name != "Banquet du roi" || banquet.Limit != 150 || len(banquet.Questions) != 3 ||
		!banquet.UpdatedAt.Equal(showTime) {
		t.Errorf("created: %+v", banquet)
	}
	if q := banquet.Questions[1]; q.Text != "Question 2 ?" || len(q.Options) != 2 || q.Options[1] != "Non" {
		t.Errorf("second question came back as %+v", q)
	}
	if after := staffVersion(t, s); after <= before {
		t.Error("creating a programme did not tell the staff pages")
	}

	// Names are unique whatever the capitals, as for accounts.
	if _, err := s.CreateProgramme(ctx, programme(t, "banquet DU roi", 150, 0)); !errors.Is(err, store.ErrProgrammeExists) {
		t.Errorf("same name: error = %v, want ErrProgrammeExists", err)
	}
	tournoi, err := s.CreateProgramme(ctx, programme(t, "Tournoi", 20, 0))
	if err != nil {
		t.Fatal(err)
	}

	// The list comes by name; one programme comes whole.
	list, err := s.Programmes(ctx)
	if err != nil || len(list) != 2 || list[0].Name != "Banquet du roi" || list[1].Name != "Tournoi" {
		t.Fatalf("list: %+v, %v", list, err)
	}
	if got, err := s.Programme(ctx, banquet.ID); err != nil || len(got.Questions) != 3 {
		t.Errorf("read: %+v, %v", got, err)
	}
	if _, err := s.Programme(ctx, 999); !errors.Is(err, store.ErrNoProgramme) {
		t.Errorf("unknown id: error = %v, want ErrNoProgramme", err)
	}

	// Replacing: everything changes at once, the id stays.
	changed, err := s.UpdateProgramme(ctx, banquet.ID, programme(t, "Banquet de la reine", 80, 1))
	if err != nil || changed.ID != banquet.ID || changed.Name != "Banquet de la reine" || changed.Limit != 80 || len(changed.Questions) != 1 {
		t.Errorf("update: %+v, %v", changed, err)
	}
	// Keeping its own name is not a clash; taking another's is.
	if _, err := s.UpdateProgramme(ctx, banquet.ID, programme(t, "Banquet de la reine", 80, 2)); err != nil {
		t.Errorf("saving again under the same name: %v", err)
	}
	if _, err := s.UpdateProgramme(ctx, banquet.ID, programme(t, "tournoi", 80, 1)); !errors.Is(err, store.ErrProgrammeExists) {
		t.Errorf("taking another's name: error = %v, want ErrProgrammeExists", err)
	}
	if _, err := s.UpdateProgramme(ctx, 999, programme(t, "Rien", 80, 1)); !errors.Is(err, store.ErrNoProgramme) {
		t.Errorf("updating an unknown id: error = %v, want ErrNoProgramme", err)
	}

	if err := s.DeleteProgramme(ctx, tournoi.ID); err != nil {
		t.Errorf("delete: %v", err)
	}
	if err := s.DeleteProgramme(ctx, tournoi.ID); !errors.Is(err, store.ErrNoProgramme) {
		t.Errorf("deleting twice: error = %v, want ErrNoProgramme", err)
	}
	if list, _ := s.Programmes(ctx); len(list) != 1 {
		t.Errorf("after the delete: %d programmes, want 1", len(list))
	}
}

func TestTheListOfProgrammesIsBounded(t *testing.T) {
	s := newStore(t)
	ctx := t.Context()
	for i := range store.MaxProgrammes {
		if _, err := s.CreateProgramme(ctx, programme(t, fmt.Sprintf("Soirée %d", i), 150, 0)); err != nil {
			t.Fatalf("programme %d: %v", i, err)
		}
	}
	if _, err := s.CreateProgramme(ctx, programme(t, "Une de trop", 150, 0)); !errors.Is(err, store.ErrTooManyProgrammes) {
		t.Errorf("one too many: error = %v, want ErrTooManyProgrammes", err)
	}
}

func TestOpenRoomWithAProgramme(t *testing.T) {
	s := newStore(t)
	ctx := t.Context()
	p, err := s.CreateProgramme(ctx, programme(t, "Banquet du roi", 80, 3))
	if err != nil {
		t.Fatal(err)
	}
	// A question already waits: the programme's come after it.
	addQuestion(t, s, "Déjà là ?", "Oui", "Non")

	if _, err := s.OpenRoomWith(ctx, 999); !errors.Is(err, store.ErrNoProgramme) {
		t.Errorf("unknown programme: error = %v, want ErrNoProgramme", err)
	}
	if _, err := s.CurrentRoom(ctx); !errors.Is(err, store.ErrNoRoom) {
		t.Fatalf("a refused opening left a room: %v", err)
	}

	room, err := s.OpenRoomWith(ctx, p.ID)
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	if !room.Open || room.Name != "Banquet du roi" || room.Limit != 80 {
		t.Errorf("room: %+v", room)
	}
	waiting, err := s.WaitingList(ctx)
	if err != nil || len(waiting) != 4 {
		t.Fatalf("waiting list: %d questions, %v; want 4", len(waiting), err)
	}
	for i, want := range []string{"Déjà là ?", "Question 1 ?", "Question 2 ?", "Question 3 ?"} {
		if waiting[i].Text != want {
			t.Errorf("waiting[%d] = %q, want %q", i, waiting[i].Text, want)
		}
	}

	// The copies are on their own: pushing one, or deleting the programme, changes nothing
	// on the other side.
	push(t, s, waiting[1])
	if got, _ := s.Programme(ctx, p.ID); len(got.Questions) != 3 {
		t.Errorf("the programme lost a question when its copy was pushed: %+v", got)
	}
	if err := s.DeleteProgramme(ctx, p.ID); err != nil {
		t.Fatal(err)
	}
	if waiting, _ := s.WaitingList(ctx); len(waiting) != 3 {
		t.Errorf("deleting the programme took %d waiting questions with it", 3-len(waiting))
	}

	// All or nothing: while a room is open the opening is refused, and adds no question.
	again, err := s.CreateProgramme(ctx, programme(t, "Deuxième", 80, 5))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.OpenRoomWith(ctx, again.ID); !errors.Is(err, store.ErrRoomAlreadyOpen) {
		t.Errorf("second room: error = %v, want ErrRoomAlreadyOpen", err)
	}
	if waiting, _ := s.WaitingList(ctx); len(waiting) != 3 {
		t.Errorf("a refused opening added questions: %d waiting, want 3", len(waiting))
	}
}

func staffVersion(t *testing.T, s *store.Store) int64 {
	t.Helper()
	v, err := s.StaffPulse(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	return v
}
