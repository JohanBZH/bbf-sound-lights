// Command server is the secret vote service, and the few terminal commands that go with it.
//
//	server serve      run the web service (also what runs when no command is given)
//	server open       open a room and print its code
//	server ask        add a question and send it to the phones
//	server close      close the question that is on the phones and print the result
//	server cancel     withdraw it instead
//	server end        close the room
//	server status     show where the show stands
//
// The commands other than serve write to the database file directly, next to a running
// service or without one. They are here so that a show can be rehearsed before the admin
// pages exist.
package main

import (
	"context"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/httpapi"
	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/hub"
	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/store"
)

// main does one thing: turn an error into an exit code. Everything else is in run, which can
// return an error like any function, lets its deferred calls happen, and can be called from a
// test. os.Exit ends the program on the spot and skips deferred calls, so it appears only here.
func main() {
	if err := run(context.Background(), os.Args[1:], os.Getenv, os.Stdout); err != nil {
		fmt.Fprintln(os.Stderr, "error:", err)
		os.Exit(1)
	}
}

func run(ctx context.Context, args []string, getenv func(string) string, out io.Writer) error {
	cfg, err := loadConfig(getenv)
	if err != nil {
		return err
	}

	command := "serve"
	if len(args) > 0 {
		command, args = args[0], args[1:]
	}
	if command == "help" || command == "-h" || command == "--help" {
		fmt.Fprint(out, usage)
		return nil
	}
	do, known := commands[command]
	if !known {
		return fmt.Errorf("unknown command %q\n\n%s", command, usage)
	}

	// The folder of the database is created if needed, readable by this user only.
	if err := os.MkdirAll(filepath.Dir(cfg.dbPath), 0o700); err != nil {
		return fmt.Errorf("create the database folder: %w", err)
	}
	st, err := store.Open(ctx, cfg.dbPath)
	if err != nil {
		return err
	}
	defer st.Close()

	return do(ctx, cfg, st, args, out)
}

// watchInterval is how often the hub looks at the database for a change. It is the longest a
// phone can wait before being told, on top of the network.
const watchInterval = 250 * time.Millisecond

// serve runs the web service until the program is stopped.
func serve(ctx context.Context, cfg config, st *store.Store, _ []string, out io.Writer) error {
	// Logs are lines of JSON on the standard output: one event per line, with named fields.
	// A container platform collects the standard output by itself, and a line of JSON can
	// be searched by field instead of by guessing at a text.
	logger := slog.New(slog.NewJSONHandler(out, &slog.HandlerOptions{Level: cfg.logLevel}))

	// The hub, and the goroutine that keeps it informed. "go" starts the call in a new
	// goroutine and moves on at once; cancelling ctx is what ends it.
	h := hub.New()
	go h.Watch(ctx, watchInterval,
		func(ctx context.Context) (hub.Event, error) {
			room, version, open, err := st.Pulse(ctx)
			return hub.Event{Room: room, Version: version, Open: open}, err
		},
		func(err error) {
			if err != nil {
				logger.Error("watching the database for changes", "error", err)
			} else {
				logger.Info("watching the database for changes: working again")
			}
		})

	api, err := httpapi.New(httpapi.Config{
		Store:         st,
		Hub:           h,
		Logger:        logger,
		SecureCookies: cfg.publicURL.Scheme == "https",
		Contact:       cfg.contact,
	})
	if err != nil {
		return err
	}

	srv := &http.Server{
		Addr:    cfg.addr,
		Handler: api,
		// Without these, a client that sends its request one byte a minute, or never reads
		// the answer, holds a connection for ever. The event stream is the one response
		// that must outlive them; its handler lifts them for itself.
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      15 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	logger.Info("listening", "addr", cfg.addr, "public_url", cfg.publicURL.String(), "database", cfg.dbPath)
	// ListenAndServe only returns when the server stops, always with an error. Stopping
	// cleanly on a signal (finish the votes in flight, then close) is a later step.
	return srv.ListenAndServe()
}
