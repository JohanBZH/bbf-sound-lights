// Command server is the web vote service: one program that serves the pages, the interface
// and the event streams, and that also offers a few commands to prepare and run it from a
// terminal. Run "server help" for the list.
package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/auth"
	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/httpapi"
	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/hub"
	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/store"
)

// version is what the status page shows. The build that makes the container replaces it with
// the commit it was built from:
//
//	go build -ldflags "-X main.version=3f9a1c2" ./cmd/server
var version = "dev"

func main() {
	// The context is cancelled when the program is asked to stop: Ctrl-C in a terminal
	// (SIGINT), or "docker stop" (SIGTERM). Everything long-lived watches it. Without this,
	// either signal kills the program on the spot, in the middle of whatever it was doing.
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	// main does nothing but call run and turn its error into an exit status. Everything run
	// needs from outside comes in as arguments, so a test can call run directly with its
	// own.
	if err := run(ctx, os.Args[1:], os.Getenv, os.Stdout); err != nil {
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
	// The health check must not open the database: it runs every few seconds next to the
	// service, and its whole point is to ask the service, not to look for itself.
	if command == "healthcheck" {
		return healthcheck(ctx, cfg, out)
	}
	// Putting a copy back replaces the file itself, so it cannot go through the open
	// database either.
	if command == "restore" {
		return restore(cfg, args, out)
	}
	do, known := commands[command]
	if !known {
		return fmt.Errorf("unknown command %q\n\n%s", command, usage)
	}

	// 0700: the folder holds the database, readable by the service's own user only.
	if err := os.MkdirAll(filepath.Dir(cfg.dbPath), 0o700); err != nil {
		return fmt.Errorf("create the database folder: %w", err)
	}
	// The database is opened without the context of the signal: the last thing a stopping
	// service does is finish its requests, which still need it.
	st, err := store.Open(context.WithoutCancel(ctx), cfg.dbPath)
	if err != nil {
		return err
	}
	defer st.Close()

	return do(ctx, cfg, st, args, out)
}

const (
	// watchInterval is how often the database is looked at for changes to announce. It is
	// the longest a phone can wait to hear of a push, on top of the network.
	watchInterval = 250 * time.Millisecond
	// stopWait is how long requests in progress are given to finish when the service stops.
	stopWait = 10 * time.Second
	// passwordsAtOnce is how many passwords may be checked at the same time; each check
	// takes the memory set by POLLING_ARGON2.
	passwordsAtOnce = 2
)

func serve(ctx context.Context, cfg config, st *store.Store, _ []string, out io.Writer) error {
	// One JSON object per line: readable by eye, and by any tool that collects logs.
	logger := slog.New(slog.NewJSONHandler(out, &slog.HandlerOptions{Level: cfg.logLevel}))

	hasher, err := auth.NewHasher(cfg.argon, passwordsAtOnce)
	if err != nil {
		return err
	}

	// Two hubs, two counters watched. Whoever changes the state (a handler, a terminal
	// command, the housekeeping below) only writes to the database; these loops notice
	// and tell the open streams.
	watching := func(what string) func(error) {
		return func(err error) {
			if err != nil {
				logger.Error("watching the database: "+what, "error", err)
			} else {
				logger.Info("watching the database: " + what + ": working again")
			}
		}
	}
	phones, staff := hub.New(), hub.New()
	go phones.Watch(ctx, watchInterval, func(ctx context.Context) (hub.Event, error) {
		room, version, open, err := st.Pulse(ctx)
		return hub.Event{Room: room, Version: version, Open: open}, err
	}, watching("public state"))
	go staff.Watch(ctx, watchInterval, func(ctx context.Context) (hub.Event, error) {
		version, err := st.StaffPulse(ctx)
		return hub.Event{Version: version}, err
	}, watching("staff state"))

	go housekeeping(ctx, st, cfg.roomIdle, logger)

	api, err := httpapi.New(httpapi.Config{
		Store:         st,
		Hub:           phones,
		Staff:         staff,
		Hasher:        hasher,
		Logger:        logger,
		PublicURL:     cfg.publicURL,
		ClientAddress: cfg.clientAddress,
		Contact:       cfg.contact,
		Version:       version,
		DatabasePath:  cfg.dbPath,
	})
	if err != nil {
		return err
	}

	srv := &http.Server{
		Handler: api,
		// Without limits, a client that sends its request one byte a minute keeps a
		// connection, and the goroutine that serves it, for as long as it likes. The event
		// stream, which must outlive WriteTimeout, sets its own limit at each write.
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      15 * time.Second,
		IdleTimeout:       60 * time.Second,
		MaxHeaderBytes:    32 << 10,
		// What the HTTP library itself has to say (a panic in a handler, a broken
		// connection) goes to the same log, in the same format.
		ErrorLog: slog.NewLogLogger(logger.Handler(), slog.LevelWarn),
	}
	// A stream never ends by itself, and Shutdown waits for every request to end.
	srv.RegisterOnShutdown(api.EndStreams)

	// Listening is done by hand, before serving, for two reasons: a port already in use is
	// reported at once as an error of this function, and the address actually obtained is
	// known (with ":0" the system picks a free port, which the tests use).
	ln, err := net.Listen("tcp", cfg.addr)
	if err != nil {
		return err
	}
	logger.Info("listening", "addr", ln.Addr().String(), "public_url", cfg.publicURL.String(),
		"database", cfg.dbPath, "version", version)

	// Serve blocks until the server stops, so it runs in its own goroutine and reports
	// through a channel. This goroutine then waits for whichever comes first: the server
	// failing, or the signal to stop.
	failed := make(chan error, 1)
	go func() { failed <- srv.Serve(ln) }()

	select {
	case err := <-failed:
		return err
	case <-ctx.Done():
	}

	// Stopping politely: no new connection is accepted, the streams are ended, and the
	// requests in progress get a moment to finish. A vote being recorded at this instant
	// is recorded and acknowledged, not cut in two.
	logger.Info("stopping")
	wait, cancel := context.WithTimeout(context.Background(), stopWait)
	defer cancel()
	if err := srv.Shutdown(wait); err != nil {
		srv.Close()
		return fmt.Errorf("requests still running after %s were cut: %w", stopWait, err)
	}
	if err := <-failed; !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	logger.Info("stopped")
	return nil
}

// housekeeping does, once a minute, the two things that must happen even when nobody asks: it
// closes a room that was forgotten open, and deletes the sessions that have expired.
func housekeeping(ctx context.Context, st *store.Store, idle time.Duration, logger *slog.Logger) {
	tick := time.NewTicker(time.Minute)
	defer tick.Stop()
	for {
		if closed, err := st.CloseIdle(ctx, idle); err != nil {
			if ctx.Err() == nil {
				logger.Error("housekeeping: idle room", "error", err)
			}
		} else if closed {
			logger.Info("room closed by itself", "idle_for", idle.String())
		}
		if n, err := st.PurgeSessions(ctx); err != nil {
			if ctx.Err() == nil {
				logger.Error("housekeeping: expired sessions", "error", err)
			}
		} else if n > 0 {
			logger.Info("expired sessions deleted", "count", n)
		}

		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
	}
}
