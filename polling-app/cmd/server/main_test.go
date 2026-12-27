package main

import (
	"bytes"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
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
