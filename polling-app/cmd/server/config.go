package main

import (
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"time"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/auth"
)

// config is everything that differs between a laptop and the server. It is read from the
// environment and from nowhere else: the same program, built once, runs in both places, and
// the address of the site never appears in the code.
type config struct {
	dbPath        string        // POLLING_DB
	addr          string        // POLLING_ADDR
	publicURL     *url.URL      // POLLING_PUBLIC_URL
	clientAddress string        // POLLING_CLIENT_ADDRESS
	contact       string        // POLLING_CONTACT
	argon         auth.Params   // POLLING_ARGON2
	roomIdle      time.Duration // POLLING_ROOM_IDLE
	logLevel      slog.Level    // POLLING_LOG
}

// loadConfig takes a function instead of calling os.Getenv itself, so that a test can hand it
// a map and never touch the real environment.
func loadConfig(getenv func(string) string) (config, error) {
	or := func(key, fallback string) string {
		if v := getenv(key); v != "" {
			return v
		}
		return fallback
	}

	cfg := config{
		// Relative to the folder the program is started from.
		dbPath: or("POLLING_DB", "data/polling.db"),
		// 127.0.0.1 means "this machine only". In the container the address is 0.0.0.0
		// and the Compose file decides who can reach it.
		addr:    or("POLLING_ADDR", "127.0.0.1:8080"),
		contact: getenv("POLLING_CONTACT"),
		// Stored in the form net/http compares headers in, such as Cf-Connecting-Ip.
		clientAddress: http.CanonicalHeaderKey(getenv("POLLING_CLIENT_ADDRESS")),
	}

	raw := or("POLLING_PUBLIC_URL", "http://localhost:8080")
	u, err := url.Parse(raw)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return config{}, fmt.Errorf("POLLING_PUBLIC_URL must look like https://example.org, got %q", raw)
	}
	cfg.publicURL = u

	if cfg.argon, err = auth.ParseParams(or("POLLING_ARGON2", auth.DefaultParams.String())); err != nil {
		return config{}, fmt.Errorf("POLLING_ARGON2: %w", err)
	}

	raw = or("POLLING_ROOM_IDLE", "6h")
	if cfg.roomIdle, err = time.ParseDuration(raw); err != nil || cfg.roomIdle < time.Minute {
		return config{}, fmt.Errorf("POLLING_ROOM_IDLE must be a duration of a minute or more such as 6h, got %q", raw)
	}

	switch level := or("POLLING_LOG", "info"); level {
	case "info":
		cfg.logLevel = slog.LevelInfo
	case "debug":
		cfg.logLevel = slog.LevelDebug
	default:
		return config{}, fmt.Errorf("POLLING_LOG must be info or debug, got %q", level)
	}
	return cfg, nil
}

// joinLink is the address a QR code leads to: the public address with the code in it.
func (c config) joinLink(code string) string {
	u := *c.publicURL // a copy: the configuration itself is not modified
	u.Path = "/"
	u.RawQuery = url.Values{"code": {code}}.Encode()
	return u.String()
}
