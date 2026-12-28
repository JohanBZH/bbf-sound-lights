package store_test

import (
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/auth"
	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/store"
	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/vote"
)

func content(t *testing.T, text string, options ...string) vote.Question {
	t.Helper()
	c, err := vote.NewQuestion(text, options)
	if err != nil {
		t.Fatal(err)
	}
	return c
}

func waitingTexts(t *testing.T, s *store.Store) []string {
	t.Helper()
	list, err := s.WaitingList(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	texts := []string{}
	for _, q := range list {
		texts = append(texts, q.Text)
	}
	return texts
}

func TestEditAndDeleteOnlyWhileWaiting(t *testing.T) {
	s := newStore(t)
	ctx := t.Context()
	openRoom(t, s, 10)
	q := addQuestion(t, s, "Qui ?", "A", "B")

	edited, err := s.UpdateQuestion(ctx, q.ID, content(t, "Qui donc ?", "A", "B", "C"))
	if err != nil || edited.Text != "Qui donc ?" || len(edited.Options) != 3 || edited.Position != q.Position {
		t.Errorf("edit: %+v, %v", edited, err)
	}

	pushed := push(t, s, edited)
	if _, err := s.UpdateQuestion(ctx, pushed.ID, content(t, "Trop tard", "A", "B")); !errors.Is(err, vote.ErrNotAllowed) {
		t.Errorf("edit of an open question: err = %v, want ErrNotAllowed", err)
	}
	if err := s.DeleteQuestion(ctx, pushed.ID); !errors.Is(err, vote.ErrNotAllowed) {
		t.Errorf("delete of an open question: err = %v, want ErrNotAllowed", err)
	}

	other := addQuestion(t, s, "Quoi ?", "A", "B")
	if err := s.DeleteQuestion(ctx, other.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Question(ctx, other.ID); !errors.Is(err, store.ErrNotFound) {
		t.Errorf("after delete: err = %v, want ErrNotFound", err)
	}
	if err := s.DeleteQuestion(ctx, 999); !errors.Is(err, store.ErrNotFound) {
		t.Errorf("delete of nothing: err = %v, want ErrNotFound", err)
	}
}

func TestReorder(t *testing.T) {
	s := newStore(t)
	ctx := t.Context()
	a := addQuestion(t, s, "A ?", "1", "2")
	b := addQuestion(t, s, "B ?", "1", "2")
	c := addQuestion(t, s, "C ?", "1", "2")

	if err := s.Reorder(ctx, []int64{c.ID, a.ID, b.ID}); err != nil {
		t.Fatal(err)
	}
	if got := waitingTexts(t, s); !slices.Equal(got, []string{"C ?", "A ?", "B ?"}) {
		t.Errorf("order = %v", got)
	}

	// An order that does not name exactly the waiting questions is refused and changes
	// nothing: it was made from a list that is no longer the list.
	for name, ids := range map[string][]int64{
		"one missing":  {a.ID, b.ID},
		"one twice":    {a.ID, a.ID, b.ID},
		"one unknown":  {a.ID, b.ID, 999},
		"one too many": {a.ID, b.ID, c.ID, 999},
		"nothing":      {},
	} {
		if err := s.Reorder(ctx, ids); !errors.Is(err, store.ErrStaleOrder) {
			t.Errorf("%s: err = %v, want ErrStaleOrder", name, err)
		}
	}
	if got := waitingTexts(t, s); !slices.Equal(got, []string{"C ?", "A ?", "B ?"}) {
		t.Errorf("order after refused attempts = %v", got)
	}

	// A question added after a reorder still goes to the end.
	addQuestion(t, s, "D ?", "1", "2")
	if got := waitingTexts(t, s); !slices.Equal(got, []string{"C ?", "A ?", "B ?", "D ?"}) {
		t.Errorf("order after an addition = %v", got)
	}
}

func TestAskAgainCopies(t *testing.T) {
	s := newStore(t)
	ctx := t.Context()
	room := openRoom(t, s, 10)
	join(t, s, room, 2)
	q := push(t, s, addQuestion(t, s, "Qui ?", "A", "B"))

	if _, err := s.AskAgain(ctx, q.ID); !errors.Is(err, vote.ErrNotAllowed) {
		t.Errorf("asking an open question again: err = %v, want ErrNotAllowed", err)
	}
	cast(t, s, q, 0, 0)
	closed, err := s.CloseQuestion(ctx, q.ID)
	if err != nil {
		t.Fatal(err)
	}

	copied, err := s.AskAgain(ctx, q.ID)
	if err != nil {
		t.Fatal(err)
	}
	if copied.ID == q.ID || copied.Status != vote.Waiting || copied.Text != "Qui ?" || copied.Counts != nil {
		t.Errorf("the copy: %+v", copied)
	}
	// The first result is untouched.
	first, _ := s.Question(ctx, q.ID)
	if first.Status != vote.Closed || !slices.Equal(first.Counts, closed.Counts) {
		t.Errorf("the original after asking again: %+v", first)
	}
}

func TestProposals(t *testing.T) {
	s := newStore(t)
	ctx := t.Context()
	mc := newUser(t, s, "Maître", auth.MC)
	addQuestion(t, s, "Déjà là ?", "A", "B")

	first, err := s.Propose(ctx, mc.ID, content(t, "Le roi ?", "Oui", "Non"))
	if err != nil || first.Status != vote.Proposed || first.ProposedBy != mc.ID {
		t.Fatalf("propose: %+v, %v", first, err)
	}
	second, _ := s.Propose(ctx, mc.ID, content(t, "La reine ?", "Oui", "Non"))
	third, _ := s.Propose(ctx, mc.ID, content(t, "Le fou ?", "Oui", "Non"))

	// A proposal is not in the waiting list, and cannot be pushed.
	if got := waitingTexts(t, s); !slices.Equal(got, []string{"Déjà là ?"}) {
		t.Errorf("waiting list with pending proposals = %v", got)
	}
	openRoom(t, s, 10)
	if _, err := s.PushQuestion(ctx, first.ID); !errors.Is(err, vote.ErrNotAllowed) {
		t.Errorf("push of a proposal: err = %v, want ErrNotAllowed", err)
	}
	if pending, _ := s.PendingProposals(ctx); len(pending) != 3 || pending[0].ID != first.ID {
		t.Errorf("pending = %+v", pending)
	}

	// Accepted as it is: goes to the end of the waiting list.
	accepted, err := s.AcceptProposal(ctx, first.ID, nil)
	if err != nil || accepted.Status != vote.Waiting || accepted.Text != "Le roi ?" {
		t.Errorf("accept: %+v, %v", accepted, err)
	}
	// Accepted after editing: the admin's text is kept, the proposer is remembered.
	edit := content(t, "La reine doit-elle régner ?", "Oui", "Non", "Peut-être")
	edited, err := s.AcceptProposal(ctx, second.ID, &edit)
	if err != nil || edited.Text != edit.Text || len(edited.Options) != 3 || edited.ProposedBy != mc.ID {
		t.Errorf("accept with edits: %+v, %v", edited, err)
	}
	if got := waitingTexts(t, s); !slices.Equal(got, []string{"Déjà là ?", "Le roi ?", "La reine doit-elle régner ?"}) {
		t.Errorf("waiting list = %v", got)
	}

	if err := s.RejectProposal(ctx, third.ID); err != nil {
		t.Fatal(err)
	}
	// Decided once: neither accepting nor rejecting works a second time.
	if _, err := s.AcceptProposal(ctx, third.ID, nil); !errors.Is(err, vote.ErrNotAllowed) {
		t.Errorf("accept of a rejected proposal: err = %v, want ErrNotAllowed", err)
	}
	if err := s.RejectProposal(ctx, first.ID); !errors.Is(err, vote.ErrNotAllowed) {
		t.Errorf("reject of an accepted proposal: err = %v, want ErrNotAllowed", err)
	}

	// The MC sees what became of each, newest first.
	mine, err := s.ProposalsBy(ctx, mc.ID)
	if err != nil || len(mine) != 3 {
		t.Fatalf("my proposals: %d, %v", len(mine), err)
	}
	got := []vote.Status{mine[0].Status, mine[1].Status, mine[2].Status}
	if !slices.Equal(got, []vote.Status{vote.Rejected, vote.Waiting, vote.Waiting}) {
		t.Errorf("statuses, newest first = %v", got)
	}
	if pending, _ := s.PendingProposals(ctx); len(pending) != 0 {
		t.Errorf("still pending: %+v", pending)
	}
}

func TestHistoryAndLastResult(t *testing.T) {
	s := newStore(t)
	ctx := t.Context()
	now := showTime
	s.Now = func() time.Time { return now }

	first := openRoom(t, s, 10)
	if _, err := s.LastResult(ctx, first.ID); !errors.Is(err, store.ErrNotFound) {
		t.Errorf("last result of a room that asked nothing: err = %v, want ErrNotFound", err)
	}
	join(t, s, first, 3)
	q1 := push(t, s, addQuestion(t, s, "Un ?", "A", "B"))
	cast(t, s, q1, 0, 0, 1)
	s.CloseQuestion(ctx, q1.ID)
	now = now.Add(time.Minute)
	q2 := push(t, s, addQuestion(t, s, "Deux ?", "A", "B"))
	s.CancelQuestion(ctx, q2.ID)
	now = now.Add(time.Minute)
	q3 := push(t, s, addQuestion(t, s, "Trois ?", "A", "B"))
	cast(t, s, q3, 1)
	s.CloseQuestion(ctx, q3.ID)

	last, err := s.LastResult(ctx, first.ID)
	if err != nil || last.ID != q3.ID || last.Outcome == nil || last.Outcome.Kind != vote.Winner {
		t.Errorf("last result: %+v, %v", last, err)
	}

	s.CloseRoom(ctx, first.ID)
	second := openRoom(t, s, 10)
	addQuestion(t, s, "En attente ?", "A", "B") // never asked: not history

	shows, err := s.History(ctx)
	if err != nil || len(shows) != 2 {
		t.Fatalf("history: %d rooms, %v", len(shows), err)
	}
	if shows[0].Room.ID != second.ID || len(shows[0].Questions) != 0 {
		t.Errorf("newest room first, with no question yet: %+v", shows[0])
	}
	texts := []string{}
	for _, q := range shows[1].Questions {
		texts = append(texts, q.Text+" "+string(q.Status))
	}
	if !slices.Equal(texts, []string{"Un ? closed", "Deux ? cancelled", "Trois ? closed"}) {
		t.Errorf("first room's questions = %v", texts)
	}
	// What you asked to keep survives the room: the counts and the outcome.
	if got := shows[1].Questions[0]; !slices.Equal(got.Counts, []int{2, 1}) || got.Outcome.Kind != vote.Winner {
		t.Errorf("kept result: %+v", got)
	}
}

func TestAForgottenRoomClosesItself(t *testing.T) {
	s := newStore(t)
	ctx := t.Context()
	now := showTime
	s.Now = func() time.Time { return now }

	if closed, err := s.CloseIdle(ctx, time.Hour); err != nil || closed {
		t.Errorf("with no room: closed = %v, err = %v", closed, err)
	}
	room := openRoom(t, s, 10)
	join(t, s, room, 1)
	q := push(t, s, addQuestion(t, s, "Qui ?", "A", "B"))
	cast(t, s, q, 1)

	now = now.Add(59 * time.Minute)
	if closed, _ := s.CloseIdle(ctx, time.Hour); closed {
		t.Error("closed after 59 minutes with a limit of one hour")
	}
	now = now.Add(2 * time.Minute)
	if closed, err := s.CloseIdle(ctx, time.Hour); err != nil || !closed {
		t.Errorf("after 61 minutes: closed = %v, err = %v", closed, err)
	}
	if _, err := s.CurrentRoom(ctx); !errors.Is(err, store.ErrNoRoom) {
		t.Errorf("a room is still open: %v", err)
	}
	// It closed the way the admin would have: the open question got its result.
	if got, _ := s.Question(ctx, q.ID); got.Status != vote.Closed || !slices.Equal(got.Counts, []int{0, 1}) {
		t.Errorf("the question that was open: %+v", got)
	}
}

// The staff pages redraw when this number moves. Every change they show must move it, and a
// read must not.
func TestStaffPulse(t *testing.T) {
	s := newStore(t)
	ctx := t.Context()
	mc := newUser(t, s, "Maître", auth.MC)

	last, err := s.StaffPulse(ctx)
	if err != nil {
		t.Fatal(err)
	}
	moved := func(after string) {
		t.Helper()
		now, err := s.StaffPulse(ctx)
		if err != nil {
			t.Fatal(err)
		}
		if now <= last {
			t.Errorf("%s: the staff pulse did not move (%d)", after, now)
		}
		last = now
	}

	room := openRoom(t, s, 10)
	moved("opening a room")
	join(t, s, room, 1)
	moved("a phone joining")
	q := addQuestion(t, s, "Qui ?", "A", "B")
	moved("adding a question")
	s.UpdateQuestion(ctx, q.ID, content(t, "Qui donc ?", "A", "B"))
	moved("editing a question")
	q2 := addQuestion(t, s, "Quoi ?", "A", "B")
	s.Reorder(ctx, []int64{q2.ID, q.ID})
	moved("reordering")
	s.DeleteQuestion(ctx, q2.ID)
	moved("deleting a question")
	push(t, s, q)
	moved("a push")
	cast(t, s, q, 0)
	moved("a vote")
	s.CloseQuestion(ctx, q.ID)
	moved("closing a question")
	s.AskAgain(ctx, q.ID)
	moved("asking again")
	p, _ := s.Propose(ctx, mc.ID, content(t, "Le roi ?", "Oui", "Non"))
	moved("a proposal")
	s.AcceptProposal(ctx, p.ID, nil)
	moved("accepting a proposal")
	p2, _ := s.Propose(ctx, mc.ID, content(t, "La reine ?", "Oui", "Non"))
	s.RejectProposal(ctx, p2.ID)
	moved("rejecting a proposal")
	s.SetLimit(ctx, room.ID, 20)
	moved("changing the limit")
	s.CloseRoom(ctx, room.ID)
	moved("closing the room")

	// Reads leave it alone.
	s.WaitingList(ctx)
	s.History(ctx)
	s.PendingProposals(ctx)
	if now, _ := s.StaffPulse(ctx); now != last {
		t.Errorf("reading moved the staff pulse from %d to %d", last, now)
	}

	// A phone that joins twice is one phone: nothing to redraw the second time.
	room2 := openRoom(t, s, 10)
	join(t, s, room2, 1)
	last, _ = s.StaffPulse(ctx)
	join(t, s, room2, 1)
	if now, _ := s.StaffPulse(ctx); now != last {
		t.Error("a phone joining again moved the staff pulse")
	}
}
