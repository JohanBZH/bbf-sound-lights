// Package store keeps the show in one SQLite file.
//
// The rules live in package vote and know nothing of the database. This package does the other
// half: for each operation it opens a transaction, reads what the rule needs, asks the rule,
// and writes only if the rule agrees. Reading and writing inside one transaction is what makes
// a rule true when two requests arrive together.
package store

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"
	"time"

	// Imported for its side effect only, hence the blank name: when the package loads, it
	// registers itself with database/sql under the name "sqlite". The rest of this package
	// speaks to database/sql, never to the driver, so changing driver is this one line.
	_ "modernc.org/sqlite"
)

// Errors of the store. Refusals decided by a rule come back as the errors of package vote
// (vote.ErrRoomFull, vote.ErrNotOpen, ...), unchanged.
var (
	ErrNotFound        = errors.New("no such question")
	ErrNoRoom          = errors.New("no room is open")
	ErrRoomAlreadyOpen = errors.New("a room is already open")
	ErrWrongCode       = errors.New("no open room has this code")
	ErrNotParticipant  = errors.New("this browser has not joined the room")
	ErrNewerSchema     = errors.New("the database was written by a newer version of this program")
)

// settings is added to the file name and read by the driver each time it opens a connection.
//
//   - busy_timeout: if another program holds the file (a backup, the command that creates the
//     admin), wait up to 5 seconds for it instead of failing at once.
//   - foreign_keys: SQLite only enforces REFERENCES when asked, and it must be asked on every
//     connection.
//   - journal_mode WAL: changes go to a log beside the file first, so a reader never blocks
//     the writer and a crash in the middle of a write leaves the file intact.
//   - synchronous FULL: a commit returns only once the disk has confirmed the write. This is
//     what lets the service say "recorded" to a phone and still be right after a power cut.
//     It costs one disk flush per vote; the load test will say whether the home disk keeps up.
//   - txlock immediate: a transaction takes the write lock when it begins, not at its first
//     write. Otherwise two transactions can both read, then both try to write, and one fails.
const settings = "?_busy_timeout=5000&_foreign_keys=on&_journal_mode=WAL&_synchronous=FULL&_txlock=immediate"

// Store is the open database. Its methods are safe to call from many goroutines at once.
type Store struct {
	db *sql.DB

	// Now gives the current time. It is a field so that a test can replace it and get known
	// dates. Set it before the store is used, never while it is in use.
	Now func() time.Time
}

// Open opens the database file at path, creating it if needed, and brings its tables up to
// the version this program expects.
func Open(ctx context.Context, path string) (*Store, error) {
	if strings.Contains(path, "?") {
		return nil, fmt.Errorf("database path %q must not contain a question mark", path)
	}

	// sql.Open does not touch the file yet: a *sql.DB is a pool that opens connections when
	// they are first needed.
	db, err := sql.Open("sqlite", path+settings)
	if err != nil {
		return nil, fmt.Errorf("open database: %w", err)
	}

	// SQLite allows one writer at a time. With a single connection, database/sql queues the
	// callers itself, in Go, and no request ever meets a locked database. Reads wait in the
	// same queue; each takes well under a millisecond, and the load test will say if the day
	// comes to give reads a pool of their own.
	db.SetMaxOpenConns(1)

	s := &Store{db: db, Now: time.Now}
	if err := migrate(ctx, s, migrationFiles); err != nil {
		db.Close()
		return nil, err
	}
	return s, nil
}

// Close closes the database. Every write already acknowledged is on disk before it returns.
func (s *Store) Close() error {
	return s.db.Close()
}

// Backup writes a complete copy of the database to a new file at path, while the service keeps
// running. Copying the file with cp would not be safe: the latest writes sit in a second file,
// the journal, and a copy taken between two of them can be unusable. VACUUM INTO is SQLite's
// own way: it reads a consistent picture of the data and writes it as one tidy file. It fails
// if the file already exists, so a backup is never overwritten by mistake.
func (s *Store) Backup(ctx context.Context, path string) error {
	if _, err := s.db.ExecContext(ctx, "VACUUM INTO ?", path); err != nil {
		return fmt.Errorf("backup to %s: %w", path, err)
	}
	return nil
}

// Ping answers nil when the database can be read. It is what /healthz will call.
func (s *Store) Ping(ctx context.Context) error {
	var one int
	return s.db.QueryRowContext(ctx, "SELECT 1").Scan(&one)
}

// tx runs fn inside a transaction: everything fn writes is kept if fn returns nil, and nothing
// is kept if it returns an error or panics.
//
// One trap, because there is a single connection: inside fn, always use the tx it receives and
// never s.db. A call on s.db would wait for the connection that this very transaction holds,
// and wait forever.
func (s *Store) tx(ctx context.Context, fn func(tx *sql.Tx) error) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("begin transaction: %w", err)
	}
	// A deferred call runs when the function returns, by any path. After a successful Commit,
	// Rollback does nothing, so this one line covers every early return and every panic.
	defer tx.Rollback()

	if err := fn(tx); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("commit: %w", err)
	}
	return nil
}

// querier is what *sql.DB and *sql.Tx have in common. A helper that takes a querier can run
// alone or as one step of a transaction. Neither type declares that it implements this
// interface: in Go, having the methods is enough.
type querier interface {
	ExecContext(ctx context.Context, query string, args ...any) (sql.Result, error)
	QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error)
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
}

// scanner is what *sql.Row (one row) and *sql.Rows (a list being walked) have in common.
type scanner interface {
	Scan(dest ...any) error
}

// TokenHash is the SHA-256 of a browser's token, in hexadecimal. It is a type of its own so
// that the compiler refuses a raw token where a hash is expected: the only way to get a
// TokenHash from a string variable is HashToken, or a conversion written out in plain sight.
type TokenHash string

// HashToken turns the token a browser holds into what the database stores.
//
// A plain, fast hash is enough here, unlike for passwords: a token is 128 random bits or more,
// so nobody can find it by trying candidates, however fast the hash. Storing the hash means
// that a copy of the database does not let its reader vote in a spectator's place.
func HashToken(token string) TokenHash {
	sum := sha256.Sum256([]byte(token))
	return TokenHash(hex.EncodeToString(sum[:]))
}

func fromUnix(seconds int64) time.Time {
	return time.Unix(seconds, 0).UTC()
}
