package hub

import (
	"context"
	"time"
)

// Watch asks read where the show stands, every interval, and publishes the answer. Since
// Publish ignores an event equal to the last one, listeners only hear of real changes.
//
// The state is in the database, and several things write to it: the admin's requests, the
// terminal commands, later a timer that closes a forgotten room. Rather than trust each of
// them to remember to tell the hub, the hub looks at the one place they all write to. A
// change made by any of them, including one nobody has written yet, reaches the phones.
// The price is a delay of up to one interval, and one tiny read per interval.
//
// Watch blocks until ctx is cancelled: run it in its own goroutine. report is called when
// reading starts to fail and when it works again, not at every failed attempt.
func (h *Hub) Watch(ctx context.Context, interval time.Duration,
	read func(context.Context) (Event, error), report func(error)) {

	failing := false
	look := func() {
		ev, err := read(ctx)
		if err != nil {
			// While the program is stopping, a failed read is expected and says nothing.
			if ctx.Err() == nil && !failing {
				failing = true
				report(err)
			}
			return
		}
		if failing {
			failing = false
			report(nil)
		}
		h.Publish(ev)
	}

	look() // once at the start, without waiting for the first tick

	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		// A goroutine that must be able to stop always waits on two things: its work, and
		// the signal to stop. ctx.Done() is a channel that is closed when the context is
		// cancelled, and a receive on a closed channel returns at once.
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			look()
		}
	}
}
