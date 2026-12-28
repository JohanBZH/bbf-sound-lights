package httpapi

import (
	"crypto/rand"
	"net/http"
	"time"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/store"
)

// errNotJoined is what a request without a usable cookie is refused with.
var errNotJoined = store.ErrNotParticipant

const (
	voterCookie = "voter"
	// Longer than any show, short enough that a phone is not followed from one month's
	// show to the next.
	voterLifetime = 24 * time.Hour
)

// voter returns the token hash of the browser that sent the request, and false when it
// carries no token.
//
// The value is not checked further. It is only ever hashed and looked up, so a made-up value
// is simply a browser that has not joined.
func voter(r *http.Request) (store.TokenHash, bool) {
	c, err := r.Cookie(voterCookie)
	if err != nil || c.Value == "" || len(c.Value) > 128 {
		return "", false
	}
	return store.HashToken(c.Value), true
}

// newVoter draws a token for a browser that has none. rand.Text gives at least 128 random
// bits as text, from the operating system's generator.
func newVoter() string {
	return rand.Text()
}

// setVoter gives the token to the browser.
func (s *Server) setVoter(w http.ResponseWriter, token string) {
	http.SetCookie(w, &http.Cookie{
		Name:   voterCookie,
		Value:  token,
		Path:   "/",
		MaxAge: int(voterLifetime.Seconds()),
		// Scripts cannot read it: a flaw in a page could not steal it.
		HttpOnly: true,
		// Sent over HTTPS only (see Config.SecureCookies).
		Secure: s.secure,
		// Sent only with requests that this site's own pages make. The page's requests
		// are all of that kind, so the strictest setting costs nothing.
		SameSite: http.SameSiteStrictMode,
	})
}
