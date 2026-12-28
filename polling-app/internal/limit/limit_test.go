package limit_test

import (
	"fmt"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/limit"
)

// clock is a time the test moves by hand. Waiting for real time would make the test slow, and
// worse, sometimes wrong on a busy machine.
type clock struct{ now time.Time }

func (c *clock) advance(d time.Duration) { c.now = c.now.Add(d) }

func newLimiter(burst int, every time.Duration) (*limit.Limiter, *clock) {
	c := &clock{now: time.Date(2027, 1, 15, 20, 30, 0, 0, time.UTC)}
	l := limit.New(burst, every)
	l.Now = func() time.Time { return c.now }
	return l, c
}

func TestBurstThenSteady(t *testing.T) {
	l, c := newLimiter(3, 10*time.Second)

	for i := range 3 {
		if ok, _ := l.Allow("a"); !ok {
			t.Fatalf("request %d of the burst was refused", i+1)
		}
	}
	ok, wait := l.Allow("a")
	if ok || wait != 10*time.Second {
		t.Errorf("fourth at once: ok = %v, wait = %v, want refused for 10s", ok, wait)
	}

	// Being refused costs nothing: the wait announced is still right 4 seconds later.
	c.advance(4 * time.Second)
	if ok, wait := l.Allow("a"); ok || wait != 6*time.Second {
		t.Errorf("after 4s: ok = %v, wait = %v, want refused for 6s", ok, wait)
	}
	c.advance(6 * time.Second)
	if ok, _ := l.Allow("a"); !ok {
		t.Error("after the announced wait: still refused")
	}
	if ok, _ := l.Allow("a"); ok {
		t.Error("one token came back, two requests passed")
	}

	// A long silence fills the bucket, and no more than the bucket.
	c.advance(time.Hour)
	passed := 0
	for range 10 {
		if ok, _ := l.Allow("a"); ok {
			passed++
		}
	}
	if passed != 3 {
		t.Errorf("after an hour of silence %d requests passed at once, want 3", passed)
	}
}

// A bucket never holds more than its size, however long its key stayed silent. The other key
// is there so that the silent one is neither swept away nor refilled by a fresh start: it is
// the same bucket that is looked at again, 54 seconds later.
func TestASilentKeyGetsOneBucketAndNoMore(t *testing.T) {
	l, c := newLimiter(3, 10*time.Second)
	l.Allow("other") // the first look also sweeps, at second 0
	c.advance(5 * time.Second)
	for range 3 {
		l.Allow("a") // emptied at second 5
	}
	c.advance(25 * time.Second)
	l.Allow("other") // sweeps at second 30: "a" has been silent for 25 s, not yet full, kept
	c.advance(29 * time.Second)

	passed := 0
	for range 10 {
		if ok, _ := l.Allow("a"); ok {
			passed++
		}
	}
	if passed != 3 {
		t.Errorf("after 54 seconds of silence %d requests passed at once, want 3", passed)
	}
}

func TestKeysDoNotShare(t *testing.T) {
	l, _ := newLimiter(1, time.Minute)
	if ok, _ := l.Allow("a"); !ok {
		t.Fatal("first request of a refused")
	}
	if ok, _ := l.Allow("a"); ok {
		t.Error("second request of a passed")
	}
	if ok, _ := l.Allow("b"); !ok {
		t.Error("b pays for what a did")
	}
}

// With Blocked and Charge, only failures use up the bucket, however many successes arrive
// together.
func TestOnlyFailuresAreCharged(t *testing.T) {
	l, c := newLimiter(3, 10*time.Second)

	// A hall of phones joining at the same instant: none is charged, none is blocked.
	for i := range 500 {
		if blocked, _ := l.Blocked("hall"); blocked {
			t.Fatalf("honest request %d was blocked", i+1)
		}
	}

	// Three failures empty the bucket.
	for range 3 {
		if blocked, _ := l.Blocked("guesser"); blocked {
			t.Fatal("blocked before the bucket was empty")
		}
		l.Charge("guesser")
	}
	blocked, wait := l.Blocked("guesser")
	if !blocked || wait != 10*time.Second {
		t.Errorf("after 3 failures: blocked = %v, wait = %v, want blocked for 10s", blocked, wait)
	}
	c.advance(10 * time.Second)
	if blocked, _ := l.Blocked("guesser"); blocked {
		t.Error("still blocked after the announced wait")
	}
}

// Failures that arrive together are all looked at before any is charged. The bucket goes into
// debt, and the block that follows is as long as the burst was large.
func TestABurstOfFailuresIsPaidFor(t *testing.T) {
	l, c := newLimiter(3, 10*time.Second)
	for range 13 { // 13 guesses got through at once: 10 more than the bucket holds
		l.Charge("guesser")
	}
	blocked, wait := l.Blocked("guesser")
	if !blocked || wait != 110*time.Second {
		t.Errorf("after 13 failures at once: blocked = %v, wait = %v, want blocked for 110s", blocked, wait)
	}
	// A bucket in debt is not forgotten when the idle ones are swept, or the debt would be
	// wiped by waiting a little.
	c.advance(31 * time.Second)
	l.Blocked("someone else")
	if blocked, _ := l.Blocked("guesser"); !blocked {
		t.Error("the debt was forgotten after 31 seconds")
	}
	c.advance(80 * time.Second)
	if blocked, _ := l.Blocked("guesser"); blocked {
		t.Error("still blocked after the debt was paid")
	}

	// The debt has a floor: a flood cannot block an address for days.
	for range 10_000 {
		l.Charge("flood")
	}
	if _, wait := l.Blocked("flood"); wait != 31*10*time.Second {
		t.Errorf("after a flood: wait = %v, want 310s (ten buckets of debt, plus one token)", wait)
	}
}

// A caller that changes key at every request must not make the memory grow for ever.
func TestIdleKeysAreForgotten(t *testing.T) {
	l, c := newLimiter(2, time.Second)
	for i := range 1000 {
		l.Allow(fmt.Sprintf("key-%d", i))
	}
	if l.Len() != 1000 {
		t.Fatalf("%d keys followed, want 1000", l.Len())
	}
	c.advance(3 * time.Second) // longer than a bucket takes to fill
	l.Allow("someone else")
	if l.Len() != 1 {
		t.Errorf("%d keys followed after they all had time to fill, want 1", l.Len())
	}

	// A key in use is not forgotten: its bucket is not full.
	l2, c2 := newLimiter(2, time.Second)
	l2.Allow("busy")
	l2.Allow("busy")
	for range 5 {
		c2.advance(900 * time.Millisecond)
		l2.Allow("busy")
	}
	if ok, _ := l2.Allow("busy"); ok {
		t.Error("a busy key was given a fresh bucket")
	}
}

// Many goroutines on one key: exactly the burst passes. Run with -race.
func TestManyAtOnce(t *testing.T) {
	l, _ := newLimiter(50, time.Hour)
	var passed atomic.Int64
	var wg sync.WaitGroup
	for range 200 {
		wg.Go(func() {
			if ok, _ := l.Allow("a"); ok {
				passed.Add(1)
			}
		})
	}
	wg.Wait()
	if passed.Load() != 50 {
		t.Errorf("%d requests passed, want 50", passed.Load())
	}
}
