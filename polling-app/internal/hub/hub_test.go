package hub_test

import (
	"context"
	"errors"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/hub"
)

// next returns the event waiting on ch, and false if none arrives shortly.
func next(ch <-chan hub.Event) (hub.Event, bool) {
	select {
	case ev := <-ch:
		return ev, true
	case <-time.After(time.Second):
		return hub.Event{}, false
	}
}

// none reports whether ch stays silent.
func none(ch <-chan hub.Event) bool {
	select {
	case <-ch:
		return false
	case <-time.After(30 * time.Millisecond):
		return true
	}
}

func TestEveryListenerHears(t *testing.T) {
	h := hub.New()
	a, leaveA := h.Subscribe()
	b, leaveB := h.Subscribe()
	defer leaveA()
	defer leaveB()

	want := hub.Event{Room: 1, Version: 2}
	h.Publish(want)
	for name, ch := range map[string]<-chan hub.Event{"a": a, "b": b} {
		if got, ok := next(ch); !ok || got != want {
			t.Errorf("listener %s got %+v (received: %v), want %+v", name, got, ok, want)
		}
	}
}

func TestTheSameEventIsSaidOnce(t *testing.T) {
	h := hub.New()
	ch, leave := h.Subscribe()
	defer leave()

	ev := hub.Event{Room: 1, Version: 2}
	h.Publish(ev)
	h.Publish(ev)
	if _, ok := next(ch); !ok {
		t.Fatal("the first publication did not arrive")
	}
	if !none(ch) {
		t.Error("the same event was delivered twice")
	}
	// A hub that has just started says nothing for "no room": that is where it starts.
	h2 := hub.New()
	ch2, leave2 := h2.Subscribe()
	defer leave2()
	h2.Publish(hub.Event{})
	if !none(ch2) {
		t.Error("an empty hub announced the empty state")
	}
}

// A listener that never reads must not block the hub, and when it finally reads it must get
// the latest event, not the oldest.
func TestASlowListenerGetsTheLatest(t *testing.T) {
	h := hub.New()
	slow, leave := h.Subscribe()
	defer leave()

	done := make(chan struct{})
	go func() {
		for v := int64(1); v <= 1000; v++ {
			h.Publish(hub.Event{Room: 1, Version: v})
		}
		close(done)
	}()
	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("Publish waited for a listener that was not reading")
	}

	if got, ok := next(slow); !ok || got.Version != 1000 {
		t.Errorf("got version %d (received: %v), want 1000, the latest", got.Version, ok)
	}
	if !none(slow) {
		t.Error("an out-of-date event was kept behind the latest")
	}
}

// The case that a first version of Event got wrong: "no room is open" before a show and after
// it must not be the same event, or a room opened and closed between two looks is never
// announced.
func TestAClosedRoomIsNotTheSameAsNoRoom(t *testing.T) {
	h := hub.New()
	ch, leave := h.Subscribe()
	defer leave()

	closed := hub.Event{Room: 1, Version: 2, Open: false}
	h.Publish(closed)
	if got, ok := next(ch); !ok || got != closed {
		t.Errorf("got %+v (received: %v), want %+v", got, ok, closed)
	}
}

func TestLeaving(t *testing.T) {
	h := hub.New()
	ch, leave := h.Subscribe()
	if h.Len() != 1 {
		t.Fatalf("listeners = %d, want 1", h.Len())
	}
	leave()
	leave() // twice is harmless
	if h.Len() != 0 {
		t.Errorf("listeners = %d after leaving, want 0", h.Len())
	}
	h.Publish(hub.Event{Room: 1, Version: 1})
	if !none(ch) {
		t.Error("an event was delivered after leaving")
	}
}

// Listeners come and go while events are published, all at once. The assertions are light;
// the real check is the race detector, which fails this test on any unprotected access.
func TestEverythingAtOnce(t *testing.T) {
	h := hub.New()
	var wg sync.WaitGroup
	var heard atomic.Int64

	for range 50 {
		wg.Go(func() {
			for range 20 {
				ch, leave := h.Subscribe()
				select {
				case <-ch:
					heard.Add(1)
				case <-time.After(time.Millisecond):
				}
				leave()
			}
		})
	}
	wg.Go(func() {
		for v := int64(1); v <= 2000; v++ {
			h.Publish(hub.Event{Room: 1, Version: v})
		}
	})
	wg.Wait()

	if h.Len() != 0 {
		t.Errorf("listeners = %d once everyone left, want 0", h.Len())
	}
	t.Logf("%d events heard", heard.Load())
}

func TestWatch(t *testing.T) {
	h := hub.New()
	ch, leave := h.Subscribe()
	defer leave()

	// What the "database" says. An atomic value can be read and written from several
	// goroutines without a mutex; the test changes it while Watch reads it.
	var version atomic.Int64
	var broken atomic.Bool
	version.Store(1)
	read := func(context.Context) (hub.Event, error) {
		if broken.Load() {
			return hub.Event{}, errors.New("disk on fire")
		}
		return hub.Event{Room: 1, Version: version.Load()}, nil
	}
	reports := make(chan error, 10)

	ctx, stop := context.WithCancel(t.Context())
	stopped := make(chan struct{})
	go func() {
		h.Watch(ctx, 5*time.Millisecond, read, func(err error) { reports <- err })
		close(stopped)
	}()

	if got, ok := next(ch); !ok || got.Version != 1 {
		t.Fatalf("at start: got %+v (received: %v), want version 1", got, ok)
	}
	if !none(ch) {
		t.Error("an event was published although nothing changed")
	}

	version.Store(2)
	if got, ok := next(ch); !ok || got.Version != 2 {
		t.Errorf("after a change: got %+v (received: %v), want version 2", got, ok)
	}

	// A failure is reported once, not at every tick, and so is the recovery.
	broken.Store(true)
	select {
	case err := <-reports:
		if err == nil {
			t.Error("the failure was reported as a recovery")
		}
	case <-time.After(time.Second):
		t.Fatal("the failure was not reported")
	}
	time.Sleep(30 * time.Millisecond) // several failed ticks
	version.Store(3)
	broken.Store(false)
	select {
	case err := <-reports:
		if err != nil {
			t.Errorf("a second failure was reported instead of the recovery: %v", err)
		}
	case <-time.After(time.Second):
		t.Fatal("the recovery was not reported")
	}
	if got, ok := next(ch); !ok || got.Version != 3 {
		t.Errorf("after the recovery: got %+v (received: %v), want version 3", got, ok)
	}

	// Cancelling the context must end the goroutine. A goroutine that cannot be stopped is
	// a leak: it holds its memory, and here its database reads, for as long as the program
	// runs.
	stop()
	select {
	case <-stopped:
	case <-time.After(time.Second):
		t.Fatal("Watch did not stop when its context was cancelled")
	}
}
