package httpapi

import (
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/auth"
	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/metrics"
	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/store"
)

// writeWait is how long one write to a stream may take. A phone that has not taken a few
// dozen bytes in that time is gone, whatever its connection still claims.
const writeWait = 10 * time.Second

// stream is a response used as a server-sent event stream: a response that is never finished,
// to which lines are added as things happen. The format is text. Each event is a few
// "field: value" lines followed by an empty line.
type stream struct {
	w  http.ResponseWriter
	rc *http.ResponseController
}

func openStream(w http.ResponseWriter) *stream {
	h := w.Header()
	h.Set("Content-Type", "text/event-stream")
	h.Set("Cache-Control", "no-store")
	// Asks the proxies that understand it not to hold the lines back until they have a
	// full buffer.
	h.Set("X-Accel-Buffering", "no")
	// The server ends any response that takes more than a few seconds to write, and it is
	// right to. A stream is the exception: through this controller, each write sets its
	// own limit in place of the server's.
	return &stream{w: w, rc: http.NewResponseController(w)}
}

// send writes text and pushes it out now. Without Flush the bytes would wait in a buffer for
// more to come, and an event stream is made of small writes far apart.
func (st *stream) send(text string) error {
	if err := st.rc.SetWriteDeadline(time.Now().Add(writeWait)); err != nil {
		return err
	}
	if _, err := fmt.Fprint(st.w, text); err != nil {
		return err
	}
	return st.rc.Flush()
}

// state is the one kind of event there is: "the state has this version now, ask for it". The
// id line makes a browser that reconnects by itself say which event it saw last, in the
// Last-Event-ID header; the service only uses that to count reconnections.
func state(version int64) string {
	return fmt.Sprintf("id: %d\nevent: state\ndata: {\"version\":%d}\n\n", version, version)
}

// hello opens every stream: how long a browser waits before reconnecting after a cut, then
// the present version, so that a browser that reconnects learns at once whether it missed
// something.
func hello(version int64) string {
	return "retry: 2000\n\n" + state(version)
}

// again says whether a request for a stream is a reconnection.
func again(r *http.Request) bool {
	return r.Header.Get("Last-Event-ID") != "" || r.URL.Query().Has("again")
}

// handleEvents is the stream of the phones.
func (s *Server) handleEvents(w http.ResponseWriter, r *http.Request) {
	hash, known := voter(r)
	if !known {
		s.fail(w, r, errNotJoined)
		return
	}

	// Subscribe before reading the state. In the other order, a change that falls between
	// the read and the subscription would be announced to nobody on this stream.
	events, leave := s.hub.Subscribe()
	defer leave()

	st, err := s.store.StateFor(r.Context(), hash)
	if err != nil {
		s.fail(w, r, err) // not in the room: an ordinary refusal, no stream
		return
	}
	room := st.Room.ID

	defer s.metrics.StreamOpened(metrics.Spectators, again(r))()
	out := openStream(w)
	if err := out.send(hello(st.Room.Version)); err != nil {
		return
	}
	told := st.Room.Version // the latest version this phone has been told of

	heartbeat := time.NewTicker(s.heartbeat)
	defer heartbeat.Stop()

	// The goroutine of this request now sleeps here until one of four things happens.
	// select waits on several channels at once and runs the case of the first that is
	// ready.
	for {
		select {
		case <-r.Context().Done():
			// The phone went away. Returning is what frees the goroutine; the deferred
			// calls above take the stream out of the hub and out of the count.
			return

		case <-s.ending:
			// The service is stopping. Ending the response lets the phone reconnect to
			// the next version by itself.
			return

		case ev := <-events:
			here := ev.Room == room && ev.Open
			if here && ev.Version <= told {
				// Nothing new: the hub is announcing a change that this stream already
				// knew from its own read of the state, a moment before.
				continue
			}
			if err := out.send(state(ev.Version)); err != nil {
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
			// A line that starts with a colon is a comment: the browser ignores it,
			// and everything on the way sees a connection that is alive.
			if err := out.send(": ping\n\n"); err != nil {
				return
			}
		}
	}
}

// handleStaffEvents is the stream of the admin's and the MC's pages. It follows the staff
// counter instead of a room's version, and has no room to end with.
func (s *Server) handleStaffEvents(w http.ResponseWriter, r *http.Request, who store.Session) {
	events, leave := s.staff.Subscribe()
	defer leave()

	version, err := s.store.StaffPulse(r.Context())
	if err != nil {
		s.fail(w, r, err)
		return
	}

	audience := metrics.MCs
	if who.Role == auth.Admin {
		audience = metrics.Admins
	}
	defer s.metrics.StreamOpened(audience, again(r))()
	out := openStream(w)
	if err := out.send(hello(version)); err != nil {
		return
	}
	told := version

	heartbeat := time.NewTicker(s.heartbeat)
	defer heartbeat.Stop()
	token, _ := s.sessionToken(r)

	for {
		select {
		case <-r.Context().Done():
			return
		case <-s.ending:
			return

		case ev := <-events:
			if ev.Version <= told {
				continue
			}
			// A stream lives for hours; the right to listen was checked once, when it
			// opened. Check it again at each event: signing out, forgetting a device
			// and changing a password all move the counter, so a session that has just
			// ended is noticed here at once and its stream closed.
			if _, err := s.store.SessionByToken(r.Context(), store.HashToken(token)); err != nil {
				if !errors.Is(err, store.ErrNoSession) {
					s.log.WarnContext(r.Context(), "stream: check session", "error", err)
				}
				return
			}
			if err := out.send(state(ev.Version)); err != nil {
				return
			}
			told = ev.Version

		case <-heartbeat.C:
			if err := out.send(": ping\n\n"); err != nil {
				return
			}
		}
	}
}
