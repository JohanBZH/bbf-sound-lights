// Package httpapi is the door of the service: it turns HTTP requests into calls to the store,
// and what the store answers into HTTP responses. It decides nothing about the vote itself.
//
// A handler here always has the same shape: read the request, call the store, write the
// answer. If a handler starts to contain a rule ("a vote is refused when..."), the rule is in
// the wrong package.
package httpapi

import (
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/auth"
	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/hub"
	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/metrics"
	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/store"
)

// Config is what the server needs from outside.
type Config struct {
	Store  *store.Store
	Logger *slog.Logger

	// Hub announces the changes the phones see; Staff announces those the admin's and the
	// MC's pages see.
	Hub   *hub.Hub
	Staff *hub.Hub

	// Hasher checks passwords.
	Hasher *auth.Hasher

	// PublicURL is the address the public types. It goes into the join link and its QR
	// code, and its scheme decides whether cookies are marked "HTTPS only": true in
	// production, false on a laptop, where the pages are served over plain HTTP and the
	// browser would drop such a cookie. Nil means http://localhost:8080.
	PublicURL *url.URL

	// ClientAddress names the request header in which the intermediary in front of the
	// service writes the address of the real client, such as "CF-Connecting-IP". Empty
	// means there is no intermediary and the address of the connection is used. Set it
	// only when nothing but the intermediary can reach the service: anyone else could write
	// the header themselves.
	ClientAddress string

	// Heartbeat is how often an idle event stream is written to, so that nothing between
	// the service and the phone takes the silence for a dead connection. Zero means 20
	// seconds; the tests use a few milliseconds.
	Heartbeat time.Duration

	// Limits are the rate limits. A zero field takes its default.
	Limits Limits

	// Contact is a line shown at the bottom of the privacy page. Empty leaves the paragraph
	// out.
	Contact string

	// Metrics receives the counters of the status page. Nil makes a private set.
	Metrics *metrics.Set
	// Version and DatabasePath are shown on the status page.
	Version      string
	DatabasePath string
}

// Server holds what the handlers share. Apart from the counters and the limiters, which
// protect themselves, nothing in it changes after New: that is why many requests can use it at
// the same time without any lock.
type Server struct {
	store     *store.Store
	hub       *hub.Hub
	staff     *hub.Hub
	hasher    *auth.Hasher
	log       *slog.Logger
	public    *url.URL
	secure    bool
	clientHdr string
	contact   string
	heartbeat time.Duration
	limits    limiters
	metrics   *metrics.Set
	version   string
	dbPath    string

	pages  map[string]page
	assets string // the address prefix of the static files, with their version in it

	// ending is closed when the service is about to stop, which ends every open stream.
	ending    chan struct{}
	endStream sync.Once

	handler http.Handler
}

// route is one line of the table below.
type route struct {
	pattern string // method and path, in the syntax of http.ServeMux
	handle  http.HandlerFunc
}

// routes is the whole surface of the service, in one place. A test compares this table with
// api/openapi.yaml: a route added here and not there, or the reverse, fails it.
func (s *Server) routes() []route {
	admin, mc, staff := s.only(auth.Admin), s.only(auth.MC), s.only(auth.Admin, auth.MC)
	return []route{
		// Pages. "{$}" means "exactly /": without it, "/" would match every path that no
		// other pattern claims.
		{"GET /{$}", s.handleSpectatorPage},
		{"GET /confidentialite", s.handlePrivacyPage},
		{"GET /admin", s.handleAdminPage},
		{"GET /mc", s.handleMCPage},
		{"GET /static/{version}/{file...}", s.handleStatic},

		// Spectators.
		{"POST /api/join", s.handleJoin},
		{"GET /api/state", s.handleState},
		{"GET /api/events", s.handleEvents},
		{"POST /api/vote", s.handleVote},
		{"GET /healthz", s.handleHealth},

		// Signing in and out, for both accounts.
		{"POST /api/session", s.handleSignIn},
		{"DELETE /api/session", s.handleSignOut},
		{"GET /api/me", staff(s.handleMe)},

		// The MC, and the MC only: see only.
		{"GET /api/mc/state", mc(s.handleMCState)},
		{"GET /api/mc/events", mc(s.handleStaffEvents)},
		{"GET /api/mc/proposals", mc(s.handleMyProposals)},
		{"POST /api/mc/proposals", mc(s.handlePropose)},

		// The admin.
		{"GET /api/admin/state", admin(s.handleAdminState)},
		{"GET /api/admin/events", admin(s.handleStaffEvents)},
		{"POST /api/admin/room", admin(s.handleOpenRoom)},
		{"PATCH /api/admin/room", admin(s.handleSetLimit)},
		{"DELETE /api/admin/room", admin(s.handleCloseRoom)},
		{"GET /api/admin/room/qr.png", admin(s.handleQR)},
		{"POST /api/admin/questions", admin(s.handleAddQuestion)},
		{"PUT /api/admin/questions/{id}", admin(s.handleEditQuestion)},
		{"DELETE /api/admin/questions/{id}", admin(s.handleDeleteQuestion)},
		{"PUT /api/admin/waiting", admin(s.handleReorder)},
		{"POST /api/admin/questions/{id}/push", admin(s.handlePush)},
		{"POST /api/admin/questions/{id}/close", admin(s.handleClose)},
		{"POST /api/admin/questions/{id}/cancel", admin(s.handleCancel)},
		{"POST /api/admin/questions/{id}/again", admin(s.handleAgain)},
		{"POST /api/admin/proposals/{id}/accept", admin(s.handleAccept)},
		{"POST /api/admin/proposals/{id}/reject", admin(s.handleReject)},
		{"GET /api/admin/programmes", admin(s.handleProgrammes)},
		{"POST /api/admin/programmes", admin(s.handleCreateProgramme)},
		{"GET /api/admin/programmes/{id}", admin(s.handleProgramme)},
		{"PUT /api/admin/programmes/{id}", admin(s.handleReplaceProgramme)},
		{"DELETE /api/admin/programmes/{id}", admin(s.handleDeleteProgramme)},
		{"GET /api/admin/history", admin(s.handleHistory)},
		{"GET /api/admin/devices", admin(s.handleDevices)},
		{"DELETE /api/admin/devices/{id}", admin(s.handleForgetDevice)},
		{"PUT /api/admin/mc", admin(s.handlePutMC)},
		{"GET /api/admin/metrics", admin(s.handleMetrics)},
		{"GET /api/openapi.yaml", admin(s.handleContract)},
		{"GET /api/docs", admin(s.handleDocs)},
	}
}

// Routes lists the patterns of the interface, for the test that compares them with the
// OpenAPI document.
func (s *Server) Routes() []string {
	var patterns []string
	for _, r := range s.routes() {
		patterns = append(patterns, r.pattern)
	}
	return patterns
}

// New builds the server. It fails only if the pages compiled into the program are broken,
// which is better found at start than at the first visit.
func New(cfg Config) (*Server, error) {
	if cfg.Store == nil || cfg.Hub == nil || cfg.Staff == nil || cfg.Hasher == nil || cfg.Logger == nil {
		return nil, fmt.Errorf("httpapi: Store, Hub, Staff, Hasher and Logger are required")
	}
	s := &Server{
		store:     cfg.Store,
		hub:       cfg.Hub,
		staff:     cfg.Staff,
		hasher:    cfg.Hasher,
		log:       cfg.Logger,
		public:    cfg.PublicURL,
		clientHdr: cfg.ClientAddress,
		contact:   cfg.Contact,
		heartbeat: cfg.Heartbeat,
		limits:    newLimiters(cfg.Limits),
		metrics:   cfg.Metrics,
		version:   cfg.Version,
		dbPath:    cfg.DatabasePath,
		ending:    make(chan struct{}),
	}
	if s.public == nil {
		s.public = &url.URL{Scheme: "http", Host: "localhost:8080"}
	}
	s.secure = s.public.Scheme == "https"
	if s.heartbeat <= 0 {
		s.heartbeat = 20 * time.Second
	}
	if s.metrics == nil {
		s.metrics = metrics.New()
	}
	if s.version == "" {
		s.version = "dev"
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
	// from the outside in. Here: count and log, set the security headers, refuse forged
	// requests, then route.
	s.handler = s.logged(s.hardened(s.sameSite(mux)))
	return s, nil
}

// sameSite refuses a write that a page of another site makes a browser send with this site's
// cookie. Browsers say where a request comes from (the Sec-Fetch-Site and Origin headers); a
// request without those headers is not from a browser page and passes, which is what lets
// curl in.
//
// A request that carries its session in the Authorization header skips the check. The check
// exists because a browser attaches cookies by itself, to any request, whoever asked for it;
// nothing attaches that header by itself, and another site's page cannot set it without this
// service's permission, which it never gives. This is the desktop app's way in.
func (s *Server) sameSite(next http.Handler) http.Handler {
	guard := http.NewCrossOriginProtection()
	guard.SetDenyHandler(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		s.refuse(w, r, http.StatusForbidden, "cross_origin", "request from another site refused")
	}))
	guarded := guard.Handler(next)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.Header.Get("Authorization"), bearer) {
			next.ServeHTTP(w, r)
			return
		}
		guarded.ServeHTTP(w, r)
	})
}

// ServeHTTP makes *Server an http.Handler: something that can answer a request. It is the
// only method that interface asks for.
func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	s.handler.ServeHTTP(w, r)
}

// EndStreams ends every open event stream and refuses new ones. A stream is a request that
// never finishes by itself, and a server that stops politely waits for its requests to
// finish: without this, stopping would wait for ever. Calling it twice is harmless.
func (s *Server) EndStreams() {
	s.endStream.Do(func() { close(s.ending) })
}
