package httpapi

import (
	"fmt"
	"net/http"
	"time"
)

// writeWait is how long one write to a stream may take. A phone that accepts nothing for that
// long is gone, whatever its connection claims.
const writeWait = 10 * time.Second

// handleEvents: GET /api/events
//
// An event stream (server-sent events) is an ordinary HTTP response that does not end. The
// server writes a few lines whenever it has something to say, the browser's EventSource reads
// them as they come, and reconnects by itself if the connection drops.
//
// This handler runs once per phone and stays in its loop for as long as the phone listens:
// one goroutine per open stream, parked most of the time. That costs a few kilobytes each,
// which is why 150 of them are nothing for a Go server.
func (s *Server) handleEvents(w http.ResponseWriter, r *http.Request) {
	hash, known := voter(r)
	if !known {
		s.fail(w, r, errNotJoined)
		return
	}

	// Subscribe first, read the state second. In the other order, a change landing between
	// the two would be missed: not yet subscribed when it was published, already read when
	// it was written.
	events, leave := s.hub.Subscribe()
	// Whatever way this function ends (the phone left, a write failed, the room closed),
	// the subscription ends with it. Forgetting this line would leave a dead entry in the
	// hub for every phone that ever connected.
	defer leave()

	st, err := s.store.StateFor(r.Context(), hash)
	if err != nil {
		s.fail(w, r, err) // not in the room: an ordinary refusal, no stream
		return
	}
	room := st.Room.ID

	// The server ends any response that takes more than a few seconds to write, and it is
	// right to. A stream is the exception: through this controller, each write below sets
	// its own limit in place of the server's.
	rc := http.NewResponseController(w)

	h := w.Header()
	// The type is what tells a browser, and the tunnel in front of the service, that this
	// is a stream to pass on line by line and not a response to hold until it is complete.
	h.Set("Content-Type", "text/event-stream")
	h.Set("Cache-Control", "no-store")
	h.Set("X-Accel-Buffering", "no") // the same request, in the dialect of nginx-like proxies

	// send writes one piece of the stream and pushes it out at once. Without Flush the bytes
	// would wait in a buffer for more to come.
	send := func(text string) error {
		if err := rc.SetWriteDeadline(time.Now().Add(writeWait)); err != nil {
			return err
		}
		if _, err := fmt.Fprint(w, text); err != nil {
			return err
		}
		return rc.Flush()
	}
	// An event is a few "name: value" lines closed by an empty line.
	state := func(version int64) string {
		return fmt.Sprintf("event: state\ndata: {\"version\":%d}\n\n", version)
	}

	// "retry" tells the browser how long to wait before reconnecting. Then the present
	// version, so that a phone which reconnects learns at once what it missed.
	if err := send("retry: 2000\n\n" + state(st.Room.Version)); err != nil {
		return
	}
	told := st.Room.Version // the latest version this phone has been told of

	heartbeat := time.NewTicker(s.heartbeat)
	defer heartbeat.Stop()

	for {
		// Parked here, waiting for whichever comes first. No CPU is used while waiting.
		select {
		case <-r.Context().Done():
			// The phone went away: closed tab, lost network, screen locked. The server
			// cancels the request's context, and this goroutine must end.
			return

		case ev := <-events:
			here := ev.Room == room && ev.Open
			if here && ev.Version <= told {
				// Nothing new: the hub is announcing a change that this stream already
				// knew from its own read of the state, a moment before.
				continue
			}
			if err := send(state(ev.Version)); err != nil {
				return
			}
			told = ev.Version
			if !here {
				// The room this stream was opened for is closed, or already replaced
				// by another. The phone has just been told; a stream does not
				// outlive its room.
				return
			}

		case <-heartbeat.C:
			// A line starting with a colon is a comment: browsers ignore it, but it is
			// traffic, and it is how a dead connection is found (the write fails).
			if err := send(": ping\n\n"); err != nil {
				return
			}
		}
	}
}
