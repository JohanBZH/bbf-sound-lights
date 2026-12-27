package httpapi_test

import (
	"bytes"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/httpapi"
	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/store"
	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/vote"
)

// service is a whole service under test: a real database file in a temporary folder, the real
// handlers, and a real HTTP server on a free port of this machine. Nothing is faked, so a test
// that passes here says the route works, from the bytes on the wire to the row on disk.
type service struct {
	t     *testing.T
	store *store.Store
	url   string
	logs  *bytes.Buffer
}

func newService(t *testing.T, change ...func(*httpapi.Config)) *service {
	t.Helper()
	st, err := store.Open(t.Context(), filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	t.Cleanup(func() { st.Close() })

	logs := &bytes.Buffer{}
	cfg := httpapi.Config{
		Store:  st,
		Logger: slog.New(slog.NewJSONHandler(logs, &slog.HandlerOptions{Level: slog.LevelDebug})),
	}
	for _, f := range change {
		f(&cfg)
	}
	api, err := httpapi.New(cfg)
	if err != nil {
		t.Fatalf("build server: %v", err)
	}
	srv := httptest.NewServer(api)
	t.Cleanup(srv.Close)
	return &service{t: t, store: st, url: srv.URL, logs: logs}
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
	req, err := http.NewRequestWithContext(p.t.Context(), method, p.base+path, reader)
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
