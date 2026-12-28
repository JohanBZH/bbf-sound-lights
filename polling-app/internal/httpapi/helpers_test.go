package httpapi_test

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/auth"
	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/httpapi"
	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/hub"
	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/store"
	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/vote"
)

// service is a whole service under test: a real database file in a temporary folder, the real
// handlers, and a real HTTP server on a free port of this machine. Nothing is faked, so a test
// that passes here says the route works, from the bytes on the wire to the row on disk.
type service struct {
	t      *testing.T
	store  *store.Store
	hub    *hub.Hub
	staff  *hub.Hub
	hasher *auth.Hasher
	api    *httpapi.Server
	url    string
	logs   *syncBuffer
}

// quickHasher checks passwords with the cheapest settings allowed: a millisecond instead of
// a third of a second. What these tests check does not depend on the cost.
func quickHasher(t *testing.T) *auth.Hasher {
	t.Helper()
	params, err := auth.ParseParams("m=8192,t=1,p=1")
	if err != nil {
		t.Fatal(err)
	}
	h, err := auth.NewHasher(params, 2)
	if err != nil {
		t.Fatal(err)
	}
	return h
}

func mustURL(t *testing.T, raw string) *url.URL {
	t.Helper()
	u, err := url.Parse(raw)
	if err != nil {
		t.Fatal(err)
	}
	return u
}

// syncBuffer is a bytes.Buffer that several goroutines may use at once. The handlers write the
// log from their own goroutines while the test reads it; a bare buffer would be a data race.
type syncBuffer struct {
	mu  sync.Mutex
	buf bytes.Buffer
}

func (b *syncBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.Write(p)
}

func (b *syncBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.String()
}

// limits are the server's time limits, as cmd/server sets them. Zero leaves a limit off.
type limits struct{ read, write time.Duration }

func newService(t *testing.T, change ...func(*httpapi.Config)) *service {
	t.Helper()
	return newServiceWith(t, limits{}, change...)
}

func newServiceWith(t *testing.T, lim limits, change ...func(*httpapi.Config)) *service {
	t.Helper()
	dbPath := filepath.Join(t.TempDir(), "test.db")
	st, err := store.Open(t.Context(), dbPath)
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	t.Cleanup(func() { st.Close() })

	// The hub and its watcher, as in the real program but looking every few milliseconds.
	// t.Context() is cancelled when the test ends, which stops the watcher.
	h := hub.New()
	go h.Watch(t.Context(), 5*time.Millisecond,
		func(ctx context.Context) (hub.Event, error) {
			room, version, open, err := st.Pulse(ctx)
			return hub.Event{Room: room, Version: version, Open: open}, err
		},
		func(error) {})
	staff := hub.New()
	go staff.Watch(t.Context(), 5*time.Millisecond,
		func(ctx context.Context) (hub.Event, error) {
			version, err := st.StaffPulse(ctx)
			return hub.Event{Version: version}, err
		},
		func(error) {})

	logs := &syncBuffer{}
	cfg := httpapi.Config{
		Store:  st,
		Hub:    h,
		Staff:  staff,
		Hasher: quickHasher(t),

		DatabasePath: dbPath,
		Logger:       slog.New(slog.NewJSONHandler(logs, &slog.HandlerOptions{Level: slog.LevelDebug})),
	}
	for _, f := range change {
		f(&cfg)
	}
	api, err := httpapi.New(cfg)
	if err != nil {
		t.Fatalf("build server: %v", err)
	}
	srv := httptest.NewUnstartedServer(api)
	srv.Config.ReadTimeout = lim.read
	srv.Config.WriteTimeout = lim.write
	srv.Start()
	t.Cleanup(srv.Close)
	return &service{t: t, store: st, hub: h, staff: staff, hasher: cfg.Hasher, api: api, url: srv.URL, logs: logs}
}

func (s *service) openRoom(limit int) store.Room {
	s.t.Helper()
	room, err := s.store.OpenRoom(s.t.Context(), "Soirée", limit)
	if err != nil {
		s.t.Fatalf("open room: %v", err)
	}
	return room
}

// ask adds a question and pushes it, as the admin will.
func (s *service) ask(text string, options ...string) store.Question {
	s.t.Helper()
	content, err := vote.NewQuestion(text, options)
	if err != nil {
		s.t.Fatalf("question: %v", err)
	}
	q, err := s.store.AddQuestion(s.t.Context(), content)
	if err != nil {
		s.t.Fatalf("add question: %v", err)
	}
	q, err = s.store.PushQuestion(s.t.Context(), q.ID)
	if err != nil {
		s.t.Fatalf("push question: %v", err)
	}
	return q
}

// phone is one browser: an HTTP client with its own cookie jar. Two phones never share a
// cookie, exactly like two spectators.
type phone struct {
	t      *testing.T
	client *http.Client
	base   string
}

func (s *service) phone() *phone {
	s.t.Helper()
	jar, err := cookiejar.New(nil)
	if err != nil {
		s.t.Fatal(err)
	}
	return &phone{t: s.t, client: &http.Client{Jar: jar}, base: s.url}
}

// answer is a response, read to the end.
type answer struct {
	status int
	header http.Header
	body   string
	json   map[string]any // the body as JSON, nil when it is not a JSON object
}

// code returns the "error" field of a refusal.
func (a answer) code() string {
	code, _ := a.json["error"].(string)
	return code
}

// do sends a request. body may be nil, a string sent as it is, or any value sent as JSON.
func (p *phone) do(method, path string, body any, headers ...string) answer {
	p.t.Helper()
	var reader io.Reader
	switch b := body.(type) {
	case nil:
	case string:
		reader = strings.NewReader(b)
	default:
		encoded, err := json.Marshal(b)
		if err != nil {
			p.t.Fatal(err)
		}
		reader = bytes.NewReader(encoded)
	}
	// No ordinary request takes seconds. The limit turns a mistake that would hang the
	// whole suite, such as a route answering with a stream it should have refused, into a
	// failure that names the request.
	ctx, cancel := context.WithTimeout(p.t.Context(), 5*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, method, p.base+path, reader)
	if err != nil {
		p.t.Fatal(err)
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	for i := 0; i+1 < len(headers); i += 2 {
		req.Header.Set(headers[i], headers[i+1])
	}

	resp, err := p.client.Do(req)
	if err != nil {
		p.t.Fatalf("%s %s: %v", method, path, err)
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		p.t.Fatalf("%s %s: read body: %v", method, path, err)
	}
	a := answer{status: resp.StatusCode, header: resp.Header, body: string(raw)}
	_ = json.Unmarshal(raw, &a.json)
	return a
}

func (p *phone) get(path string) answer            { p.t.Helper(); return p.do("GET", path, nil) }
func (p *phone) post(path string, body any) answer { p.t.Helper(); return p.do("POST", path, body) }

// join enters the room and fails the test if it cannot.
func (p *phone) join(room store.Room) answer {
	p.t.Helper()
	a := p.post("/api/join", map[string]string{"code": room.Code})
	if a.status != http.StatusOK {
		p.t.Fatalf("join: status %d, body %s", a.status, a.body)
	}
	return a
}

func (p *phone) vote(q store.Question, choice int) answer {
	p.t.Helper()
	return p.post("/api/vote", map[string]any{"questionId": q.ID, "choice": choice})
}

// want checks the status and, for a refusal, its code.
func want(t *testing.T, what string, a answer, status int, code string) {
	t.Helper()
	if a.status != status || a.code() != code {
		t.Errorf("%s: status %d code %q, want %d %q (body %s)", what, a.status, a.code(), status, code, a.body)
	}
}

// ---------- Event streams ----------

// message is one piece of an event stream: an event with its data, or a comment.
type message struct {
	event   string // "state", or "" for a comment
	data    string
	comment string
}

// stream is an open event stream, read in the background.
type stream struct {
	t        *testing.T
	messages chan message // closed when the server ends the stream
	header   http.Header
	hangUp   context.CancelFunc
}

// listen opens the event stream of this phone and fails the test if the server refuses.
func (p *phone) listen() *stream {
	p.t.Helper()
	return p.listenTo("/api/events")
}

// listenTo opens the event stream at path. Extra headers come in pairs: name, value.
func (p *phone) listenTo(path string, headers ...string) *stream {
	p.t.Helper()
	ctx, cancel := context.WithCancel(p.t.Context())
	req, err := http.NewRequestWithContext(ctx, "GET", p.base+path, nil)
	if err != nil {
		p.t.Fatal(err)
	}
	for i := 0; i+1 < len(headers); i += 2 {
		req.Header.Set(headers[i], headers[i+1])
	}
	resp, err := p.client.Do(req)
	if err != nil {
		cancel()
		p.t.Fatalf("open stream: %v", err)
	}
	if resp.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(resp.Body)
		resp.Body.Close()
		cancel()
		p.t.Fatalf("open stream: status %d, body %s", resp.StatusCode, body)
	}

	st := &stream{t: p.t, messages: make(chan message, 64), header: resp.Header, hangUp: cancel}
	go func() {
		defer close(st.messages)
		defer resp.Body.Close()
		var m message
		lines := bufio.NewScanner(resp.Body)
		for lines.Scan() {
			line := lines.Text()
			switch {
			case line == "": // an empty line ends a message
				if m != (message{}) {
					st.messages <- m
				}
				m = message{}
			case strings.HasPrefix(line, ":"):
				m.comment = strings.TrimSpace(line[1:])
			case strings.HasPrefix(line, "event: "):
				m.event = line[len("event: "):]
			case strings.HasPrefix(line, "data: "):
				m.data = line[len("data: "):]
			}
		}
	}()
	p.t.Cleanup(cancel)
	return st
}

// state waits for the next "state" event, skipping heartbeats, and returns its version.
func (st *stream) state() int64 {
	st.t.Helper()
	timeout := time.After(3 * time.Second)
	for {
		select {
		case m, open := <-st.messages:
			if !open {
				st.t.Fatal("the stream ended while an event was expected")
			}
			if m.event != "state" {
				continue
			}
			var doc struct {
				Version int64 `json:"version"`
			}
			if err := json.Unmarshal([]byte(m.data), &doc); err != nil {
				st.t.Fatalf("event data %q: %v", m.data, err)
			}
			return doc.Version
		case <-timeout:
			st.t.Fatal("no event arrived")
		}
	}
}

// quiet reports whether no "state" event arrives for a moment.
func (st *stream) quiet() bool {
	timeout := time.After(80 * time.Millisecond)
	for {
		select {
		case m, open := <-st.messages:
			if !open || m.event == "state" {
				return false
			}
		case <-timeout:
			return true
		}
	}
}

// ended reports whether the server closes the stream shortly.
func (st *stream) ended() bool {
	timeout := time.After(3 * time.Second)
	for {
		select {
		case _, open := <-st.messages:
			if !open {
				return true
			}
		case <-timeout:
			return false
		}
	}
}

// eventually waits for a condition that another goroutine is about to make true.
func eventually(t *testing.T, what string, condition func() bool) {
	t.Helper()
	deadline := time.Now().Add(3 * time.Second)
	for !condition() {
		if time.Now().After(deadline) {
			t.Fatalf("still not true after 3 seconds: %s", what)
		}
		time.Sleep(2 * time.Millisecond)
	}
}

// ---------- Accounts ----------

const (
	adminName     = "Johan"
	mcName        = "Maître"
	goodPassword  = "une phrase assez longue"
	otherPassword = "une autre phrase longue"
)

// account creates an account straight in the database, as the "server admin" command does.
func (s *service) account(name string, role auth.Role, password string) store.User {
	s.t.Helper()
	record, err := s.hasher.Hash(s.t.Context(), password)
	if err != nil {
		s.t.Fatal(err)
	}
	u, err := s.store.CreateUser(s.t.Context(), name, role, record)
	if err != nil {
		s.t.Fatalf("create account %s: %v", name, err)
	}
	return u
}

// signIn returns a browser signed in as name.
func (s *service) signIn(name, password string, remember bool) *phone {
	s.t.Helper()
	p := s.phone()
	a := p.post("/api/session", map[string]any{"name": name, "password": password, "remember": remember})
	if a.status != http.StatusOK {
		s.t.Fatalf("sign in as %s: status %d, body %s", name, a.status, a.body)
	}
	return p
}

// admin creates the admin account and returns a browser signed in with it.
func (s *service) admin() *phone {
	s.t.Helper()
	s.account(adminName, auth.Admin, goodPassword)
	return s.signIn(adminName, goodPassword, false)
}

// mc creates the MC account and returns a browser signed in with it.
func (s *service) mc() *phone {
	s.t.Helper()
	s.account(mcName, auth.MC, goodPassword)
	return s.signIn(mcName, goodPassword, true)
}

func (p *phone) put(path string, body any) answer { p.t.Helper(); return p.do("PUT", path, body) }
func (p *phone) del(path string) answer           { p.t.Helper(); return p.do("DELETE", path, nil) }

// field reads a value inside a JSON answer by its path: field(a, "room", "code").
func field(a answer, path ...string) any {
	var v any = a.json
	for _, key := range path {
		m, ok := v.(map[string]any)
		if !ok {
			return nil
		}
		v = m[key]
	}
	return v
}

// list reads an array inside a JSON answer.
func list(a answer, path ...string) []any {
	l, _ := field(a, path...).([]any)
	return l
}

// num reads a number inside a JSON answer. JSON numbers arrive as float64.
func num(a answer, path ...string) float64 {
	n, _ := field(a, path...).(float64)
	return n
}

// cookie finds a cookie the server set in this answer.
func (a answer) cookie(name string) *http.Cookie {
	for _, c := range (&http.Response{Header: a.header}).Cookies() {
		if c.Name == name {
			return c
		}
	}
	return nil
}
