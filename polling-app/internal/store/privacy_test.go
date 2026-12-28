package store

import (
	"path/filepath"
	"testing"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/vote"
)

// Closing a room must delete the rows that tie a browser to its votes (W18 in the spec).
// Nothing the package exports can show those rows, which is the point, so this test looks
// into the tables directly.
func TestCloseRoomDeletesWhoVotedWhat(t *testing.T) {
	ctx := t.Context()
	s, err := Open(ctx, filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	defer s.Close()

	rows := func(table string) int {
		t.Helper()
		var n int
		if err := s.db.QueryRow("SELECT COUNT(*) FROM " + table).Scan(&n); err != nil {
			t.Fatalf("count %s: %v", table, err)
		}
		return n
	}
	// ask runs one question from push to close, with one vote from each of two phones.
	ask := func(text string) {
		t.Helper()
		content, err := vote.NewQuestion(text, []string{"Oui", "Non"})
		if err != nil {
			t.Fatal(err)
		}
		q, err := s.AddQuestion(ctx, content)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := s.PushQuestion(ctx, q.ID); err != nil {
			t.Fatal(err)
		}
		for i, token := range []string{"a", "b"} {
			if err := s.Vote(ctx, HashToken(token), q.ID, i); err != nil {
				t.Fatal(err)
			}
		}
		if _, err := s.CloseQuestion(ctx, q.ID); err != nil {
			t.Fatal(err)
		}
	}

	room, err := s.OpenRoom(ctx, "Soirée", 150)
	if err != nil {
		t.Fatal(err)
	}
	for _, token := range []string{"a", "b"} {
		if _, err := s.Join(ctx, room.Code, HashToken(token)); err != nil {
			t.Fatal(err)
		}
	}
	ask("Première ?")
	ask("Deuxième ?")

	// The raw token is never written, only its hash.
	var stored string
	if err := s.db.QueryRow("SELECT token_hash FROM participant LIMIT 1").Scan(&stored); err != nil {
		t.Fatal(err)
	}
	if len(stored) != 64 {
		t.Errorf("stored token %q is not a SHA-256 in hexadecimal", stored)
	}

	if v, p := rows("vote"), rows("participant"); v != 4 || p != 2 {
		t.Fatalf("before closing: %d votes and %d participants, want 4 and 2", v, p)
	}
	if err := s.CloseRoom(ctx, room.ID); err != nil {
		t.Fatalf("close room: %v", err)
	}
	if v, p := rows("vote"), rows("participant"); v != 0 || p != 0 {
		t.Errorf("after closing: %d votes and %d participants left, want none", v, p)
	}
	if q := rows("question"); q != 2 {
		t.Errorf("after closing: %d questions left, want 2: questions and results are kept", q)
	}
}
