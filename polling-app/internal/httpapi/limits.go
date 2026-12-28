package httpapi

import (
	"math"
	"net"
	"net/http"
	"net/netip"
	"strconv"
	"time"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/limit"
)

// Rate is "Burst at once, then one every Every".
type Rate struct {
	Burst int
	Every time.Duration
}

// Limits are the rate limits of the service. Each one names who is counted.
type Limits struct {
	// SignInPerAddress and SignInPerAccount count sign-in attempts, right or wrong. They
	// slow a guesser down and never lock anyone out for good: a bucket always refills.
	SignInPerAddress Rate
	SignInPerAccount Rate

	// WrongCodePerAddress counts only the wrong codes typed from one address. It must not
	// count successes: on mobile data, hundreds of phones in one hall can reach the service
	// through a handful of addresses shared by their operator, all within the same minute.
	WrongCodePerAddress Rate

	// VotePerPhone counts the votes of one browser token. Changing one's mind ten times is
	// fine; a script hammering the route is not.
	VotePerPhone Rate

	// ProposalPerAccount counts the questions an account proposes.
	ProposalPerAccount Rate
}

var defaultLimits = Limits{
	SignInPerAddress:    Rate{Burst: 10, Every: 30 * time.Second},
	SignInPerAccount:    Rate{Burst: 20, Every: 15 * time.Second},
	WrongCodePerAddress: Rate{Burst: 30, Every: 10 * time.Second},
	VotePerPhone:        Rate{Burst: 20, Every: 500 * time.Millisecond},
	ProposalPerAccount:  Rate{Burst: 10, Every: 20 * time.Second},
}

type limiters struct {
	signInAddress, signInAccount, wrongCode, vote, proposal *limit.Limiter
}

func newLimiters(l Limits) limiters {
	make := func(r, fallback Rate) *limit.Limiter {
		if r.Burst <= 0 || r.Every <= 0 {
			r = fallback
		}
		return limit.New(r.Burst, r.Every)
	}
	return limiters{
		signInAddress: make(l.SignInPerAddress, defaultLimits.SignInPerAddress),
		signInAccount: make(l.SignInPerAccount, defaultLimits.SignInPerAccount),
		wrongCode:     make(l.WrongCodePerAddress, defaultLimits.WrongCodePerAddress),
		vote:          make(l.VotePerPhone, defaultLimits.VotePerPhone),
		proposal:      make(l.ProposalPerAccount, defaultLimits.ProposalPerAccount),
	}
}

// allow takes a token for key and, when there is none, answers 429 itself and returns false.
func (s *Server) allow(w http.ResponseWriter, r *http.Request, l *limit.Limiter, key string) bool {
	ok, wait := l.Allow(key)
	if !ok {
		s.tooMany(w, r, wait)
	}
	return ok
}

// tooMany answers 429. Retry-After is how a well-behaved client learns when to come back, in
// whole seconds.
func (s *Server) tooMany(w http.ResponseWriter, r *http.Request, wait time.Duration) {
	w.Header().Set("Retry-After", strconv.Itoa(int(math.Ceil(wait.Seconds()))))
	s.refuse(w, r, http.StatusTooManyRequests, "too_many", "too many attempts, wait a moment")
}

// address returns where the request comes from, as a key for the limits. It is used in memory
// and never written anywhere: not in the database, not in the log.
func (s *Server) address(r *http.Request) string {
	raw := ""
	if s.clientHdr != "" {
		// Behind an intermediary, every connection comes from the intermediary. It writes
		// the client's address in a header (see Config.ClientAddress).
		raw = r.Header.Get(s.clientHdr)
	}
	if raw == "" {
		host, _, err := net.SplitHostPort(r.RemoteAddr)
		if err != nil {
			return r.RemoteAddr
		}
		raw = host
	}
	addr, err := netip.ParseAddr(raw)
	if err != nil {
		return raw
	}
	// An IPv6 customer does not get one address but a block of 2^64 of them, and can use a
	// new one for every request. The block is what identifies them.
	if addr.Is6() && !addr.Is4In6() {
		if prefix, err := addr.Prefix(64); err == nil {
			return prefix.String()
		}
	}
	return addr.Unmap().String()
}
