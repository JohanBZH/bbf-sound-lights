// Package httpapi is the door of the service: it turns HTTP requests into calls to the store,
// and what the store answers into HTTP responses. It decides nothing about the vote itself.
//
// A handler here always has the same shape: read the request, call the store, write the
// answer. If a handler starts to contain a rule ("a vote is refused when..."), the rule is in
// the wrong package.
package httpapi

import (
	"fmt"
	"html/template"
	"log/slog"
	"net/http"
	"time"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/hub"
	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/store"
)

// Config is what the server needs from outside.
type Config struct {
	Store  *store.Store
	Hub    *hub.Hub
	Logger *slog.Logger

	// Heartbeat is how often an idle event stream is written to, so that nothing between
	// the service and the phone takes the silence for a dead connection. Zero means 20
	// seconds; the tests use a few milliseconds.
	Heartbeat time.Duration

	// SecureCookies marks the cookies "HTTPS only". True in production; false on a laptop,
	// where the pages are served over plain HTTP and the browser would drop such a cookie.
	SecureCookies bool

	// Contact is a line shown at the bottom of the privacy page, such as a name and a way
	// to reach it. Empty leaves the paragraph out.
	Contact string
}

// Server holds what the handlers share. It is created once and never changes afterwards,
// which is why many requests can use it at the same time without any lock.
type Server struct {
	store     *store.Store
	hub       *hub.Hub
	log       *slog.Logger
	secure    bool
	contact   string
	heartbeat time.Duration

	pages  map[string]*template.Template
	assets string // the address prefix of the static files, with their version in it

	handler http.Handler
}

// route is one line of the table below.
type route struct {
	pattern string // method and path, in the syntax of http.ServeMux
	handle  http.HandlerFunc
}

// routes is the whole public surface of the service, in one place. Step 7 adds a test that
// compares this table with api/openapi.yaml.
func (s *Server) routes() []route {
	return []route{
		// Pages. "{$}" means "exactly /": without it, "/" would match every path that no
		// other pattern claims.
		{"GET /{$}", s.handleSpectatorPage},
		{"GET /confidentialite", s.handlePrivacyPage},
		{"GET /static/{version}/{file...}", s.handleStatic},

		// The interface described in api/openapi.yaml.
		{"POST /api/join", s.handleJoin},
		{"GET /api/state", s.handleState},
		{"GET /api/events", s.handleEvents},
		{"POST /api/vote", s.handleVote},
		{"GET /healthz", s.handleHealth},
	}
}

// New builds the server. It fails only if the pages compiled into the program are broken,
// which is better found at start than at the first visit.
func New(cfg Config) (*Server, error) {
	if cfg.Store == nil || cfg.Hub == nil || cfg.Logger == nil {
		return nil, fmt.Errorf("httpapi: Store, Hub and Logger are required")
	}
	s := &Server{
		store:     cfg.Store,
		hub:       cfg.Hub,
		log:       cfg.Logger,
		secure:    cfg.SecureCookies,
		contact:   cfg.Contact,
		heartbeat: cfg.Heartbeat,
	}
	if s.heartbeat <= 0 {
		s.heartbeat = 20 * time.Second
	}
	if err := s.loadPages(); err != nil {
		return nil, err
	}

	// The standard router. Since Go 1.22 a pattern can name the method and capture parts of
	// the path, so no outside router is needed.
	mux := http.NewServeMux()
	for _, r := range s.routes() {
		mux.HandleFunc(r.pattern, r.handle)
	}

	// Middleware: a function that takes a handler and returns a handler that does something
	// before or after it. They wrap one another like layers; a request goes through them
	// from the outside in. Here: log, then refuse forged requests, then route.
	//
	// The second layer refuses a POST that a page of another site makes a browser send
	// with this site's cookie. Browsers say where a request comes from (the Sec-Fetch-Site
	// and Origin headers); a request without those headers is not from a browser page and
	// passes, which is what lets curl and, later, the desktop app in.
	guard := http.NewCrossOriginProtection()
	guard.SetDenyHandler(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		s.refuse(w, r, http.StatusForbidden, "cross_origin", "request from another site refused")
	}))
	s.handler = s.logged(guard.Handler(mux))
	return s, nil
}

// ServeHTTP makes *Server an http.Handler: something that can answer a request. It is the
// only method that interface asks for.
func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	s.handler.ServeHTTP(w, r)
}
