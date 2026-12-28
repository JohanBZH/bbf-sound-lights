package metrics_test

import (
	"sync"
	"testing"
	"time"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/metrics"
)

func newSet() (*metrics.Set, *time.Time) {
	m := metrics.New()
	now := time.Date(2027, 1, 15, 20, 30, 0, 0, time.UTC)
	m.Now = func() time.Time { return now }
	return m, &now
}

func TestStreams(t *testing.T) {
	m, _ := newSet()
	closeA := m.StreamOpened(metrics.Spectators, false)
	closeB := m.StreamOpened(metrics.Spectators, true)
	closeC := m.StreamOpened(metrics.MCs, true)
	m.StreamOpened(metrics.Admins, false)

	s := m.Snapshot()
	if s.Streams.Spectators != 2 || s.Streams.MC != 1 || s.Streams.Admin != 1 {
		t.Errorf("open streams = %+v", s.Streams)
	}
	if s.StreamReconnections != 2 {
		t.Errorf("reconnections = %d, want 2", s.StreamReconnections)
	}

	closeA()
	closeB()
	closeC()
	s = m.Snapshot()
	if s.Streams.Spectators != 0 || s.Streams.MC != 0 || s.Streams.Admin != 1 {
		t.Errorf("after closing three = %+v", s.Streams)
	}
	// Reconnections are a total; closing does not take them back.
	if s.StreamReconnections != 2 {
		t.Errorf("reconnections after closing = %d, want 2", s.StreamReconnections)
	}
}

func TestRequestsOverFiveMinutes(t *testing.T) {
	m, now := newSet()
	for range 7 {
		m.Request(200)
	}
	m.Request(409) // a refusal is not an error of the service
	m.Request(500)
	m.Request(503)

	s := m.Snapshot()
	if s.Requests5m != 10 || s.Errors5m != 2 {
		t.Errorf("requests = %d, errors = %d, want 10 and 2", s.Requests5m, s.Errors5m)
	}

	// Four minutes later they still count; new ones add up.
	*now = now.Add(4 * time.Minute)
	m.Request(200)
	if s := m.Snapshot(); s.Requests5m != 11 || s.Errors5m != 2 {
		t.Errorf("after 4 minutes: requests = %d, errors = %d, want 11 and 2", s.Requests5m, s.Errors5m)
	}

	// Two more minutes: the first ten are older than five minutes.
	*now = now.Add(2 * time.Minute)
	if s := m.Snapshot(); s.Requests5m != 1 || s.Errors5m != 0 {
		t.Errorf("after 6 minutes: requests = %d, errors = %d, want 1 and 0", s.Requests5m, s.Errors5m)
	}

	// Ten minutes after the start, time has come round to the very slot that counted the
	// first ten requests. Its old count must not come back with the new one.
	*now = now.Add(4 * time.Minute)
	m.Request(500)
	if s := m.Snapshot(); s.Requests5m != 1 || s.Errors5m != 1 {
		t.Errorf("when a slot is reused: requests = %d, errors = %d, want 1 and 1", s.Requests5m, s.Errors5m)
	}
}

func TestVotes(t *testing.T) {
	m, now := newSet()
	if s := m.Snapshot(); s.VoteMs != (metrics.TimingDoc{}) {
		t.Errorf("with no vote: %+v, want zeros", s.VoteMs)
	}

	// 100 votes taking 1, 2, ... 100 ms.
	for i := 1; i <= 100; i++ {
		m.Vote(time.Duration(i) * time.Millisecond)
	}
	s := m.Snapshot()
	if s.Votes1m != 100 {
		t.Errorf("votes in the last minute = %d, want 100", s.Votes1m)
	}
	if s.VoteMs.Samples != 100 || s.VoteMs.Median != 51 || s.VoteMs.P95 != 96 {
		t.Errorf("timing = %+v, want 100 samples, median 51, p95 96", s.VoteMs)
	}

	// A minute and a bit later the rate is back to zero; the timings of the last votes stay,
	// since they describe the votes, not the minute.
	*now = now.Add(62 * time.Second)
	s = m.Snapshot()
	if s.Votes1m != 0 || s.VoteMs.Samples != 100 {
		t.Errorf("a minute later: votes = %d, samples = %d", s.Votes1m, s.VoteMs.Samples)
	}

	// Only the last 256 durations are kept: after 300 fast votes the slow ones are gone.
	for range 300 {
		m.Vote(time.Millisecond)
	}
	if s := m.Snapshot(); s.VoteMs.Samples != 256 || s.VoteMs.P95 != 1 {
		t.Errorf("after 300 more: %+v, want 256 samples all at 1 ms", s.VoteMs)
	}
}

func TestUptime(t *testing.T) {
	m := metrics.New()
	start := time.Now()
	m.Now = func() time.Time { return start.Add(90 * time.Second) }
	if got := m.Snapshot().UptimeSeconds; got < 89 || got > 91 {
		t.Errorf("uptime = %d s, want about 90", got)
	}
}

// Everything at once, for the race detector.
func TestEverythingAtOnce(t *testing.T) {
	m := metrics.New()
	var wg sync.WaitGroup
	for range 50 {
		wg.Go(func() {
			done := m.StreamOpened(metrics.Spectators, true)
			m.Request(200)
			m.Vote(time.Millisecond)
			m.Snapshot()
			done()
		})
	}
	wg.Wait()
	s := m.Snapshot()
	if s.Streams.Spectators != 0 || s.StreamReconnections != 50 || s.Requests5m != 50 || s.Votes1m != 50 {
		t.Errorf("after 50 goroutines: %+v", s)
	}
}
