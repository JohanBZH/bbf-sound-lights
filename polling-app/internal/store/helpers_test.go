// Like the tests of package vote, these only use what the package exports.
package store_test

import (
	"fmt"
	"path/filepath"
	"testing"
	"time"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/store"
	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/vote"
)

// showTime is what the clock of every test store says.
var showTime = time.Date(2027, time.January, 15, 20, 30, 0, 0, time.UTC)

// newStore opens a store on a real database file in a folder that the testing package deletes
// when the test ends. Every test gets its own file, so tests cannot disturb one another.
func newStore(t *testing.T) *store.Store {
	t.Helper() // a failure below is reported at the line of the test that called newStore
	return openAt(t, filepath.Join(t.TempDir(), "test.db"))
}

func openAt(t *testing.T, path string) *store.Store {
	t.Helper()
	s, err := store.Open(t.Context(), path)
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	s.Now = func() time.Time { return showTime }
	t.Cleanup(func() { s.Close() })
	return s
}

// phone returns the token hash of the n-th made-up phone.
func phone(n int) store.TokenHash {
	return store.HashToken(fmt.Sprintf("phone-%d", n))
}

func openRoom(t *testing.T, s *store.Store, limit int) store.Room {
	t.Helper()
	room, err := s.OpenRoom(t.Context(), "Soirée du 15", limit)
	if err != nil {
		t.Fatalf("open room: %v", err)
	}
	return room
}

// join lets phones 0 to n-1 into the room.
func join(t *testing.T, s *store.Store, room store.Room, n int) {
	t.Helper()
	for i := range n {
		if _, err := s.Join(t.Context(), room.Code, phone(i)); err != nil {
			t.Fatalf("phone %d joins: %v", i, err)
		}
	}
}

func addQuestion(t *testing.T, s *store.Store, text string, options ...string) store.Question {
	t.Helper()
	content, err := vote.NewQuestion(text, options)
	if err != nil {
		t.Fatalf("question %q: %v", text, err)
	}
	q, err := s.AddQuestion(t.Context(), content)
	if err != nil {
		t.Fatalf("add question: %v", err)
	}
	return q
}

func push(t *testing.T, s *store.Store, q store.Question) store.Question {
	t.Helper()
	pushed, err := s.PushQuestion(t.Context(), q.ID)
	if err != nil {
		t.Fatalf("push question: %v", err)
	}
	return pushed
}

// cast records one vote per choice given: phone 0 votes choices[0], phone 1 votes choices[1]...
func cast(t *testing.T, s *store.Store, q store.Question, choices ...int) {
	t.Helper()
	for i, choice := range choices {
		if err := s.Vote(t.Context(), phone(i), q.ID, choice); err != nil {
			t.Fatalf("phone %d votes %d: %v", i, choice, err)
		}
	}
}

func counts(t *testing.T, s *store.Store, q store.Question) []int {
	t.Helper()
	c, err := s.Counts(t.Context(), q.ID)
	if err != nil {
		t.Fatalf("counts: %v", err)
	}
	return c
}

func version(t *testing.T, s *store.Store) int64 {
	t.Helper()
	room, err := s.CurrentRoom(t.Context())
	if err != nil {
		t.Fatalf("current room: %v", err)
	}
	return room.Version
}
