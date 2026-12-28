// Package hub tells every open event stream that the state of the show changed.
//
// It is the one place of the service where goroutines talk to each other. Each phone with an
// open stream is a goroutine parked on a channel; a change is a value sent on all those
// channels. The package knows nothing of HTTP or of the database: it moves small values
// between goroutines, and that is all.
package hub

import "sync"

// Event says where the show stands. It carries no content: a phone that receives one asks for
// the state, as it would after waking up. Losing an event is therefore harmless as long as the
// latest one arrives.
//
// Two events are equal only if the show did not move between them: a new room has a higher
// number, and any public change raises the version (see store.Pulse).
type Event struct {
	Room    int64 // the latest room, open or closed; 0 before the first one
	Version int64 // the version of its public state
	Open    bool  // whether that room is open
}

// Hub is the list of listeners. The zero value is not usable; call New.
type Hub struct {
	// mu guards the two fields below. Several goroutines call Subscribe, leave and Publish
	// at the same time, and a map must never be read and written at once: the mutex lets
	// one of them in at a time. The race detector (go test -race) finds any access that
	// forgot it.
	mu   sync.Mutex
	last Event
	subs map[chan Event]struct{}
}

func New() *Hub {
	return &Hub{subs: make(map[chan Event]struct{})}
}

// Subscribe registers a listener. It returns the channel on which events will arrive and a
// function that ends the subscription; calling it more than once is harmless.
//
// The channel is "receive only" for the caller (the arrow in <-chan): the compiler refuses a
// send on it, so only the hub can write.
func (h *Hub) Subscribe() (events <-chan Event, leave func()) {
	// A buffer of one: the channel can hold a single event while its listener is busy.
	ch := make(chan Event, 1)

	h.mu.Lock()
	h.subs[ch] = struct{}{}
	h.mu.Unlock()

	return ch, func() {
		h.mu.Lock()
		delete(h.subs, ch)
		h.mu.Unlock()
		// The channel is not closed. Closing tells receivers "nothing more will come",
		// and here the only receiver is the one leaving. Once nothing refers to the
		// channel any more, the garbage collector takes it.
	}
}

// Publish tells every listener that the show is now at ev. Publishing the same event twice in
// a row does nothing, so callers do not have to remember what they last said.
//
// It never waits for a listener. That is the property everything rests on: one phone on a bad
// connection must not be able to delay the 149 others, or the admin's "push".
func (h *Hub) Publish(ev Event) {
	h.mu.Lock()
	defer h.mu.Unlock()

	if ev == h.last {
		return
	}
	h.last = ev

	for ch := range h.subs {
		// The listener may not have read the previous event yet. Take it back: it is
		// out of date, and only the latest matters. The select with a default case is how
		// Go says "do this if it can be done right now, otherwise move on".
		select {
		case <-ch:
		default:
		}
		// The buffer is now empty, and it stays empty until this line: sends only happen
		// here, under the lock. So this send cannot block.
		ch <- ev
	}
}

// Len returns how many listeners are subscribed.
func (h *Hub) Len() int {
	h.mu.Lock()
	defer h.mu.Unlock()
	return len(h.subs)
}
