// Package limit slows down whoever asks too often.
//
// The method is the token bucket. Each caller has a bucket that holds up to Burst tokens and
// is refilled at a steady pace. A request takes one token; with none left it is refused, and
// told how long to wait. So a caller can do Burst things at once, which is what a person
// needs, and then no faster than the refill, which is what stops a program.
//
// Everything is kept in memory. A restart forgets it, which costs nothing: the limits protect
// the service minute by minute, they are not a record.
package limit

import (
	"sync"
	"time"
)

// Limiter holds one bucket per key. A key is whatever identifies the caller for the rule at
// hand: an address, an account name, a browser token.
type Limiter struct {
	burst float64       // how many tokens a bucket holds
	every time.Duration // how long one token takes to come back

	// Now is the clock, replaced in tests.
	Now func() time.Time

	mu      sync.Mutex
	buckets map[string]*bucket
	swept   time.Time // when the buckets nobody uses were last thrown away
}

type bucket struct {
	tokens float64
	seen   time.Time // when tokens was last brought up to date
}

// New returns a limiter that allows burst requests at once per key, then one every `every`.
func New(burst int, every time.Duration) *Limiter {
	return &Limiter{
		burst:   float64(burst),
		every:   every,
		Now:     time.Now,
		buckets: map[string]*bucket{},
	}
}

// Allow takes one token from the bucket of key. When the bucket is empty it returns false and
// how long until a token is back.
func (l *Limiter) Allow(key string) (ok bool, wait time.Duration) {
	now := l.Now()

	l.mu.Lock()
	defer l.mu.Unlock()
	l.sweep(now)

	b := l.buckets[key]
	if b == nil {
		// A key never seen has a full bucket.
		b = &bucket{tokens: l.burst, seen: now}
		l.buckets[key] = b
	}
	// The bucket is not refilled by a timer. It is brought up to date when someone looks:
	// the time since the last look is converted into tokens. A thousand idle keys cost
	// nothing.
	b.tokens = min(l.burst, b.tokens+float64(now.Sub(b.seen))/float64(l.every))
	b.seen = now

	if b.tokens < 1 {
		missing := 1 - b.tokens
		return false, time.Duration(missing * float64(l.every))
	}
	b.tokens--
	return true, 0
}

// Blocked and Charge are for rules that count only failures, such as wrong codes. Blocked is
// asked before the attempt is looked at and takes nothing; Charge is called after an attempt
// that failed.
//
// Why not simply Allow before every attempt, and give the token back on success? Because
// attempts that arrive together would each hold a token while they are being looked at: a
// hundred honest requests at the same instant would empty a bucket of thirty, and seventy
// would be refused although none of them failed. That is exactly what a hall of phones
// joining a room from one shared address looks like.
//
// The price of counting afterwards is that attempts arriving together are all looked at
// before any of them is charged. Charge therefore lets the bucket go into debt: a burst of a
// thousand wrong guesses passes once, and is then paid for by a block a thousand tokens long.
// Over time the rate is the same; only its shape differs.

// Blocked says whether key has no token left, and for how long.
func (l *Limiter) Blocked(key string) (blocked bool, wait time.Duration) {
	now := l.Now()
	l.mu.Lock()
	defer l.mu.Unlock()
	l.sweep(now)

	b := l.buckets[key]
	if b == nil {
		return false, 0
	}
	b.tokens = min(l.burst, b.tokens+float64(now.Sub(b.seen))/float64(l.every))
	b.seen = now
	if b.tokens < 1 {
		return true, time.Duration((1 - b.tokens) * float64(l.every))
	}
	return false, 0
}

// maxDebt bounds how far below zero a bucket can go, in multiples of its size, so that one
// burst cannot block an address for days.
const maxDebt = 10

// Charge takes one token from key, into debt if need be.
func (l *Limiter) Charge(key string) {
	now := l.Now()
	l.mu.Lock()
	defer l.mu.Unlock()

	b := l.buckets[key]
	if b == nil {
		b = &bucket{tokens: l.burst, seen: now}
		l.buckets[key] = b
	}
	b.tokens = min(l.burst, b.tokens+float64(now.Sub(b.seen))/float64(l.every))
	b.seen = now
	b.tokens = max(b.tokens-1, -maxDebt*l.burst)
}

// sweep forgets the buckets that have had time to fill up again: a full bucket and no bucket
// are the same thing. Without it, a program that sends each request under a new key would
// make the map grow until the memory is gone. The caller holds the lock.
func (l *Limiter) sweep(now time.Time) {
	full := time.Duration(l.burst * float64(l.every)) // the time an empty bucket takes to fill
	if now.Sub(l.swept) < full {
		return
	}
	l.swept = now
	for key, b := range l.buckets {
		// The time this bucket needs to be full again, from where it was last left. A
		// bucket in debt needs longer than an empty one.
		refill := time.Duration((l.burst - b.tokens) * float64(l.every))
		if now.Sub(b.seen) >= refill {
			delete(l.buckets, key)
		}
	}
}

// Len returns how many keys are being followed. Used by tests.
func (l *Limiter) Len() int {
	l.mu.Lock()
	defer l.mu.Unlock()
	return len(l.buckets)
}
