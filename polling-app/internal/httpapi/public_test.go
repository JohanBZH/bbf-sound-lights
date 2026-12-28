package httpapi_test

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/httpapi"
)

func TestJoin(t *testing.T) {
	s := newService(t)
	p := s.phone()

	want(t, "no room yet", p.post("/api/join", map[string]string{"code": "123456"}), 404, "wrong_code")

	room := s.openRoom(10)
	wrong := "000000"
	if room.Code == wrong {
		wrong = "000001"
	}
	refused := p.post("/api/join", map[string]string{"code": wrong})
	want(t, "wrong code", refused, 404, "wrong_code")
	if refused.header.Get("Set-Cookie") != "" {
		t.Error("a wrong code left a cookie in the browser")
	}
	want(t, "no code", p.post("/api/join", map[string]string{}), 404, "wrong_code")

	// Typed as it is displayed, in two groups.
	spaced := room.Code[:3] + " " + room.Code[3:]
	joined := p.post("/api/join", map[string]string{"code": spaced})
	if joined.status != 200 {
		t.Fatalf("join: status %d, body %s", joined.status, joined.body)
	}
	if joined.json["phase"] != "waiting" || joined.json["question"] != nil || joined.json["version"] != float64(1) {
		t.Errorf("state after joining: %s", joined.body)
	}
	if cc := joined.header.Get("Cache-Control"); cc != "no-store" {
		t.Errorf("Cache-Control = %q, want no-store", cc)
	}

	cookie := joined.header.Get("Set-Cookie")
	for _, part := range []string{"voter=", "HttpOnly", "SameSite=Strict", "Path=/", "Max-Age=86400"} {
		if !strings.Contains(cookie, part) {
			t.Errorf("cookie %q lacks %q", cookie, part)
		}
	}
	if strings.Contains(cookie, "Secure") {
		t.Errorf("cookie %q is marked Secure although the public address is plain HTTP", cookie)
	}

	// Joining again: same browser, same place, no new cookie.
	again := p.join(room)
	if again.header.Get("Set-Cookie") != "" {
		t.Error("joining again replaced the cookie")
	}
	if n, _ := s.store.Participants(t.Context(), room.ID); n != 1 {
		t.Errorf("participants = %d after joining twice, want 1", n)
	}
}

func TestJoinAFullRoom(t *testing.T) {
	s := newService(t)
	room := s.openRoom(10)

	first := s.phone()
	first.join(room)
	for range 9 {
		s.phone().join(room)
	}
	want(t, "eleventh phone", s.phone().post("/api/join", map[string]string{"code": room.Code}), 409, "room_full")
	if a := first.post("/api/join", map[string]string{"code": room.Code}); a.status != 200 {
		t.Errorf("a phone already in must get back into a full room: status %d", a.status)
	}
}

func TestCookieIsSecureInProduction(t *testing.T) {
	s := newService(t, func(cfg *httpapi.Config) { cfg.PublicURL = mustURL(t, "https://vote.example.org") })
	room := s.openRoom(10)
	a := s.phone().post("/api/join", map[string]string{"code": room.Code})
	if cookie := a.header.Get("Set-Cookie"); !strings.Contains(cookie, "Secure") {
		t.Errorf("cookie %q is not marked Secure", cookie)
	}
}

func TestState(t *testing.T) {
	s := newService(t)
	p, other := s.phone(), s.phone()

	want(t, "no cookie", p.get("/api/state"), 401, "not_joined")
	want(t, "made-up cookie", p.do("GET", "/api/state", nil, "Cookie", "voter=made-up"), 401, "not_joined")

	room := s.openRoom(10)
	want(t, "room open, not joined", p.get("/api/state"), 401, "not_joined")
	p.join(room)
	other.join(room)

	waiting := p.get("/api/state")
	if waiting.status != 200 || waiting.json["phase"] != "waiting" || waiting.json["question"] != nil {
		t.Fatalf("waiting: %d %s", waiting.status, waiting.body)
	}

	q := s.ask("Le roi doit-il partir ?", "Oui", "Non")
	asked := p.get("/api/state")
	question, _ := asked.json["question"].(map[string]any)
	if asked.json["phase"] != "question" || question["id"] != float64(q.ID) ||
		question["text"] != "Le roi doit-il partir ?" || asked.json["choice"] != nil {
		t.Fatalf("after the push: %s", asked.body)
	}
	if asked.json["version"].(float64) <= waiting.json["version"].(float64) {
		t.Errorf("the version did not go up at the push: %s then %s", waiting.body, asked.body)
	}

	p.vote(q, 1)
	other.vote(q, 0)
	voted := p.get("/api/state")
	if voted.json["choice"] != float64(1) {
		t.Errorf("own choice = %v, want 1", voted.json["choice"])
	}
	// WR13: a spectator is told its own vote and nothing about the others. The check is on
	// the names of the fields: whatever the store learns to return later, the public
	// document has these and no others.
	if keys := keysOf(voted.json); !slices.Equal(keys, []string{"choice", "phase", "question", "version"}) {
		t.Errorf("state has fields %v", keys)
	}
	if keys := keysOf(voted.json["question"].(map[string]any)); !slices.Equal(keys, []string{"id", "options", "text"}) {
		t.Errorf("question has fields %v", keys)
	}

	if _, err := s.store.CloseQuestion(t.Context(), q.ID); err != nil {
		t.Fatal(err)
	}
	closed := p.get("/api/state")
	if closed.json["phase"] != "waiting" || closed.json["question"] != nil || closed.json["choice"] != nil {
		t.Errorf("after closing: %s", closed.body)
	}

	if err := s.store.CloseRoom(t.Context(), room.ID); err != nil {
		t.Fatal(err)
	}
	want(t, "after the room closed", p.get("/api/state"), 401, "not_joined")
}

func keysOf(m map[string]any) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	slices.Sort(keys)
	return keys
}

func TestVote(t *testing.T) {
	s := newService(t)
	room := s.openRoom(10)
	p := s.phone()
	p.join(room)
	q := s.ask("Qui ?", "A", "B", "C")
	stranger := s.phone()

	refused := []struct {
		name   string
		phone  *phone
		body   any
		status int
		code   string
	}{
		{"not JSON", p, "choice=1", 400, "bad_request"},
		{"an array", p, "[1]", 400, "bad_request"},
		{"no choice", p, map[string]any{"questionId": q.ID}, 400, "bad_request"},
		{"no question", p, map[string]any{"choice": 0}, 400, "bad_request"},
		{"a field the route does not know", p, map[string]any{"questionId": q.ID, "choice": 0, "weight": 100}, 400, "bad_request"},
		{"two objects", p, `{"questionId":1,"choice":0}{"questionId":1,"choice":1}`, 400, "bad_request"},
		{"a choice that is not a number", p, `{"questionId":1,"choice":"A"}`, 400, "bad_request"},
		// A valid vote followed by 8000 spaces: still valid JSON, refused for its size alone.
		{"a body far too large", p, fmt.Sprintf(`{"questionId":%d,"choice":0%s}`, q.ID, strings.Repeat(" ", 8000)), 400, "bad_request"},
		{"unknown question", p, map[string]any{"questionId": 999, "choice": 0}, 404, "not_found"},
		{"option past the last", p, map[string]any{"questionId": q.ID, "choice": 3}, 400, "no_option"},
		{"negative option", p, map[string]any{"questionId": q.ID, "choice": -1}, 400, "no_option"},
		{"browser that never joined", stranger, map[string]any{"questionId": q.ID, "choice": 0}, 401, "not_joined"},
	}
	for _, tt := range refused {
		t.Run(tt.name, func(t *testing.T) {
			want(t, tt.name, tt.phone.post("/api/vote", tt.body), tt.status, tt.code)
		})
	}
	counts := func() []int {
		t.Helper()
		c, err := s.store.Counts(t.Context(), q.ID)
		if err != nil {
			t.Fatal(err)
		}
		return c
	}
	if c := counts(); !slices.Equal(c, []int{0, 0, 0}) {
		t.Fatalf("counts = %v after refused votes, want [0 0 0]", c)
	}

	// The first option has index 0: a vote for it must not be mistaken for "no choice".
	ok := p.vote(q, 0)
	if ok.status != 200 || ok.json["choice"] != float64(0) || ok.json["questionId"] != float64(q.ID) {
		t.Fatalf("vote: %d %s", ok.status, ok.body)
	}
	p.vote(q, 0) // sent again, as after a lost answer
	if c := counts(); !slices.Equal(c, []int{1, 0, 0}) {
		t.Errorf("counts = %v after a repeated vote, want [1 0 0]", c)
	}
	p.vote(q, 2)
	if c := counts(); !slices.Equal(c, []int{0, 0, 1}) {
		t.Errorf("counts = %v after a changed vote, want [0 0 1]", c)
	}

	if _, err := s.store.CloseQuestion(t.Context(), q.ID); err != nil {
		t.Fatal(err)
	}
	want(t, "late vote", p.vote(q, 1), 409, "not_open")
	if c := counts(); !slices.Equal(c, []int{0, 0, 1}) {
		t.Errorf("counts = %v after a late vote, want [0 0 1]", c)
	}
}

// A page of another site cannot make a spectator's browser vote. The browser itself says where
// a request comes from; the service believes it and refuses.
func TestRequestsFromAnotherSiteAreRefused(t *testing.T) {
	s := newService(t)
	room := s.openRoom(10)
	p := s.phone()
	p.join(room)
	q := s.ask("Qui ?", "A", "B")
	ballot := map[string]any{"questionId": q.ID, "choice": 1}

	want(t, "Sec-Fetch-Site: cross-site",
		p.do("POST", "/api/vote", ballot, "Sec-Fetch-Site", "cross-site"), 403, "cross_origin")
	want(t, "Origin of another site",
		p.do("POST", "/api/vote", ballot, "Origin", "https://evil.example"), 403, "cross_origin")
	if c, _ := s.store.Counts(t.Context(), q.ID); !slices.Equal(c, []int{0, 0}) {
		t.Fatalf("a refused request was counted: %v", c)
	}

	if a := p.do("POST", "/api/vote", ballot, "Sec-Fetch-Site", "same-origin"); a.status != 200 {
		t.Errorf("the site's own page was refused: %d %s", a.status, a.body)
	}
	// Reading is harmless and stays allowed: a link from elsewhere must still open the page.
	if a := p.do("GET", "/api/state", nil, "Sec-Fetch-Site", "cross-site"); a.status != 200 {
		t.Errorf("a read from another site was refused: %d", a.status)
	}
}

func TestHealth(t *testing.T) {
	s := newService(t)
	p := s.phone()
	if a := p.get("/healthz"); a.status != 200 || a.json["status"] != "ok" {
		t.Errorf("healthy: %d %s", a.status, a.body)
	}
	s.store.Close()
	if a := p.get("/healthz"); a.status != 503 || a.json["status"] != "unavailable" {
		t.Errorf("database gone: %d %s", a.status, a.body)
	}
}

// When the service itself fails, the client is told so and nothing more: the cause goes to the
// log, where only the operator reads it.
func TestAFaultDoesNotLeakItsCause(t *testing.T) {
	s := newService(t)
	room := s.openRoom(10)
	p := s.phone()
	p.join(room)
	s.store.Close()

	a := p.get("/api/state")
	want(t, "database gone", a, 500, "internal")
	if strings.Contains(strings.ToLower(a.body), "sql") || strings.Contains(a.body, "closed") {
		t.Errorf("the answer reveals the cause: %s", a.body)
	}
	if !strings.Contains(s.logs.String(), "database is closed") {
		t.Errorf("the cause is not in the log: %s", s.logs.String())
	}
}

func TestTheLogHoldsNoCode(t *testing.T) {
	s := newService(t)
	room := s.openRoom(10)
	p := s.phone()
	p.get("/?code=" + room.Code) // what a QR code opens
	p.join(room)

	logs := s.logs.String()
	if !strings.Contains(logs, `"path":"/api/join"`) {
		t.Fatalf("the join is not in the log: %s", logs)
	}
	if strings.Contains(logs, room.Code) {
		t.Errorf("the room code is in the log: %s", logs)
	}
}

// The handler can also be called without any network, which is how most Go projects test
// theirs. One example is kept here for reference; the tests above go through a real server
// because cookies and redirects are then handled as a browser would.
func TestHandlerWithoutANetwork(t *testing.T) {
	s := newService(t)
	api, err := httpapi.New(httpapi.Config{Store: s.store, Hub: s.hub, Staff: s.staff, Hasher: s.hasher, Logger: discard()})
	if err != nil {
		t.Fatal(err)
	}
	rec := httptest.NewRecorder()
	api.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/healthz", nil))
	if rec.Code != 200 {
		t.Errorf("status = %d, want 200", rec.Code)
	}
}
