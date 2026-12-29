package auth

import (
	"crypto/rand"
	"time"
)

// Role is what an account may do.
type Role string

const (
	Admin Role = "admin" // prepares and runs the vote, manages accounts
	MC    Role = "mc"    // sees the counts and the outcome, proposes questions
)

// MayBeRemembered says whether a session of this role may last RememberLifetime in a browser.
// Only the MC's: a tablet that falls into other hands can then read counts and send
// proposals, nothing more. A remembered admin browser would hand over the whole show.
func (r Role) MayBeRemembered() bool {
	return r == MC
}

// How long a sign-in lasts.
const (
	// A plain session: one evening.
	SessionLifetime = 12 * time.Hour
	// A remembered device: 90 days after its last use, not after the sign-in. The store
	// pushes the end date forward as the device is used.
	RememberLifetime = 90 * 24 * time.Hour
)

// NewToken draws the secret a signed-in browser holds: at least 128 random bits as text. The
// server keeps only its SHA-256, like for spectators and for the same reason.
func NewToken() string {
	return rand.Text()
}
