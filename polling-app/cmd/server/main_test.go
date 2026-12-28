package main

import (
	"bytes"
	"context"
	"errors"
	"io"
	"net"
	"net/http"
	"net/http/cookiejar"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/auth"
	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/store"
)

// env makes a getenv out of a map, so a test never depends on the real environment.
func env(values map[string]string) func(string) string {
	return func(key string) string { return values[key] }
}

func TestLoadConfig(t *testing.T) {
	cfg, err := loadConfig(env(nil))
	if err != nil {
		t.Fatalf("defaults: %v", err)
	}
	if cfg.addr != "127.0.0.1:8080" || cfg.dbPath != "data/polling.db" || cfg.publicURL.Scheme != "http" {
		t.Errorf("defaults: %+v", cfg)
	}

	cfg, err = loadConfig(env(map[string]string{
		"POLLING_PUBLIC_URL": "https://vote.example.org",
		"POLLING_LOG":        "debug",
	}))
	if err != nil {
		t.Fatalf("production values: %v", err)
	}
	if got := cfg.joinLink("482913"); got != "https://vote.example.org/?code=482913" {
		t.Errorf("join link = %q", got)
	}

	for _, bad := range []map[string]string{
		{"POLLING_PUBLIC_URL": "vote.example.org"}, // no scheme
		{"POLLING_PUBLIC_URL": "ftp://vote.example.org"},
		{"POLLING_LOG": "verbose"},
	} {
		if _, err := loadConfig(env(bad)); err == nil {
			t.Errorf("configuration %v was accepted", bad)
		}
	}
}

// A whole rehearsal from the terminal, on a temporary database.
func TestCommands(t *testing.T) {
	getenv := env(map[string]string{
		"POLLING_DB":         filepath.Join(t.TempDir(), "sub", "show.db"), // the folder is created
		"POLLING_PUBLIC_URL": "https://vote.example.org",
	})
	// do runs one command and returns what it printed.
	do := func(args ...string) (string, error) {
		var out bytes.Buffer
		err := run(t.Context(), args, getenv, &out)
		return out.String(), err
	}
	must := func(args ...string) string {
		t.Helper()
		out, err := do(args...)
		if err != nil {
			t.Fatalf("server %s: %v", strings.Join(args, " "), err)
		}
		return out
	}
	fails := func(wantInError string, args ...string) {
		t.Helper()
		_, err := do(args...)
		if err == nil || !strings.Contains(err.Error(), wantInError) {
			t.Errorf("server %s: error = %v, want one that mentions %q", strings.Join(args, " "), err, wantInError)
		}
	}

	if out := must("status"); !strings.Contains(out, "No room is open") {
		t.Errorf("status before the show: %s", out)
	}
	fails("room is not open", "ask", "Qui ?", "A", "B")
	fails("unknown command", "dance")
	fails("between 10 and 300", "open", "-limit", "5")

	out := must("open", "-limit", "40", "Répétition")
	if !regexp.MustCompile(`Code: \d{6}\n`).MatchString(out) ||
		!regexp.MustCompile(`Link: https://vote\.example\.org/\?code=\d{6}\n`).MatchString(out) {
		t.Errorf("open: %s", out)
	}
	fails("already open", "open")
	fails("2 to 6 options", "ask", "Qui ?", "A")
	fails("no question is on the phones", "close")

	must("ask", "Le roi doit-il partir ?", "Oui", "Non")
	fails("another question is already open", "ask", "Et la reine ?", "Oui", "Non")
	if out := must("status"); !strings.Contains(out, "Le roi doit-il partir ?") || !strings.Contains(out, "0 of 40") {
		t.Errorf("status during a question: %s", out)
	}
	if out := must("close"); !strings.Contains(out, "Aucun vote") {
		t.Errorf("close without votes: %s", out)
	}

	// The question refused above stayed in the waiting list; a new one can be asked.
	must("ask", "Et le fou ?", "Oui", "Non")
	if out := must("cancel"); !strings.Contains(out, "Cancelled: Et le fou ?") {
		t.Errorf("cancel: %s", out)
	}
	if out := must("end"); !strings.Contains(out, "is closed") {
		t.Errorf("end: %s", out)
	}
	fails("no room is open", "end")
	if out := must("help"); !strings.Contains(out, "POLLING_PUBLIC_URL") {
		t.Errorf("help: %s", out)
	}
}

func TestMoreConfig(t *testing.T) {
	cfg, err := loadConfig(env(nil))
	if err != nil {
		t.Fatal(err)
	}
	if cfg.argon != auth.DefaultParams || cfg.roomIdle != 6*time.Hour || cfg.clientAddress != "" {
		t.Errorf("defaults: argon %v, idle %v, client address %q", cfg.argon, cfg.roomIdle, cfg.clientAddress)
	}

	cfg, err = loadConfig(env(map[string]string{
		"POLLING_ARGON2":         "m=32768,t=4,p=1",
		"POLLING_ROOM_IDLE":      "90m",
		"POLLING_CLIENT_ADDRESS": "cf-connecting-ip",
	}))
	if err != nil {
		t.Fatal(err)
	}
	if cfg.argon.Memory != 32768 || cfg.argon.Time != 4 || cfg.roomIdle != 90*time.Minute {
		t.Errorf("read: %+v", cfg)
	}
	// Header names are compared in one spelling, whatever was typed.
	if cfg.clientAddress != "Cf-Connecting-Ip" {
		t.Errorf("client address header = %q", cfg.clientAddress)
	}

	for _, bad := range []map[string]string{
		{"POLLING_ARGON2": "fast"},
		{"POLLING_ARGON2": "m=16,t=1,p=1"}, // far too little memory to slow anyone down
		{"POLLING_ROOM_IDLE": "soon"},
		{"POLLING_ROOM_IDLE": "5s"},
	} {
		if _, err := loadConfig(env(bad)); err == nil {
			t.Errorf("configuration %v was accepted", bad)
		}
	}
}

// typed makes the commands receive a password without a terminal.
func typed(t *testing.T, password string) {
	t.Helper()
	real := askPassword
	askPassword = func(io.Writer) (string, error) { return password, nil }
	t.Cleanup(func() { askPassword = real })
}

func TestAccountCommands(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "show.db")
	getenv := env(map[string]string{"POLLING_DB": dbPath, "POLLING_ARGON2": "m=8192,t=1,p=1"})
	do := func(args ...string) (string, error) {
		var out bytes.Buffer
		err := run(t.Context(), args, getenv, &out)
		return out.String(), err
	}

	typed(t, "onze caract")
	if _, err := do("admin", "Johan"); err == nil || !strings.Contains(err.Error(), "12 characters") {
		t.Errorf("short password: err = %v", err)
	}
	if _, err := do("admin"); err == nil || !strings.Contains(err.Error(), "usage") {
		t.Errorf("no name: err = %v", err)
	}

	typed(t, "une phrase assez longue")
	out, err := do("admin", "Johan")
	if err != nil || !strings.Contains(out, `"Johan" created`) {
		t.Fatalf("create admin: %q, %v", out, err)
	}
	// The password is nowhere in what the command prints.
	if strings.Contains(out, "phrase") {
		t.Errorf("the command printed the password: %s", out)
	}
	if _, err := do("admin", "johan"); err == nil || !strings.Contains(err.Error(), "already has this name") {
		t.Errorf("same name again: err = %v", err)
	}

	// What is stored is an Argon2id record, and it verifies.
	st, err := store.Open(t.Context(), dbPath)
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	hasher, _ := auth.NewHasher(auth.Params{Memory: 8192, Time: 1, Threads: 1}, 1)
	check := func(password string, want bool) {
		t.Helper()
		u, err := st.UserByName(t.Context(), "Johan")
		if err != nil {
			t.Fatal(err)
		}
		if u.Role != auth.Admin || !strings.HasPrefix(u.PasswordHash, "$argon2id$") {
			t.Errorf("stored account: %+v", u)
		}
		if ok, err := hasher.Verify(t.Context(), u.PasswordHash, password); err != nil || ok != want {
			t.Errorf("password %q verifies = %v (%v), want %v", password, ok, err, want)
		}
	}
	check("une phrase assez longue", true)

	// passwd replaces the password and signs the account's devices out.
	u, _ := st.UserByName(t.Context(), "Johan")
	if _, err := st.CreateSession(t.Context(), u.ID, store.HashToken("laptop"), "Linux, Firefox", false); err != nil {
		t.Fatal(err)
	}
	typed(t, "une autre phrase longue")
	if out, err := do("passwd", "Johan"); err != nil || !strings.Contains(out, "signed out") {
		t.Fatalf("passwd: %q, %v", out, err)
	}
	check("une autre phrase longue", true)
	check("une phrase assez longue", false)
	if _, err := st.SessionByToken(t.Context(), store.HashToken("laptop")); !errors.Is(err, store.ErrNoSession) {
		t.Errorf("session after passwd: err = %v, want ErrNoSession", err)
	}
	if _, err := do("passwd", "Personne"); err == nil || !strings.Contains(err.Error(), "no such account") {
		t.Errorf("passwd of nobody: err = %v", err)
	}

	if out, err := do("argon-bench"); err != nil || !strings.Contains(out, "m=8192,t=1,p=1") || !strings.Contains(out, "ms") {
		t.Errorf("argon-bench: %q, %v", out, err)
	}
}

// lockedBuffer lets the test read the log while the service writes it.
type lockedBuffer struct {
	mu  sync.Mutex
	buf bytes.Buffer
}

func (b *lockedBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.Write(p)
}

func (b *lockedBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.String()
}

// The real program, started and stopped as Docker does it: it listens, serves, and on the
// signal ends its streams and returns without an error, well before the ten seconds it grants
// to requests in progress.
func TestServeStartsAndStopsCleanly(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "show.db")
	getenv := env(map[string]string{
		"POLLING_DB":     dbPath,
		"POLLING_ADDR":   "127.0.0.1:0", // any free port
		"POLLING_ARGON2": "m=8192,t=1,p=1",
	})
	typed(t, "une phrase assez longue")
	if err := run(t.Context(), []string{"admin", "Johan"}, getenv, io.Discard); err != nil {
		t.Fatal(err)
	}

	// cancel stands for the signal: main turns SIGTERM into exactly this.
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	logs := &lockedBuffer{}
	done := make(chan error, 1)
	go func() { done <- run(ctx, []string{"serve"}, getenv, logs) }()

	// The address is in the first log line.
	var base string
	deadline := time.Now().Add(5 * time.Second)
	for base == "" {
		if m := regexp.MustCompile(`"addr":"([^"]+)"`).FindStringSubmatch(logs.String()); m != nil {
			base = "http://" + m[1]
		} else if time.Now().After(deadline) {
			t.Fatalf("the service did not start: %s", logs.String())
		} else {
			time.Sleep(5 * time.Millisecond)
		}
	}

	jar, _ := cookiejar.New(nil)
	client := &http.Client{Jar: jar}
	get := func(path string) *http.Response {
		t.Helper()
		resp, err := client.Get(base + path)
		if err != nil {
			t.Fatalf("GET %s: %v", path, err)
		}
		return resp
	}
	if resp := get("/healthz"); resp.StatusCode != 200 {
		t.Fatalf("healthz: %d", resp.StatusCode)
	}

	// Sign in and open a stream: a request that would never end by itself.
	resp, err := client.Post(base+"/api/session", "application/json",
		strings.NewReader(`{"name":"Johan","password":"une phrase assez longue"}`))
	if err != nil || resp.StatusCode != 200 {
		t.Fatalf("sign in: %v, %v", resp, err)
	}
	resp.Body.Close()
	stream := get("/api/admin/events")
	if stream.StatusCode != 200 {
		t.Fatalf("stream: %d", stream.StatusCode)
	}
	first := make([]byte, 16)
	if _, err := io.ReadAtLeast(stream.Body, first, 5); err != nil {
		t.Fatalf("read the stream: %v", err)
	}

	start := time.Now()
	cancel()
	select {
	case err := <-done:
		if err != nil {
			t.Errorf("serve returned an error on a clean stop: %v", err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("the service was still running 5 seconds after being asked to stop")
	}
	if took := time.Since(start); took > 2*time.Second {
		t.Errorf("stopping took %v with one open stream: the stream was waited for instead of ended", took)
	}
	// The stream was ended by the server, not left hanging.
	if _, err := io.ReadAll(stream.Body); err != nil {
		t.Errorf("the stream did not end cleanly: %v", err)
	}
	stream.Body.Close()
	for _, line := range []string{`"msg":"stopping"`, `"msg":"stopped"`} {
		if !strings.Contains(logs.String(), line) {
			t.Errorf("the log lacks %s:\n%s", line, logs.String())
		}
	}
	// The port is free again, and the database can be opened by the next version.
	if _, err := client.Get(base + "/healthz"); err == nil {
		t.Error("the service still answers after stopping")
	}
	st, err := store.Open(t.Context(), dbPath)
	if err != nil {
		t.Fatalf("open the database after the stop: %v", err)
	}
	st.Close()
}

// A port that is taken is an error at start, not a service that looks started.
func TestServeFailsOnATakenPort(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	getenv := env(map[string]string{
		"POLLING_DB":     filepath.Join(t.TempDir(), "show.db"),
		"POLLING_ADDR":   ln.Addr().String(),
		"POLLING_ARGON2": "m=8192,t=1,p=1",
	})
	err = run(t.Context(), []string{"serve"}, getenv, io.Discard)
	if err == nil || !strings.Contains(err.Error(), "address already in use") {
		t.Errorf("err = %v, want address already in use", err)
	}
}

func TestBackup(t *testing.T) {
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "show.db")
	backups := filepath.Join(dir, "backups")
	getenv := env(map[string]string{"POLLING_DB": dbPath, "POLLING_ARGON2": "m=8192,t=1,p=1"})
	do := func(args ...string) (string, error) {
		var out bytes.Buffer
		err := run(t.Context(), args, getenv, &out)
		return out.String(), err
	}

	if _, err := do("open", "Soirée"); err != nil {
		t.Fatal(err)
	}
	if _, err := do("ask", "Le roi doit-il partir ?", "Oui", "Non"); err != nil {
		t.Fatal(err)
	}
	// Older copies and a file that is not one, made by hand rather than by waiting. The
	// names sort by date.
	if err := os.MkdirAll(backups, 0o700); err != nil {
		t.Fatal(err)
	}
	for _, old := range []string{"polling-20260101-000000.db", "polling-20260102-000000.db", "polling-20260103-000000.db", "notes.txt"} {
		if err := os.WriteFile(filepath.Join(backups, old), []byte("x"), 0o600); err != nil {
			t.Fatal(err)
		}
	}

	out, err := do("backup", "-keep", "2", backups)
	if err != nil {
		t.Fatalf("backup: %v", err)
	}
	copied := regexp.MustCompile(`copied to (\S+)`).FindStringSubmatch(out)
	if copied == nil {
		t.Fatalf("backup printed %q", out)
	}

	// The two newest copies are kept, the older ones deleted, other files left alone.
	entries, _ := os.ReadDir(backups)
	var left []string
	for _, e := range entries {
		left = append(left, e.Name())
	}
	slices.Sort(left)
	if want := []string{"notes.txt", "polling-20260103-000000.db", filepath.Base(copied[1])}; !slices.Equal(left, want) {
		t.Errorf("after the clean-up the folder holds %v, want %v", left, want)
	}

	// The copy is a database of its own: it opens, and holds what the original held when
	// it was made, whatever happens to the original afterwards.
	if _, err := do("close"); err != nil {
		t.Fatal(err)
	}
	fromCopy := env(map[string]string{"POLLING_DB": copied[1]})
	var status bytes.Buffer
	if err := run(t.Context(), []string{"status"}, fromCopy, &status); err != nil {
		t.Fatalf("open the copy: %v", err)
	}
	if !strings.Contains(status.String(), "On the phones: Le roi doit-il partir ?") {
		t.Errorf("the copy does not hold the question as it was, open: %s", status.String())
	}

	// Putting the copy back: the question closed since then is open again, and what the
	// journal held of the replaced database is not replayed onto it.
	if out, err := do("status"); err != nil || strings.Contains(out, "On the phones") {
		t.Fatalf("before the restore the question should be closed: %q, %v", out, err)
	}
	if _, err := do("restore", filepath.Join(backups, "notes.txt")); err == nil || !strings.Contains(err.Error(), "not a database") {
		t.Errorf("restore of a file that is not a database: err = %v", err)
	}
	if _, err := do("restore", copied[1]); err != nil {
		t.Fatalf("restore: %v", err)
	}
	if out, err := do("status"); err != nil || !strings.Contains(out, "On the phones: Le roi doit-il partir ?") {
		t.Errorf("after the restore: %q, %v", out, err)
	}
	if _, err := os.Stat(copied[1]); err != nil {
		t.Errorf("the copy itself must stay in the backup folder: %v", err)
	}

	if _, err := do("backup"); err == nil || !strings.Contains(err.Error(), "usage") {
		t.Errorf("backup without a folder: err = %v", err)
	}
}

func TestHealthcheck(t *testing.T) {
	// Nothing listens: the probe fails, which is what makes Docker mark the container
	// unhealthy.
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	free := ln.Addr().String()
	ln.Close()
	down := env(map[string]string{"POLLING_DB": filepath.Join(t.TempDir(), "never-created.db"), "POLLING_ADDR": free})
	if err := run(t.Context(), []string{"healthcheck"}, down, io.Discard); err == nil || !strings.Contains(err.Error(), "does not answer") {
		t.Errorf("probe of nothing: err = %v", err)
	}
	// The probe did not create a database of its own.
	if _, err := os.Stat(down("POLLING_DB")); err == nil {
		t.Error("the health check opened a database")
	}

	// A running service: the probe succeeds, even when the service listens on every address.
	dbPath := filepath.Join(t.TempDir(), "show.db")
	_, port, _ := net.SplitHostPort(free)
	up := env(map[string]string{"POLLING_DB": dbPath, "POLLING_ADDR": "0.0.0.0:" + port, "POLLING_ARGON2": "m=8192,t=1,p=1"})
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	done := make(chan error, 1)
	go func() { done <- run(ctx, []string{"serve"}, up, io.Discard) }()

	var out bytes.Buffer
	deadline := time.Now().Add(5 * time.Second)
	for {
		out.Reset()
		if err = run(t.Context(), []string{"healthcheck"}, up, &out); err == nil || time.Now().After(deadline) {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	if err != nil || strings.TrimSpace(out.String()) != "ok" {
		t.Errorf("probe of a running service: %q, %v", out.String(), err)
	}
	cancel()
	if err := <-done; err != nil {
		t.Errorf("serve: %v", err)
	}
}
