package httpapi_test

import (
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/httpapi"
)

func TestStreamIsForPhonesInTheRoom(t *testing.T) {
	s := newService(t)
	p := s.phone()

	want(t, "no cookie", p.get("/api/events"), 401, "not_joined")
	room := s.openRoom(10)
	want(t, "room open, not joined", p.get("/api/events"), 401, "not_joined")
	// A refused stream must not stay registered in the hub.
	if n := s.hub.Len(); n != 0 {
		t.Errorf("listeners = %d after refused streams, want 0", n)
	}

	p.join(room)
	st := p.listen()
	if ct := st.header.Get("Content-Type"); ct != "text/event-stream" {
		t.Errorf("Content-Type = %q, want text/event-stream", ct)
	}
	if cc := st.header.Get("Cache-Control"); cc != "no-store" {
		t.Errorf("Cache-Control = %q, want no-store", cc)
	}
	// The first event gives the present version: a phone that reconnects knows at once
	// whether it missed something.
	if v := st.state(); v != 1 {
		t.Errorf("first event: version %d, want 1", v)
	}
}

func TestStreamAnnouncesEveryPublicChange(t *testing.T) {
	s := newService(t)
	room := s.openRoom(10)
	p := s.phone()
	p.join(room)
	st := p.listen()
	st.state() // the present version

	q := s.ask("Le roi doit-il partir ?", "Oui", "Non")
	if v := st.state(); v != 2 {
		t.Errorf("after the push: version %d, want 2", v)
	}

	// A vote changes nothing that the public sees: 150 votes must not wake 150 phones 150
	// times.
	p.vote(q, 1)
	if !st.quiet() {
		t.Error("a vote sent an event to the phones")
	}

	if _, err := s.store.CloseQuestion(t.Context(), q.ID); err != nil {
		t.Fatal(err)
	}
	if v := st.state(); v != 3 {
		t.Errorf("after the close: version %d, want 3", v)
	}
}

// The server cuts any response that lasts too long, and an idle connection gets cut by
// networks along the way. This test gives the server limits of a fraction of a second and
// keeps a stream open several times longer: it must survive, with its heartbeats, and still
// deliver.
func TestStreamOutlivesTheServerLimits(t *testing.T) {
	lim := limits{read: 150 * time.Millisecond, write: 150 * time.Millisecond}
	s := newServiceWith(t, lim, func(cfg *httpapi.Config) { cfg.Heartbeat = 20 * time.Millisecond })
	room := s.openRoom(10)
	p := s.phone()
	p.join(room)
	st := p.listen()
	st.state()

	pings := 0
	deadline := time.After(700 * time.Millisecond)
collect:
	for {
		select {
		case m, open := <-st.messages:
			if !open {
				t.Fatalf("the stream was cut after %d heartbeats", pings)
			}
			if m.comment == "ping" {
				pings++
			}
		case <-deadline:
			break collect
		}
	}
	if pings < 10 {
		t.Errorf("%d heartbeats in 700 ms with one every 20 ms, want at least 10", pings)
	}

	s.ask("Toujours là ?", "Oui", "Non")
	if v := st.state(); v != 2 {
		t.Errorf("after the limits passed: version %d, want 2", v)
	}
}

// The concurrency lesson of the project, as a test: a phone that goes away must free the
// goroutine that served it. The hub counts its listeners, so a goroutine that stayed behind
// shows up as a listener that never leaves.
func TestALeavingPhoneFreesItsGoroutine(t *testing.T) {
	s := newService(t)
	room := s.openRoom(10)

	streams := make([]*stream, 5)
	for i := range streams {
		p := s.phone()
		p.join(room)
		streams[i] = p.listen()
		streams[i].state()
	}
	if n := s.hub.Len(); n != 5 {
		t.Fatalf("listeners = %d with five phones connected, want 5", n)
	}

	streams[0].hangUp() // a closed tab, a lost network
	eventually(t, "four listeners left", func() bool { return s.hub.Len() == 4 })

	for _, st := range streams[1:] {
		st.hangUp()
	}
	eventually(t, "no listener left", func() bool { return s.hub.Len() == 0 })
}

func TestStreamEndsWithItsRoom(t *testing.T) {
	s := newService(t)
	room := s.openRoom(10)
	p := s.phone()
	p.join(room)
	st := p.listen()
	st.state()

	if err := s.store.CloseRoom(t.Context(), room.ID); err != nil {
		t.Fatal(err)
	}
	st.state() // the phone is told...
	if !st.ended() {
		t.Error("the stream stayed open after its room closed") // ...then the stream ends
	}
	eventually(t, "no listener left", func() bool { return s.hub.Len() == 0 })
	want(t, "stream after the room closed", p.get("/api/events"), 401, "not_joined")
}

// A full house: 150 phones listening, one push, everybody is told. Run with -race, this is
// also the check that the hub, the handlers and the store agree to be used all at once.
func TestAFullHouseIsTold(t *testing.T) {
	const phones = 150
	s := newService(t)
	room := s.openRoom(phones)

	streams := make([]*stream, phones)
	var wg sync.WaitGroup
	for i := range phones {
		wg.Go(func() {
			p := s.phone()
			p.join(room)
			streams[i] = p.listen()
			streams[i].state()
		})
	}
	wg.Wait()
	if n := s.hub.Len(); n != phones {
		t.Fatalf("listeners = %d, want %d", n, phones)
	}

	start := time.Now()
	s.ask("Tout le monde entend ?", "Oui", "Non")
	for i := range phones {
		wg.Go(func() {
			if v := streams[i].state(); v != 2 {
				t.Errorf("phone %d: version %d, want 2", i, v)
			}
		})
	}
	wg.Wait()
	t.Logf("%d phones told in %v", phones, time.Since(start).Round(time.Millisecond))
}

func TestTheLogSaysWhenAStreamEnds(t *testing.T) {
	s := newService(t)
	room := s.openRoom(10)
	p := s.phone()
	p.join(room)
	st := p.listen()
	st.state()
	st.hangUp()
	eventually(t, "the stream is in the log", func() bool {
		return strings.Contains(s.logs.String(), `"path":"/api/events"`)
	})
}
