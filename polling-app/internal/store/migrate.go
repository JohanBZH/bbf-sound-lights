package store

import (
	"context"
	"database/sql"
	"embed"
	"fmt"
	"io/fs"
	"slices"
	"strings"
)

// The line below is an instruction to the compiler: copy the files that match into the
// program. The database tables therefore travel inside the binary, and a server only ever
// receives one file.
//
//go:embed migrations/*.sql
var migrationFiles embed.FS

// migrate brings the database to the version this program expects.
//
// The tables are not described once, as they should be today, but as an ordered list of
// changes: 0001 creates the first tables, 0002 will add the accounts, and so on. SQLite keeps
// one free number in the file, user_version; here it holds how many changes were applied.
// Starting the program applies the missing ones, in order, each in its own transaction. So the
// same code creates an empty database and upgrades the one that holds last season's results.
//
// Two rules follow. A migration that has been deployed is never edited, since databases that
// already ran it would not see the edit: a correction is a new file. And a program meeting a
// version higher than it knows stops, rather than write to tables it does not understand.
// That happens when a deployment is rolled back after it migrated, which is why the
// deployment script must copy the database before it starts the new version.
//
// files is a parameter, and an interface, so that a test can pass a made-up list.
func migrate(ctx context.Context, s *Store, files fs.FS) error {
	names, err := fs.Glob(files, "migrations/*.sql")
	if err != nil {
		return fmt.Errorf("list migrations: %w", err)
	}
	slices.Sort(names)
	for i, name := range names {
		// 0001_..., 0002_...: the number in the name must be the place in the list. This
		// catches two files with the same number, or a gap, the first time the tests run.
		if want := fmt.Sprintf("migrations/%04d_", i+1); !strings.HasPrefix(name, want) {
			return fmt.Errorf("migration %q should start with %q", name, want)
		}
	}

	var have int
	if err := s.db.QueryRowContext(ctx, "PRAGMA user_version").Scan(&have); err != nil {
		return fmt.Errorf("read schema version: %w", err)
	}
	if have > len(names) {
		return fmt.Errorf("%w: it is at version %d, this program knows %d",
			ErrNewerSchema, have, len(names))
	}

	for i := have; i < len(names); i++ {
		body, err := fs.ReadFile(files, names[i])
		if err != nil {
			return fmt.Errorf("read %s: %w", names[i], err)
		}
		err = s.tx(ctx, func(tx *sql.Tx) error {
			if _, err := tx.ExecContext(ctx, string(body)); err != nil {
				return err
			}
			// A PRAGMA cannot take a "?" parameter. Building SQL with Sprintf is the thing
			// never to do with a value that comes from outside; this one is a loop counter.
			_, err := tx.ExecContext(ctx, fmt.Sprintf("PRAGMA user_version = %d", i+1))
			return err
		})
		if err != nil {
			return fmt.Errorf("apply %s: %w", names[i], err)
		}
	}
	return nil
}
