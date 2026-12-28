package httpapi_test

import (
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/auth"
	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/httpapi"
)

// slow is a limit that does not refill during a test: what is counted is then exact.
func slow(burst int) httpapi.Rate {
	return httpapi.Rate{Burst: burst, Every: time.Hour}
}

// from sends a request as if it came from an address, when the service is told to read the
// client's address from the X-Client header.
func (p *phone) from(addr, method, path string, body any) answer {
	p.t.Helper()
	return p.do(method, path, body, "X-Client", addr)
}

func TestWrongCodesAreLimitedPerAddress(t *testing.T) {
	s := newService(t, func(cfg *httpapi.Config) {
		cfg.ClientAddress = "X-Client"
		cfg.Limits.WrongCodePerAddress = slow(3)
	})
	room := s.openRoom(300)
	right := map[string]string{"code": room.Code}
	wrong := map[string]string{"code": "000000"}

	// Right codes are never counted: a whole hall behind one address gets in.
	for i := range 40 {
		if a := s.phone().from("203.0.113.7", "POST", "/api/join", right); a.status != 200 {
			t.Fatalf("honest phone %d: %d %s", i+1, a.status, a.body)
		}
	}

	guesser := s.phone()
	for i := range 3 {
		want(t, "wrong code "+itoa(i+1), guesser.from("203.0.113.7", "POST", "/api/join", wrong), 404, "wrong_code")
	}
	refused := guesser.from("203.0.113.7", "POST", "/api/join", wrong)
	want(t, "fourth wrong code", refused, 429, "too_many")
	if !regexp.MustCompile(`^[1-9]\d*$`).MatchString(refused.header.Get("Retry-After")) {
		t.Errorf("Retry-After = %q, want a number of seconds", refused.header.Get("Retry-After"))
	}
	// Once blocked, even the right code is not looked at: otherwise the block would stop
	// nothing, a guesser only ever wants to know whether a code is right.
	want(t, "the right code while blocked", guesser.from("203.0.113.7", "POST", "/api/join", right), 429, "too_many")

	// Another address is not concerned. Neither is a phone already in the room, which only
	// asks for the state.
	if a := s.phone().from("203.0.113.8", "POST", "/api/join", right); a.status != 200 {
		t.Errorf("another address: %d %s", a.status, a.body)
	}

	// An IPv6 customer holds a whole /64: changing address inside it changes nothing.
	v6 := s.phone()
	for i := range 3 {
		v6.from("2001:db8:1:2::"+itoa(i+1), "POST", "/api/join", wrong)
	}
	want(t, "same /64, new address", v6.from("2001:db8:1:2:aaaa:bbbb:cccc:dddd", "POST", "/api/join", wrong), 429, "too_many")
	want(t, "another /64", v6.from("2001:db8:1:3::1", "POST", "/api/join", wrong), 404, "wrong_code")
}

// Without an intermediary configured, a header that claims an address is ignored: anyone can
// write a header.
func TestAClaimedAddressIsIgnoredByDefault(t *testing.T) {
	s := newService(t, func(cfg *httpapi.Config) { cfg.Limits.WrongCodePerAddress = slow(2) })
	s.openRoom(10)
	p := s.phone()
	wrong := map[string]string{"code": "000000"}
	p.do("POST", "/api/join", wrong, "CF-Connecting-IP", "198.51.100.1")
	p.do("POST", "/api/join", wrong, "CF-Connecting-IP", "198.51.100.2")
	a := p.do("POST", "/api/join", wrong, "CF-Connecting-IP", "198.51.100.3", "X-Forwarded-For", "198.51.100.4")
	want(t, "third wrong code, each under another claimed address", a, 429, "too_many")
}

func TestSignInIsLimited(t *testing.T) {
	s := newService(t, func(cfg *httpapi.Config) {
		cfg.ClientAddress = "X-Client"
		cfg.Limits.SignInPerAddress = slow(3)
		cfg.Limits.SignInPerAccount = slow(5)
	})
	s.account(adminName, auth.Admin, goodPassword)
	s.account(mcName, auth.MC, goodPassword)
	bad := map[string]any{"name": adminName, "password": otherPassword}
	good := map[string]any{"name": adminName, "password": goodPassword}
	p := s.phone()

	// Per address: three attempts, then nothing, not even the right password.
	for range 3 {
		want(t, "wrong password", p.from("203.0.113.7", "POST", "/api/session", bad), 401, "bad_credentials")
	}
	want(t, "fourth attempt from the address", p.from("203.0.113.7", "POST", "/api/session", good), 429, "too_many")

	// Per account: attempts from other addresses add up on the account. Three were made
	// above; two more are allowed, whatever the address.
	want(t, "attempt 4 on the account", p.from("203.0.113.8", "POST", "/api/session", bad), 401, "bad_credentials")
	want(t, "attempt 5 on the account", p.from("203.0.113.9", "POST", "/api/session", bad), 401, "bad_credentials")
	want(t, "attempt 6 on the account", p.from("203.0.113.10", "POST", "/api/session", good), 429, "too_many")

	// The other account is not slowed down by what happens to this one. Capitals do not
	// open a second bucket for the same account.
	if a := p.from("203.0.113.11", "POST", "/api/session", map[string]any{"name": mcName, "password": goodPassword}); a.status != 200 {
		t.Errorf("the other account: %d %s", a.status, a.body)
	}
	want(t, "the same account in capitals", p.from("203.0.113.12", "POST", "/api/session",
		map[string]any{"name": strings.ToUpper(adminName), "password": goodPassword}), 429, "too_many")
}

func TestVotesAreLimitedPerPhone(t *testing.T) {
	s := newService(t, func(cfg *httpapi.Config) { cfg.Limits.VotePerPhone = slow(4) })
	room := s.openRoom(10)
	asked := s.ask("Qui ?", "A", "B")
	p, other := s.phone(), s.phone()
	p.join(room)
	other.join(room)

	for i := range 4 {
		if a := p.vote(asked, i%2); a.status != 200 {
			t.Fatalf("vote %d: %d %s", i+1, a.status, a.body)
		}
	}
	want(t, "fifth vote in a row", p.vote(asked, 0), 429, "too_many")
	if a := other.vote(asked, 0); a.status != 200 {
		t.Errorf("another phone: %d %s", a.status, a.body)
	}
	// The refused vote changed nothing: the last accepted one stands.
	if st := p.get("/api/state"); num(st, "choice") != 1 {
		t.Errorf("choice after the refusal: %s", st.body)
	}
}

func TestProposalsAreLimitedPerAccount(t *testing.T) {
	s := newService(t, func(cfg *httpapi.Config) { cfg.Limits.ProposalPerAccount = slow(2) })
	mc := s.mc()

	// A proposal refused for its content does not use up the allowance.
	for range 5 {
		want(t, "bad proposal", mc.post("/api/mc/proposals", q("Qui ?", "A")), 400, "bad_question")
	}
	for i := range 2 {
		if a := mc.post("/api/mc/proposals", q("Question "+itoa(i)+" ?", "A", "B")); a.status != 201 {
			t.Fatalf("proposal %d: %d %s", i+1, a.status, a.body)
		}
	}
	want(t, "third proposal", mc.post("/api/mc/proposals", q("Encore ?", "A", "B")), 429, "too_many")
	if mine := mc.get("/api/mc/proposals"); len(list(mine, "proposals")) != 2 {
		t.Errorf("stored proposals: %s", mine.body)
	}
}

// ---------- Headers ----------

func TestSecurityHeaders(t *testing.T) {
	s := newService(t)
	admin := s.admin()

	for _, path := range []string{"/", "/confidentialite", "/admin", "/mc", "/api/state", "/healthz", "/nothing-here", "/api/admin/state"} {
		a := admin.get(path)
		h := a.header
		csp := h.Get("Content-Security-Policy")
		for _, part := range []string{"default-src 'none'", "script-src 'self'", "style-src 'self'", "connect-src 'self'", "frame-ancestors 'none'", "base-uri 'none'"} {
			if !strings.Contains(csp, part) {
				t.Errorf("%s: the policy lacks %q: %s", path, part, csp)
			}
		}
		if strings.Contains(csp, "unsafe") || strings.Contains(csp, "*") || strings.Contains(csp, "http") {
			t.Errorf("%s: the policy allows too much: %s", path, csp)
		}
		for name, value := range map[string]string{
			"X-Content-Type-Options":       "nosniff",
			"X-Frame-Options":              "DENY",
			"Referrer-Policy":              "same-origin",
			"Cross-Origin-Opener-Policy":   "same-origin",
			"Cross-Origin-Resource-Policy": "same-origin",
			"X-Robots-Tag":                 "noindex, nofollow",
		} {
			if h.Get(name) != value {
				t.Errorf("%s: %s = %q, want %q", path, name, h.Get(name), value)
			}
		}
		if h.Get("Permissions-Policy") == "" {
			t.Errorf("%s: no Permissions-Policy", path)
		}
		// Over plain HTTP, promising HTTPS for a year would lock a laptop out of itself.
		if h.Get("Strict-Transport-Security") != "" {
			t.Errorf("%s: Strict-Transport-Security sent over plain HTTP", path)
		}
	}

	secure := newService(t, func(cfg *httpapi.Config) { cfg.PublicURL = mustURL(t, "https://vote.example.org") })
	if got := secure.phone().get("/").header.Get("Strict-Transport-Security"); got != "max-age=31536000" {
		t.Errorf("over HTTPS: Strict-Transport-Security = %q", got)
	}
}

// The policy forbids inline scripts and inline styles; a page that had one would be broken in
// the browser and nowhere else. This looks at the pages as they are sent.
func TestPagesHaveNothingInline(t *testing.T) {
	s := newService(t)
	admin := s.admin()

	inlineScript := regexp.MustCompile(`(?s)<script(?:\s[^>]*)?>\s*[^<\s]`)
	scriptTag := regexp.MustCompile(`<script[^>]*>`)
	styleAttr := regexp.MustCompile(`\sstyle\s*=`)
	handler := regexp.MustCompile(`\son[a-z]+\s*=`)
	outside := regexp.MustCompile(`(?:src|href)="(?:https?:)?//`)

	for _, path := range []string{"/", "/confidentialite", "/admin", "/mc", "/api/docs"} {
		page := admin.get(path)
		if page.status != 200 || !strings.HasPrefix(page.header.Get("Content-Type"), "text/html") {
			t.Errorf("%s: status %d, type %q", path, page.status, page.header.Get("Content-Type"))
			continue
		}
		for _, tag := range scriptTag.FindAllString(page.body, -1) {
			if !strings.Contains(tag, " src=") {
				t.Errorf("%s: a script without a file: %s", path, tag)
			}
		}
		for what, re := range map[string]*regexp.Regexp{
			"an inline script": inlineScript, "a style attribute": styleAttr,
			"an inline event handler": handler, "a file from another site": outside,
		} {
			if m := re.FindString(page.body); m != "" {
				t.Errorf("%s holds %s: %q", path, what, m)
			}
		}
		if strings.Contains(page.body, "<style") {
			t.Errorf("%s holds a <style> block", path)
		}
	}

	// The documentation page, and only it, may write styles as it goes. It still loads no
	// script from elsewhere and talks to no other site.
	docs := admin.get("/api/docs").header.Get("Content-Security-Policy")
	if !strings.Contains(docs, "style-src 'self' 'unsafe-inline'") || !strings.Contains(docs, "script-src 'self';") ||
		!strings.Contains(docs, "connect-src 'self'") || strings.Contains(docs, "http") {
		t.Errorf("policy of the documentation page: %s", docs)
	}
}

func TestStaffPagesAreShells(t *testing.T) {
	s := newService(t)
	s.account(adminName, auth.Admin, goodPassword)
	room := s.openRoom(10)
	s.ask("Un secret ?", "Oui", "Non")

	// Anyone can load the pages; they hold nothing about the show.
	for _, path := range []string{"/admin", "/mc"} {
		page := s.phone().get(path)
		if page.status != 200 {
			t.Errorf("%s: status %d", path, page.status)
		}
		for _, secret := range []string{room.Code, "Un secret", adminName} {
			if strings.Contains(page.body, secret) {
				t.Errorf("%s holds %q before anyone signed in", path, secret)
			}
		}
	}
	// The documentation and the contract are for the admin only.
	want(t, "docs without a session", s.phone().get("/api/docs"), 401, "not_signed_in")
	want(t, "contract without a session", s.phone().get("/api/openapi.yaml"), 401, "not_signed_in")
}
