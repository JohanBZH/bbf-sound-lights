// Package metrics counts what the status page shows. Everything lives in memory and starts
// again from zero when the service restarts, which is enough to watch one show.
//
// Two kinds of figures, two tools:
//
//   - a number that only goes up or down (open streams, reconnections) is an atomic integer:
//     one processor instruction, no lock, safe from any goroutine;
//   - a figure "over the last N minutes", or a percentile, needs several values to stay
//     consistent with one another, so those sit behind a mutex.
package metrics

import (
	"slices"
	"sync"
	"sync/atomic"
	"time"
)

// Audience says whose stream is counted.
type Audience int

const (
	Spectators Audience = iota
	MCs
	Admins
	audiences // how many there are; keep last
)

// Set is every counter of the service.
type Set struct {
	// Now is the clock, replaced in tests.
	Now func() time.Time

	started    time.Time
	streams    [audiences]atomic.Int64
	reconnects atomic.Int64

	mu       sync.Mutex
	requests window
	errors   window
	votes    window
	voteTook ring
}

// New returns an empty set whose uptime starts now.
func New() *Set {
	return &Set{
		Now:      time.Now,
		started:  time.Now(),
		requests: newWindow(5*time.Minute, 10*time.Second),
		errors:   newWindow(5*time.Minute, 10*time.Second),
		votes:    newWindow(time.Minute, 2*time.Second),
	}
}

// StreamOpened counts one more open stream and returns the function that counts it out, made
// to be deferred:
//
//	defer m.StreamOpened(metrics.Spectators, again)()
func (m *Set) StreamOpened(who Audience, reconnect bool) (closed func()) {
	m.streams[who].Add(1)
	if reconnect {
		m.reconnects.Add(1)
	}
	return func() { m.streams[who].Add(-1) }
}

// Request counts a finished request. A status of 500 or more is an error of the service; a
// refusal such as 401 or 409 is the service working.
func (m *Set) Request(status int) {
	now := m.Now()
	m.mu.Lock()
	defer m.mu.Unlock()
	m.requests.add(now)
	if status >= 500 {
		m.errors.add(now)
	}
}

// Vote counts a recorded vote and how long recording it took.
func (m *Set) Vote(took time.Duration) {
	now := m.Now()
	m.mu.Lock()
	defer m.mu.Unlock()
	m.votes.add(now)
	m.voteTook.add(took)
}

// Snapshot is the figures at one moment, in the shape the status page receives.
type Snapshot struct {
	UptimeSeconds       int64      `json:"uptimeSeconds"`
	Streams             StreamsDoc `json:"streams"`
	StreamReconnections int64      `json:"streamReconnections"`
	Requests5m          int64      `json:"requests5m"`
	Errors5m            int64      `json:"errors5m"`
	Votes1m             int64      `json:"votes1m"`
	VoteMs              TimingDoc  `json:"voteMs"`
}

type StreamsDoc struct {
	Spectators int64 `json:"spectators"`
	MC         int64 `json:"mc"`
	Admin      int64 `json:"admin"`
}

// TimingDoc summarises the last recorded durations, in milliseconds.
type TimingDoc struct {
	Samples int     `json:"samples"`
	Median  float64 `json:"median"`
	P95     float64 `json:"p95"`
}

// Snapshot reads every figure.
func (m *Set) Snapshot() Snapshot {
	now := m.Now()
	snap := Snapshot{
		UptimeSeconds: int64(now.Sub(m.started).Seconds()),
		Streams: StreamsDoc{
			Spectators: m.streams[Spectators].Load(),
			MC:         m.streams[MCs].Load(),
			Admin:      m.streams[Admins].Load(),
		},
		StreamReconnections: m.reconnects.Load(),
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	snap.Requests5m = m.requests.sum(now)
	snap.Errors5m = m.errors.sum(now)
	snap.Votes1m = m.votes.sum(now)
	snap.VoteMs = m.voteTook.timing()
	return snap
}

// ---------- "over the last N minutes" ----------

// window counts events over a sliding span of time without remembering each event. The span is
// cut into slots; an event adds one to the slot of its moment; the total is the sum of the
// slots still inside the span. The answer is exact to one slot, which is plenty for a
// dashboard, and the memory used never grows.
type window struct {
	slot   time.Duration
	counts []int64
	// stamps[i] says which slot of time counts[i] belongs to. A slot is reused when time
	// comes round to it again; the stamp is how an old count is told from a current one.
	stamps []int64
}

func newWindow(span, slot time.Duration) window {
	n := int(span / slot)
	return window{slot: slot, counts: make([]int64, n), stamps: make([]int64, n)}
}

func (w *window) add(now time.Time) {
	stamp := now.UnixNano() / int64(w.slot)
	i := int(stamp % int64(len(w.counts)))
	if w.stamps[i] != stamp {
		w.stamps[i], w.counts[i] = stamp, 0
	}
	w.counts[i]++
}

func (w *window) sum(now time.Time) int64 {
	current := now.UnixNano() / int64(w.slot)
	oldest := current - int64(len(w.counts)) + 1
	var total int64
	for i, stamp := range w.stamps {
		if stamp >= oldest && stamp <= current {
			total += w.counts[i]
		}
	}
	return total
}

// ---------- the last durations ----------

// ring keeps the last ringSize durations: a fixed array written in a circle, the newest value
// replacing the oldest.
const ringSize = 256

type ring struct {
	values [ringSize]time.Duration
	next   int // where the next value goes
	filled int // how many values are valid, up to ringSize
}

func (r *ring) add(d time.Duration) {
	r.values[r.next] = d
	r.next = (r.next + 1) % ringSize
	r.filled = min(r.filled+1, ringSize)
}

// timing sorts a copy of the values and reads two of them. The median is the value half of the
// requests were faster than; the 95th percentile is the one 95 % were faster than, and says
// what the slow requests look like, which an average hides.
func (r *ring) timing() TimingDoc {
	if r.filled == 0 {
		return TimingDoc{}
	}
	sorted := slices.Clone(r.values[:r.filled])
	slices.Sort(sorted)
	at := func(fraction float64) float64 {
		i := min(int(fraction*float64(len(sorted))), len(sorted)-1)
		return float64(sorted[i].Microseconds()) / 1000
	}
	return TimingDoc{Samples: r.filled, Median: at(0.5), P95: at(0.95)}
}
