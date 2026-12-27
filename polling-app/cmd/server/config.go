package main

import (
	"fmt"
	"log/slog"
	"net/url"
)

// config is everything that differs between a laptop and the server. It comes from the
// environment and from nowhere else: the same program runs in both places, and nothing that
// is specific to one of them (a domain, a path, later a secret) is ever written in the code
// or committed.
type config struct {
	dbPath    string     // POLLING_DB
	addr      string     // POLLING_ADDR
	publicURL *url.URL   // POLLING_PUBLIC_URL
	contact   string     // POLLING_CONTACT
	logLevel  slog.Level // POLLING_LOG
}

// loadConfig reads the configuration through getenv, which is os.Getenv in the real program
// and a map lookup in the tests.
func loadConfig(getenv func(string) string) (config, error) {
	or := func(key, fallback string) string {
		if v := getenv(key); v != "" {
			return v
		}
		return fallback
	}

	cfg := config{
		dbPath: or("POLLING_DB", "data/polling.db"),
		// 127.0.0.1 and not 0.0.0.0: by default the service only answers programs on the
		// same machine. Opening it to the network is a decision, taken by setting the
		// variable.
		addr:    or("POLLING_ADDR", "127.0.0.1:8080"),
		contact: getenv("POLLING_CONTACT"),
	}

	raw := or("POLLING_PUBLIC_URL", "http://localhost:8080")
	u, err := url.Parse(raw)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return config{}, fmt.Errorf("POLLING_PUBLIC_URL must look like https://example.org, got %q", raw)
	}
	cfg.publicURL = u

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

// joinLink is the address a QR code will carry.
func (c config) joinLink(code string) string {
	u := *c.publicURL // a copy: the configuration itself is not modified
	u.Path = "/"
	u.RawQuery = url.Values{"code": {code}}.Encode()
	return u.String()
}
