// These tests are in package store itself, not store_test: they look at things the package
// does not export (the migrate function, the raw connection).
package store

import (
	"context"
	"database/sql"
	"errors"
	"path/filepath"
	"testing"
	"testing/fstest"
	"time"
)

// rawStore opens a database file without creating any table.
func rawStore(t *testing.T, path string) *Store {
	t.Helper()
	db, err := sql.Open("sqlite", path+settings)
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	db.SetMaxOpenConns(1)
	t.Cleanup(func() { db.Close() })
	return &Store{db: db, Now: time.Now}
}

func schemaVersion(t *testing.T, s *Store) int {
	t.Helper()
	var v int
	if err := s.db.QueryRow("PRAGMA user_version").Scan(&v); err != nil {
		t.Fatalf("read version: %v", err)
	}
	return v
}

func tableExists(t *testing.T, s *Store, name string) bool {
	t.Helper()
	var found bool
	err := s.db.QueryRow(
		"SELECT EXISTS (SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?)", name).Scan(&found)
	if err != nil {
		t.Fatalf("look for table %s: %v", name, err)
	}
	return found
}

// file makes one made-up migration file. fstest.MapFS is a file system held in memory; it
// satisfies the same fs.FS interface as the files compiled into the program.
func file(sql string) *fstest.MapFile {
	return &fstest.MapFile{Data: []byte(sql)}
}

func TestSettingsReachTheConnection(t *testing.T) {
	s, err := Open(t.Context(), filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	defer s.Close()

	tests := []struct{ pragma, want string }{
		{"foreign_keys", "1"},
		{"journal_mode", "wal"},
		{"synchronous", "2"}, // 2 is FULL
		{"busy_timeout", "5000"},
	}
	for _, tt := range tests {
		var got string
		if err := s.db.QueryRow("PRAGMA " + tt.pragma).Scan(&got); err != nil {
			t.Fatalf("PRAGMA %s: %v", tt.pragma, err)
		}
		if got != tt.want {
			t.Errorf("PRAGMA %s = %s, want %s", tt.pragma, got, tt.want)
		}
	}
}

func TestOpenTwiceMigratesOnce(t *testing.T) {
	path := filepath.Join(t.TempDir(), "test.db")
	for range 2 {
		s, err := Open(t.Context(), path)
		if err != nil {
			t.Fatalf("open: %v", err)
		}
		if v := schemaVersion(t, s); v != 3 {
			t.Errorf("schema version = %d, want 3 (three migration files)", v)
		}
		if !tableExists(t, s, "vote") {
			t.Error("table vote is missing")
		}
		s.Close()
	}
}

func TestMigrateAppliesOnlyWhatIsMissing(t *testing.T) {
	s := rawStore(t, filepath.Join(t.TempDir(), "test.db"))
	ctx := context.Background()

	one := fstest.MapFS{"migrations/0001_a.sql": file("CREATE TABLE a (x INTEGER);")}
	if err := migrate(ctx, s, one); err != nil {
		t.Fatalf("first version: %v", err)
	}
	if _, err := s.db.Exec("INSERT INTO a (x) VALUES (42)"); err != nil {
		t.Fatalf("insert: %v", err)
	}

	// The next version of the program ships one more file. Running 0001 again would fail
	// (the table exists), so success shows it was skipped.
	two := fstest.MapFS{
		"migrations/0001_a.sql": file("CREATE TABLE a (x INTEGER);"),
		"migrations/0002_b.sql": file("ALTER TABLE a ADD COLUMN y TEXT; CREATE TABLE b (x INTEGER);"),
	}
	if err := migrate(ctx, s, two); err != nil {
		t.Fatalf("second version: %v", err)
	}
	if v := schemaVersion(t, s); v != 2 {
		t.Errorf("schema version = %d, want 2", v)
	}
	var x int
	if err := s.db.QueryRow("SELECT x FROM a WHERE y IS NULL").Scan(&x); err != nil || x != 42 {
		t.Errorf("the row written before the upgrade: x = %d, err = %v", x, err)
	}
}

// A migration that fails halfway must leave nothing behind: neither its first statements nor
// a version number that would make the next start skip it.
func TestAFailedMigrationLeavesNoTrace(t *testing.T) {
	s := rawStore(t, filepath.Join(t.TempDir(), "test.db"))
	files := fstest.MapFS{
		"migrations/0001_a.sql": file("CREATE TABLE a (x INTEGER);"),
		"migrations/0002_b.sql": file("CREATE TABLE b (x INTEGER); CREATE TABLE a (x INTEGER);"),
	}
	if err := migrate(context.Background(), s, files); err == nil {
		t.Fatal("the second migration creates a table that exists: an error was expected")
	}
	if v := schemaVersion(t, s); v != 1 {
		t.Errorf("schema version = %d, want 1", v)
	}
	if !tableExists(t, s, "a") {
		t.Error("table a, from the migration that succeeded, is gone")
	}
	if tableExists(t, s, "b") {
		t.Error("table b, from the migration that failed, was kept")
	}
}

func TestMigrateRefusesANewerDatabase(t *testing.T) {
	path := filepath.Join(t.TempDir(), "test.db")
	s := rawStore(t, path)
	if _, err := s.db.Exec("PRAGMA user_version = 99"); err != nil {
		t.Fatalf("set version: %v", err)
	}
	s.db.Close()

	if _, err := Open(t.Context(), path); !errors.Is(err, ErrNewerSchema) {
		t.Errorf("error = %v, want ErrNewerSchema", err)
	}
}

func TestMigrateChecksTheFileNumbers(t *testing.T) {
	s := rawStore(t, filepath.Join(t.TempDir(), "test.db"))
	gap := fstest.MapFS{
		"migrations/0001_a.sql": file("CREATE TABLE a (x INTEGER);"),
		"migrations/0003_c.sql": file("CREATE TABLE c (x INTEGER);"),
	}
	if err := migrate(context.Background(), s, gap); err == nil {
		t.Error("a gap in the numbering was accepted")
	}
	if tableExists(t, s, "a") {
		t.Error("a migration ran although the list was wrong")
	}
}

// The rules "one open room" and "one open question" are also held by the database. These
// statements go around the Go code on purpose, to check the last line of defence.
func TestTheDatabaseHoldsTheInvariants(t *testing.T) {
	s, err := Open(t.Context(), filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	defer s.Close()

	const room = `INSERT INTO room (name, code, status, max_participants, created_at, last_activity_at)
	              VALUES ('r', '000000', ?, 150, 0, 0)`
	const question = `INSERT INTO question (text, options, position, status, created_at)
	                  VALUES ('q', '["a","b"]', 1, ?, 0)`

	must := func(query string, args ...any) {
		t.Helper()
		if _, err := s.db.Exec(query, args...); err != nil {
			t.Fatalf("%s: %v", query, err)
		}
	}
	refused := func(what, query string, args ...any) {
		t.Helper()
		if _, err := s.db.Exec(query, args...); err == nil {
			t.Errorf("the database accepted %s", what)
		}
	}

	must(room, "open")
	must(room, "closed")
	must(room, "closed") // any number of closed rooms
	refused("a second open room", room, "open")
	refused("a room status that does not exist", room, "paused")

	must(question, "open")
	must(question, "waiting")
	must(question, "waiting")
	refused("a second open question", question, "open")
	refused("a question status that does not exist", question, "archived")

	refused("a vote on a question that does not exist",
		"INSERT INTO vote (question, token_hash, option_index, updated_at) VALUES (999, 't', 0, 0)")
	refused("text in a number column",
		"INSERT INTO vote (question, token_hash, option_index, updated_at) VALUES (1, 't', 'abc', 0)")
}
