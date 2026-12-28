package httpapi_test

import (
	"strings"
	"testing"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/httpapi"
)

// The staff streams fire on what the public's does not: a vote, a phone joining, a proposal.
func TestStaffStreams(t *testing.T) {
	s := newService(t)
	admin, mc := s.admin(), s.mc()

	adminStream := admin.listenTo("/api/admin/events")
	mcStream := mc.listenTo("/api/mc/events")
	// The admin may also listen where the MC does, as for every MC route.
	admin.listenTo("/api/mc/events").state()
	if ct := adminStream.header.Get("Content-Type"); ct != "text/event-stream" {
		t.Errorf("Content-Type = %q", ct)
	}

	// The first event carries the version the state has right now.
	first := adminStream.state()
	if v := int64(num(admin.get("/api/admin/state"), "version")); v != first {
		t.Errorf("first event says version %d, the state says %d", first, v)
	}
	last := mcStream.state()
	if last != first {
		t.Errorf("the two streams start at versions %d and %d", first, last)
	}

	// next waits for the next event on both streams and checks that the version went up.
	next := func(after string) {
		t.Helper()
		a, m := adminStream.state(), mcStream.state()
		if a <= last || m <= last {
			t.Errorf("after %s: versions %d (admin) and %d (MC), want more than %d", after, a, m, last)
		}
		last = max(a, m)
		// Several changes in a row may be announced as one or as several events; wait for
		// both streams to go quiet before the next step.
		for !adminStream.quiet() || !mcStream.quiet() {
		}
		last = int64(num(admin.get("/api/admin/state"), "version"))
	}

	room := s.openRoom(10)
	next("opening the room")
	p := s.phone()
	p.join(room)
	next("a phone joining")
	asked := s.ask("Qui ?", "A", "B")
	next("a push")
	p.vote(asked, 0)
	next("a vote")
	mc.post("/api/mc/proposals", q("Le roi ?", "Oui", "Non"))
	next("a proposal")

	// A stream cannot be opened with the wrong role, or with none.
	want(t, "admin stream as MC", mc.get("/api/admin/events"), 403, "forbidden")
	want(t, "admin stream as nobody", s.phone().get("/api/admin/events"), 401, "not_signed_in")

	// Signing out ends the stream of that session, and only that one.
	mc.del("/api/session")
	if !mcStream.ended() {
		t.Error("the stream stayed open after its session signed out")
	}
	// The sign-out is itself a change the admin's page shows (the list of devices), and the
	// admin's stream is still there to say so.
	if v := adminStream.state(); v <= last {
		t.Errorf("after the MC signed out the admin was told version %d, want more than %d", v, last)
	}
}

// Stopping the service ends every stream, of phones and of staff, so that the requests in
// progress can all finish.
func TestStoppingEndsTheStreams(t *testing.T) {
	s := newService(t)
	admin := s.admin()
	room := s.openRoom(10)
	p := s.phone()
	p.join(room)

	phones := []*stream{p.listen(), admin.listenTo("/api/admin/events")}
	for _, st := range phones {
		st.state()
	}
	s.api.EndStreams()
	s.api.EndStreams() // twice is harmless
	for i, st := range phones {
		if !st.ended() {
			t.Errorf("stream %d stayed open after EndStreams", i)
		}
	}
	eventually(t, "the hubs are empty", func() bool { return s.hub.Len() == 0 && s.staff.Len() == 0 })

	// Ordinary requests still work: the service is finishing, not dead.
	if a := p.get("/api/state"); a.status != 200 {
		t.Errorf("state while stopping: %d", a.status)
	}
}

func TestMetrics(t *testing.T) {
	s := newService(t, func(cfg *httpapi.Config) { cfg.Version = "abc1234" })
	admin, mc := s.admin(), s.mc()

	m := admin.get("/api/admin/metrics")
	if m.status != 200 || field(m, "room") != nil || field(m, "version") != "abc1234" ||
		!strings.HasPrefix(field(m, "goVersion").(string), "go") {
		t.Fatalf("metrics before the show: %d %s", m.status, m.body)
	}
	if num(m, "goroutines") < 3 || num(m, "memoryBytes") < 1e6 || num(m, "votes1m") != 0 || num(m, "voteMs", "samples") != 0 {
		t.Errorf("figures before the show: %s", m.body)
	}

	room := s.openRoom(20)
	asked := s.ask("Qui ?", "A", "B")
	var streams []*stream
	for range 3 {
		p := s.phone()
		p.join(room)
		p.vote(asked, 0)
		st := p.listen()
		st.state()
		streams = append(streams, st)
	}
	mcStream := mc.listenTo("/api/mc/events")
	mcStream.state()
	adminStream := admin.listenTo("/api/admin/events", "Last-Event-ID", "12") // a browser reconnecting by itself
	adminStream.state()
	again := admin.listenTo("/api/admin/events?again") // the page reopening a stream it dropped
	again.state()
	s.phone().get("/api/admin/state") // a refusal: counted as a request, not as an error

	m = admin.get("/api/admin/metrics")
	if num(m, "streams", "spectators") != 3 || num(m, "streams", "mc") != 1 || num(m, "streams", "admin") != 2 {
		t.Errorf("open streams: %s", m.body)
	}
	if num(m, "streamReconnections") != 2 {
		t.Errorf("reconnections = %v, want 2", field(m, "streamReconnections"))
	}
	if num(m, "votes1m") != 3 || num(m, "voteMs", "samples") != 3 || num(m, "voteMs", "p95") <= 0 {
		t.Errorf("votes: %s", m.body)
	}
	if num(m, "room", "participants") != 3 || num(m, "room", "limit") != 20 {
		t.Errorf("room: %s", m.body)
	}
	// Finished requests so far: 2 sign-ins, the first metrics, 3 joins, 3 votes and the
	// refusal. The six streams are still open and are counted when they end.
	if num(m, "requests5m") != 10 || num(m, "errors5m") != 0 {
		t.Errorf("requests = %v, errors = %v, want 10 and 0", field(m, "requests5m"), field(m, "errors5m"))
	}
	if num(m, "databaseBytes") < 4096 {
		t.Errorf("database size = %v bytes", field(m, "databaseBytes"))
	}

	// A stream that closes is counted out.
	streams[0].hangUp()
	mcStream.hangUp()
	eventually(t, "the closed streams are counted out", func() bool {
		m := admin.get("/api/admin/metrics")
		return num(m, "streams", "spectators") == 2 && num(m, "streams", "mc") == 0
	})
}
