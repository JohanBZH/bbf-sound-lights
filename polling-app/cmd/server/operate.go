package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/store"
)

// healthcheck asks the service running on this machine whether it is well, and fails if it is
// not. The container image holds nothing but this program (no shell, no curl), so the program
// is also its own probe: Docker runs "server healthcheck" every few seconds and reads the exit
// status.
func healthcheck(ctx context.Context, cfg config, out io.Writer) error {
	// The service may listen on every address (0.0.0.0); the probe talks to this machine.
	_, port, err := net.SplitHostPort(cfg.addr)
	if err != nil {
		return fmt.Errorf("POLLING_ADDR %q: %w", cfg.addr, err)
	}
	url := "http://" + net.JoinHostPort("127.0.0.1", port) + "/healthz"

	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return err
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return fmt.Errorf("the service does not answer: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("the service answers %s", resp.Status)
	}
	fmt.Fprintln(out, "ok")
	return nil
}

// restore puts a copy made by backup back in place of the database. It is what going back to
// the previous version needs when the new one has already changed the tables: the previous
// program refuses a database newer than itself.
//
// The service must be stopped. Nothing here can check it from another container, so the
// deployment script is what guarantees it.
func restore(cfg config, args []string, out io.Writer) error {
	if len(args) != 1 {
		return errors.New("usage: server restore FILE")
	}
	from, err := os.Open(args[0])
	if err != nil {
		return fmt.Errorf("open the copy: %w", err)
	}
	defer from.Close()

	// Every SQLite file starts with these sixteen bytes. The check catches the wrong file
	// given by mistake before the real database is touched.
	const magic = "SQLite format 3\x00"
	head := make([]byte, len(magic))
	if _, err := io.ReadFull(from, head); err != nil || string(head) != magic {
		return fmt.Errorf("%s is not a database file", args[0])
	}
	if _, err := from.Seek(0, io.SeekStart); err != nil {
		return err
	}

	// Written beside the database first, then renamed over it: a rename within one folder
	// is a single step, so the database is at every moment either the old one or the new
	// one, never half of each.
	incoming := cfg.dbPath + ".restoring"
	to, err := os.OpenFile(incoming, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0o600)
	if err != nil {
		return fmt.Errorf("write beside the database: %w", err)
	}
	if _, err = io.Copy(to, from); err == nil {
		err = to.Sync() // on the disk, not only in the system's memory
	}
	if closeErr := to.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		os.Remove(incoming)
		return fmt.Errorf("copy: %w", err)
	}

	// The journal and its index belong to the database being replaced. Left behind, SQLite
	// would replay them onto the restored file.
	for _, suffix := range []string{"-wal", "-shm"} {
		if err := os.Remove(cfg.dbPath + suffix); err != nil && !errors.Is(err, os.ErrNotExist) {
			os.Remove(incoming)
			return fmt.Errorf("remove the old journal: %w", err)
		}
	}
	if err := os.Rename(incoming, cfg.dbPath); err != nil {
		return fmt.Errorf("put the copy in place: %w", err)
	}
	fmt.Fprintf(out, "Database restored from %s\n", args[0])
	return nil
}

const backupPrefix = "polling-"

// backup writes a copy of the database into a folder and deletes the oldest copies beyond the
// number to keep. It can run while the service is up: see store.Backup.
func backup(ctx context.Context, _ config, st *store.Store, args []string, out io.Writer) error {
	flags := flag.NewFlagSet("backup", flag.ContinueOnError)
	keep := flags.Int("keep", 14, "how many copies to keep in the folder")
	if err := flags.Parse(args); err != nil {
		return err
	}
	if flags.NArg() != 1 || *keep < 1 {
		return errors.New("usage: server backup [-keep N] DIR, with N of 1 or more")
	}
	dir := flags.Arg(0)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return fmt.Errorf("create the backup folder: %w", err)
	}

	// The name sorts by date, which is what the clean-up below relies on.
	name := backupPrefix + st.Now().UTC().Format("20060102-150405") + ".db"
	path := filepath.Join(dir, name)
	if err := st.Backup(ctx, path); err != nil {
		return err
	}
	fmt.Fprintf(out, "Database copied to %s\n", path)

	entries, err := os.ReadDir(dir)
	if err != nil {
		return err
	}
	var copies []string
	for _, entry := range entries {
		if n := entry.Name(); !entry.IsDir() && strings.HasPrefix(n, backupPrefix) && strings.HasSuffix(n, ".db") {
			copies = append(copies, n)
		}
	}
	slices.Sort(copies)
	for len(copies) > *keep {
		if err := os.Remove(filepath.Join(dir, copies[0])); err != nil {
			return fmt.Errorf("delete an old copy: %w", err)
		}
		fmt.Fprintf(out, "Old copy %s deleted\n", copies[0])
		copies = copies[1:]
	}
	return nil
}
