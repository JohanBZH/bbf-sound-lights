package httpapi_test

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/auth"
	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/httpapi"
)

func TestSignIn(t *testing.T) {
	s := newService(t)
	s.account(adminName, auth.Admin, goodPassword)
	b := s.phone()

	want(t, "before signing in", b.get("/api/me"), 401, "not_signed_in")

	// A wrong password and an unknown name get the same answer, word for word: the service
	// does not say which accounts exist.
	wrong := b.post("/api/session", map[string]any{"name": adminName, "password": otherPassword})
	unknown := b.post("/api/session", map[string]any{"name": "Personne", "password": otherPassword})
	want(t, "wrong password", wrong, 401, "bad_credentials")
	want(t, "unknown name", unknown, 401, "bad_credentials")
	if wrong.body != unknown.body {
		t.Errorf("the two refusals differ:\n%s\n%s", wrong.body, unknown.body)
	}
	if wrong.cookie("session") != nil {
		t.Error("a refused sign-in set a session cookie")
	}
	for _, body := range []any{
		map[string]any{"name": adminName},
		map[string]any{"password": goodPassword},
		map[string]any{"name": "  ", "password": goodPassword},
		`{"name": "Johan", "password": "x", "admin": true}`, // a field that does not exist
	} {
		want(t, "incomplete sign-in", b.post("/api/session", body), 400, "bad_request")
	}

	// The right password, the name typed without its capital.
	ok := b.post("/api/session", map[string]any{"name": "johan", "password": goodPassword})
	if ok.status != 200 || field(ok, "name") != adminName || field(ok, "role") != "admin" {
		t.Fatalf("sign in: %d %s", ok.status, ok.body)
	}
	if _, has := ok.json["token"]; has {
		t.Error("the session was put in the body although the client did not ask for it")
	}
	c := ok.cookie("session")
	if c == nil {
		t.Fatal("no session cookie")
	}
	if !c.HttpOnly || c.SameSite != http.SameSiteStrictMode || c.Path != "/" || c.Secure {
		t.Errorf("cookie attributes: %+v", c)
	}
	if c.MaxAge != int(auth.SessionLifetime.Seconds()) {
		t.Errorf("a plain session lasts %d s, want %v", c.MaxAge, auth.SessionLifetime)
	}
	if len(c.Value) < 26 || strings.Contains(s.logs.String(), c.Value) {
		t.Error("the token is too short, or was written to the log")
	}
	if strings.Contains(s.logs.String(), goodPassword) {
		t.Error("the password was written to the log")
	}

	me := b.get("/api/me")
	if me.status != 200 || field(me, "name") != adminName {
		t.Errorf("me: %d %s", me.status, me.body)
	}

	// "Remember this device": 90 days, for the MC.
	s.account(mcName, auth.MC, goodPassword)
	kept := s.phone().post("/api/session", map[string]any{"name": mcName, "password": goodPassword, "remember": true})
	if c := kept.cookie("session"); c == nil || c.MaxAge != int(auth.RememberLifetime.Seconds()) {
		t.Errorf("remembered session cookie: %+v", c)
	}
}

// The checkbox of the MC's page must not be a way to leave an admin session on a tablet for
// three months: the service decides, whatever the request asks.
func TestAnAdminBrowserIsNeverRemembered(t *testing.T) {
	s := newService(t)
	s.account(adminName, auth.Admin, goodPassword)

	b := s.phone()
	a := b.post("/api/session", map[string]any{"name": adminName, "password": goodPassword, "remember": true})
	if c := a.cookie("session"); a.status != 200 || c == nil || c.MaxAge != int(auth.SessionLifetime.Seconds()) {
		t.Fatalf("admin asking to be remembered: %d, cookie %+v, want a cookie of one evening", a.status, c)
	}
	// The desktop app is the exception: its token is not kept in a browser.
	app := s.phone()
	a = app.post("/api/session", map[string]any{"name": adminName, "password": goodPassword, "remember": true, "token": true})
	token := field(a, "token").(string)

	later := time.Now().Add(auth.SessionLifetime + time.Hour)
	s.store.Now = func() time.Time { return later }
	want(t, "the admin's browser a day later", b.get("/api/me"), 401, "not_signed_in")
	if me := app.do("GET", "/api/me", nil, "Authorization", "Bearer "+token); me.status != 200 {
		t.Errorf("the desktop app a day later: %d %s", me.status, me.body)
	}
}

func TestSignOut(t *testing.T) {
	s := newService(t)
	b := s.admin()

	out := b.del("/api/session")
	if out.status != 204 {
		t.Fatalf("sign out: %d %s", out.status, out.body)
	}
	if c := out.cookie("session"); c == nil || c.MaxAge >= 0 {
		t.Errorf("the cookie was not deleted: %+v", c)
	}
	want(t, "after signing out", b.get("/api/me"), 401, "not_signed_in")
	// The session is gone on the server, not only in this browser.
	if list, _ := s.store.Sessions(t.Context()); len(list) != 0 {
		t.Errorf("%d sessions left in the database", len(list))
	}
	// Signing out twice is not an error.
	if again := b.del("/api/session"); again.status != 204 {
		t.Errorf("second sign-out: %d", again.status)
	}
}

func TestSessionCookieOverHTTPS(t *testing.T) {
	s := newService(t, func(cfg *httpapi.Config) { cfg.PublicURL = mustURL(t, "https://vote.example.org") })
	s.account(adminName, auth.Admin, goodPassword)
	a := s.phone().post("/api/session", map[string]any{"name": adminName, "password": goodPassword})
	c := a.cookie("__Host-session")
	if c == nil || !c.Secure || c.Domain != "" || c.Path != "/" {
		t.Errorf("over HTTPS the cookie must be __Host-session, Secure, without Domain, Path=/; got %v", a.header["Set-Cookie"])
	}
}

// Every staff route of the table is tried without a session, and with the session of the
// other role: the admin's routes as MC, the MC's as admin. A route added later without its
// guard fails here without anyone having to remember to test it.
func TestEveryStaffRouteAsksWhoIsThere(t *testing.T) {
	s := newService(t)
	admin := s.admin()
	mc := s.mc()
	nobody := s.phone()

	checked := 0
	for _, pattern := range s.api.Routes() {
		method, path, _ := strings.Cut(pattern, " ")
		adminOnly := strings.HasPrefix(path, "/api/admin/") || path == "/api/openapi.yaml" || path == "/api/docs"
		mcOnly := strings.HasPrefix(path, "/api/mc/")
		if !adminOnly && !mcOnly && path != "/api/me" {
			continue
		}
		checked++
		// An id that names nothing: with id 1 the admin would forget its own session
		// half-way through this loop.
		path = strings.ReplaceAll(path, "{id}", "999")

		want(t, pattern+" without a session", nobody.do(method, path, nil), 401, "not_signed_in")
		a := nobody.do(method, path, nil, "Authorization", "Bearer made-up-token")
		want(t, pattern+" with a made-up token", a, 401, "not_signed_in")

		// The other role is refused, streams included: a refusal is an ordinary answer.
		if adminOnly {
			want(t, pattern+" as MC", mc.do(method, path, nil), 403, "forbidden")
		}
		if mcOnly {
			want(t, pattern+" as admin", admin.do(method, path, nil), 403, "forbidden")
		}
		if strings.HasSuffix(path, "/events") {
			continue // a stream: opening it with the right role is tested with the streams
		}
		// The right role gets past the guard: whatever the answer, it is not 401 or 403.
		if !adminOnly {
			if a := mc.do(method, path, nil); a.status == 401 || a.status == 403 {
				t.Errorf("%s as MC: refused with %d", pattern, a.status)
			}
		}
		if !mcOnly {
			if a := admin.do(method, path, nil); a.status == 401 || a.status == 403 {
				t.Errorf("%s as admin: refused with %d", pattern, a.status)
			}
		}
	}
	if checked < 25 {
		t.Errorf("only %d staff routes were found in the table; the test is looking in the wrong place", checked)
	}
}

// The desktop app has no cookie jar tied to a site: it asks for its session in the body and
// sends it back in a header.
func TestSessionInAHeader(t *testing.T) {
	s := newService(t)
	s.account(adminName, auth.Admin, goodPassword)
	app := s.phone()

	in := app.post("/api/session", map[string]any{"name": adminName, "password": goodPassword, "token": true})
	token, _ := field(in, "token").(string)
	if in.status != 200 || len(token) < 26 {
		t.Fatalf("sign in for a token: %d %s", in.status, in.body)
	}
	if len(in.header["Set-Cookie"]) != 0 {
		t.Errorf("a cookie was set although the session was asked for in the body: %v", in.header["Set-Cookie"])
	}
	auth := []string{"Authorization", "Bearer " + token}

	if me := app.do("GET", "/api/me", nil, auth...); me.status != 200 || field(me, "role") != "admin" {
		t.Errorf("me with the header: %d %s", me.status, me.body)
	}

	// A write that a page of another site makes a browser send is refused when the session
	// is a cookie, since the browser attaches cookies by itself...
	browser := s.signIn(adminName, goodPassword, false)
	forged := browser.do("POST", "/api/admin/room", map[string]any{"name": "Piège"}, "Sec-Fetch-Site", "cross-site")
	want(t, "cross-site write with the cookie", forged, 403, "cross_origin")
	// ...and passes with the header, which nothing attaches by itself.
	viaHeader := app.do("POST", "/api/admin/room", map[string]any{"name": "Soirée"},
		"Authorization", "Bearer "+token, "Sec-Fetch-Site", "cross-site")
	if viaHeader.status != 201 {
		t.Errorf("write with the header: %d %s", viaHeader.status, viaHeader.body)
	}
	// That shortcut must not become a way round: with a header, the cookie is not even
	// looked at, so a valid cookie plus a made-up header is nobody.
	sneaky := browser.do("DELETE", "/api/admin/room", nil, "Authorization", "Bearer nothing", "Sec-Fetch-Site", "cross-site")
	want(t, "valid cookie with a made-up header", sneaky, 401, "not_signed_in")

	// Signing out with the header ends that session.
	if out := app.do("DELETE", "/api/session", nil, auth...); out.status != 204 {
		t.Errorf("sign out: %d", out.status)
	}
	want(t, "after signing out", app.do("GET", "/api/me", nil, auth...), 401, "not_signed_in")
}

// A remembered device that is used pushes its end date forward, in the database and in the
// browser's cookie.
func TestARememberedDeviceIsRenewed(t *testing.T) {
	s := newService(t)
	mc := s.mc() // signed in with "remember"

	if a := mc.get("/api/me"); a.cookie("session") != nil {
		t.Error("the cookie was sent again a moment after signing in")
	}
	later := time.Now().Add(2 * time.Hour)
	s.store.Now = func() time.Time { return later }
	a := mc.get("/api/me")
	if c := a.cookie("session"); a.status != 200 || c == nil || c.MaxAge != int(auth.RememberLifetime.Seconds()) {
		t.Errorf("two hours later: status %d, cookie %+v", a.status, a.cookie("session"))
	}

	// A plain session is never extended, and ends after 12 hours.
	admin := s.admin()
	later = later.Add(11 * time.Hour)
	if a := admin.get("/api/me"); a.status != 200 || a.cookie("session") != nil {
		t.Errorf("plain session after 11 hours: status %d, cookie %v", a.status, a.cookie("session"))
	}
	later = later.Add(2 * time.Hour)
	want(t, "plain session after 13 hours", admin.get("/api/me"), 401, "not_signed_in")
}

// A record made with weaker settings is replaced at the next successful sign-in.
func TestAnOldPasswordRecordIsRenewed(t *testing.T) {
	s := newService(t)
	weak, _ := auth.ParseParams("m=8192,t=2,p=1") // not the settings of the service under test
	old, err := auth.NewHasher(weak, 1)
	if err != nil {
		t.Fatal(err)
	}
	record, _ := old.Hash(t.Context(), goodPassword)
	if _, err := s.store.CreateUser(t.Context(), adminName, auth.Admin, record); err != nil {
		t.Fatal(err)
	}

	// A failed sign-in does not touch the record.
	s.phone().post("/api/session", map[string]any{"name": adminName, "password": otherPassword})
	if u, _ := s.store.UserByName(t.Context(), adminName); u.PasswordHash != record {
		t.Error("a wrong password changed the stored record")
	}

	s.signIn(adminName, goodPassword, false)
	u, _ := s.store.UserByName(t.Context(), adminName)
	if u.PasswordHash == record || !strings.Contains(u.PasswordHash, "m=8192,t=1,p=1") {
		t.Errorf("the record was not renewed with the current settings: %s", u.PasswordHash)
	}
	// And the password still works.
	s.signIn(adminName, goodPassword, false)
}

func TestDeviceLabels(t *testing.T) {
	s := newService(t)
	s.account(adminName, auth.Admin, goodPassword)
	agents := map[string]string{
		"Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36":                   "Android, Chrome",
		"Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1": "iPhone, Safari",
		"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15":                   "Mac or iPad, Safari",
		"Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0":                                                                  "Linux, Firefox",
		"curl/8.5.0": "Unknown device",
	}
	b := s.phone()
	for agent := range agents {
		a := b.do("POST", "/api/session", map[string]any{"name": adminName, "password": goodPassword}, "User-Agent", agent)
		if a.status != 200 {
			t.Fatalf("sign in: %d %s", a.status, a.body)
		}
	}
	devices := b.get("/api/admin/devices")
	seen := map[string]bool{}
	for _, d := range list(devices, "devices") {
		seen[d.(map[string]any)["label"].(string)] = true
	}
	for _, label := range agents {
		if !seen[label] {
			t.Errorf("no device labelled %q in %v", label, seen)
		}
	}
}

// How long a refusal takes must not say whether the account exists. With a hasher that costs
// real time, an unknown name has to take about as long as a wrong password; without the decoy
// check it would answer some fifty times faster.
func TestAnUnknownNameTakesAsLongAsAWrongPassword(t *testing.T) {
	params, _ := auth.ParseParams("m=32768,t=3,p=1") // tens of milliseconds per check
	costly, err := auth.NewHasher(params, 2)
	if err != nil {
		t.Fatal(err)
	}
	s := newService(t, func(cfg *httpapi.Config) {
		cfg.Hasher = costly
		cfg.Limits.SignInPerAddress = httpapi.Rate{Burst: 100, Every: time.Second}
	})
	record, _ := costly.Hash(t.Context(), goodPassword)
	if _, err := s.store.CreateUser(t.Context(), adminName, auth.Admin, record); err != nil {
		t.Fatal(err)
	}
	b := s.phone()

	// The fastest of several tries is the least disturbed by the rest of the machine.
	fastest := func(name string) time.Duration {
		best := time.Hour
		for range 5 {
			start := time.Now()
			want(t, "sign in as "+name, b.post("/api/session", map[string]any{"name": name, "password": otherPassword}), 401, "bad_credentials")
			best = min(best, time.Since(start))
		}
		return best
	}
	wrongPassword := fastest(adminName)
	unknownName := fastest("Personne")
	t.Logf("wrong password: %v, unknown name: %v", wrongPassword, unknownName)
	if unknownName < wrongPassword/2 {
		t.Errorf("an unknown name is refused in %v, a wrong password in %v: the difference tells which accounts exist",
			unknownName, wrongPassword)
	}
}
