package httpapi

import (
	"context"
	"errors"
	"net/http"
	"slices"
	"strings"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/auth"
	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/store"
)

// bearer is how a session travels in the Authorization header: "Bearer <token>".
const bearer = "Bearer "

// cookieName is the name of the session cookie.
//
// Over HTTPS it starts with "__Host-". Browsers treat that prefix as a promise and refuse to
// store such a cookie unless it is HTTPS-only, bound to this exact host and valid for the
// whole site. A page on another name under the same domain then cannot plant a session
// cookie of its choosing here. Over plain HTTP, on a laptop, the prefix cannot be used.
func (s *Server) cookieName() string {
	if s.secure {
		return "__Host-session"
	}
	return "session"
}

// sessionToken returns the token the request carries, and whether it came in the header.
func (s *Server) sessionToken(r *http.Request) (token string, inHeader bool) {
	if h := r.Header.Get("Authorization"); strings.HasPrefix(h, bearer) {
		// A request with the header is judged on the header alone, never on a cookie that
		// happens to come along: that is what makes skipping the same-site check sound.
		return strings.TrimPrefix(h, bearer), true
	}
	c, err := r.Cookie(s.cookieName())
	if err != nil {
		return "", false
	}
	return c.Value, false
}

func (s *Server) setSession(w http.ResponseWriter, token string, remembered bool) {
	life := auth.SessionLifetime
	if remembered {
		life = auth.RememberLifetime
	}
	http.SetCookie(w, &http.Cookie{
		Name:     s.cookieName(),
		Value:    token,
		Path:     "/",
		MaxAge:   int(life.Seconds()),
		HttpOnly: true,
		Secure:   s.secure,
		SameSite: http.SameSiteStrictMode,
	})
}

func (s *Server) clearSession(w http.ResponseWriter) {
	http.SetCookie(w, &http.Cookie{
		Name: s.cookieName(), Value: "", Path: "/", MaxAge: -1, // a negative age deletes
		HttpOnly: true, Secure: s.secure, SameSite: http.SameSiteStrictMode,
	})
}

// staffHandler is a handler that knows who is asking.
type staffHandler func(w http.ResponseWriter, r *http.Request, who store.Session)

// only returns the wrapper that reserves handlers to the roles listed. This is where every
// staff route is protected: a handler wrapped by it cannot run without a valid session of one
// of those roles, and a route that forgets the wrapper does not compile into the table, since
// its handler has the wrong type.
//
// The roles are separate, not ranked: the admin's session is refused on the MC's routes as
// the MC's is on the admin's. An admin password typed on the MC's tablet must not work
// there, or the tablet ends up holding the keys to the whole show.
func (s *Server) only(allowed ...auth.Role) func(staffHandler) http.HandlerFunc {
	return func(next staffHandler) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			token, inHeader := s.sessionToken(r)
			if token == "" || len(token) > 128 {
				s.refuse(w, r, http.StatusUnauthorized, "not_signed_in", "sign in first")
				return
			}
			who, err := s.store.SessionByToken(r.Context(), store.HashToken(token))
			if errors.Is(err, store.ErrNoSession) {
				s.refuse(w, r, http.StatusUnauthorized, "not_signed_in", "sign in first")
				return
			}
			if err != nil {
				s.fail(w, r, err)
				return
			}
			// 401 says "I do not know who you are", 403 "I know, and the answer is no".
			if !slices.Contains(allowed, who.Role) {
				s.refuse(w, r, http.StatusForbidden, "forbidden", "this account may not do that")
				return
			}
			// The store has just pushed the end of a remembered session forward; the
			// cookie has its own end date and must follow.
			if who.Renewed && !inHeader {
				s.setSession(w, token, true)
			}
			next(w, r, who)
		}
	}
}

// meDoc says who is signed in (schema Me in api/openapi.yaml).
type meDoc struct {
	Name string `json:"name"`
	Role string `json:"role"`
	// Token is only filled for a client that asked for its session in the body, to carry
	// it in a header afterwards. A browser page never asks: its session stays in a cookie
	// that scripts cannot read.
	Token string `json:"token,omitempty"`
}

func (s *Server) handleSignIn(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name     string `json:"name"`
		Password string `json:"password"`
		Remember bool   `json:"remember"`
		Token    bool   `json:"token"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}
	name := strings.TrimSpace(in.Name)
	if name == "" || in.Password == "" {
		s.refuse(w, r, http.StatusBadRequest, "bad_request", "name and password are required")
		return
	}

	// Both limits are taken before the password is looked at: checking a password is the
	// expensive part, and it is exactly what a guesser wants done many times.
	if !s.allow(w, r, s.limits.signInAddress, s.address(r)) ||
		!s.allow(w, r, s.limits.signInAccount, strings.ToLower(name)) {
		return
	}

	const wrong = "wrong name or password" // the same answer whichever of the two is wrong
	user, err := s.store.UserByName(r.Context(), name)
	if errors.Is(err, store.ErrNoUser) {
		// Spend the time a real check takes, so that the delay of the answer does not
		// say whether the account exists.
		s.hasher.VerifyDecoy(r.Context(), in.Password)
		s.refuse(w, r, http.StatusUnauthorized, "bad_credentials", wrong)
		return
	}
	if err != nil {
		s.fail(w, r, err)
		return
	}
	ok, err := s.hasher.Verify(r.Context(), user.PasswordHash, in.Password)
	if err != nil {
		if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
			return // the client gave up while waiting for its turn
		}
		s.fail(w, r, err)
		return
	}
	if !ok {
		s.refuse(w, r, http.StatusUnauthorized, "bad_credentials", wrong)
		return
	}

	// The settings were raised since this record was made, and this is the one moment the
	// password is known: make the record again with the current ones.
	if s.hasher.Outdated(user.PasswordHash) {
		if record, err := s.hasher.Hash(r.Context(), in.Password); err == nil {
			if err := s.store.Rehash(r.Context(), user.ID, record); err != nil {
				s.log.WarnContext(r.Context(), "rehash password", "error", err)
			}
		}
	}

	token := auth.NewToken()
	label := "Desktop app"
	if !in.Token {
		label = deviceLabel(r.UserAgent())
	}
	// Decided here and not by the page: a page only hides the checkbox, and anyone can send
	// the field. The desktop app is the exception, since it keeps its token in the
	// operating system's own safe and not in a browser.
	remember := in.Remember && (user.Role.MayBeRemembered() || in.Token)
	if _, err := s.store.CreateSession(r.Context(), user.ID, store.HashToken(token), label, remember); err != nil {
		s.fail(w, r, err)
		return
	}
	s.log.InfoContext(r.Context(), "signed in", "account", user.Name, "role", string(user.Role), "device", label)

	me := meDoc{Name: user.Name, Role: string(user.Role)}
	if in.Token {
		me.Token = token
	} else {
		s.setSession(w, token, remember)
	}
	s.writeJSON(w, r, http.StatusOK, me)
}

func (s *Server) handleSignOut(w http.ResponseWriter, r *http.Request) {
	token, inHeader := s.sessionToken(r)
	if token != "" && len(token) <= 128 {
		if err := s.store.DeleteSession(r.Context(), store.HashToken(token)); err != nil {
			s.fail(w, r, err)
			return
		}
	}
	if !inHeader {
		s.clearSession(w)
	}
	// Signing out when not signed in is not an error: the result asked for is reached.
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleMe(w http.ResponseWriter, r *http.Request, who store.Session) {
	s.writeJSON(w, r, http.StatusOK, meDoc{Name: who.UserName, Role: string(who.Role)})
}

// deviceLabel turns a browser's description of itself into the few words the admin reads in
// the list of devices. It is a hint for a human, nothing relies on it.
func deviceLabel(userAgent string) string {
	has := func(part string) bool { return strings.Contains(userAgent, part) }

	device := "Unknown device"
	switch {
	case has("iPhone"):
		device = "iPhone"
	case has("iPad"):
		device = "iPad"
	case has("Android"):
		device = "Android"
	case has("Macintosh"):
		// An iPad asks for the desktop version of sites by default and then says it is
		// a Mac: the two cannot be told apart from here.
		device = "Mac or iPad"
	case has("Windows"):
		device = "Windows"
	case has("Linux"):
		device = "Linux"
	}

	browser := ""
	switch { // the order matters: Chrome also says "Safari", Edge also says "Chrome"
	case has("Firefox/") || has("FxiOS/"):
		browser = "Firefox"
	case has("Edg/") || has("EdgA/") || has("EdgiOS/"):
		browser = "Edge"
	case has("Chrome/") || has("CriOS/"):
		browser = "Chrome"
	case has("Safari/"):
		browser = "Safari"
	}
	if browser == "" {
		return device
	}
	return device + ", " + browser
}
