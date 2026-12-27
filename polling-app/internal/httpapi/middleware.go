package httpapi

import (
	"log/slog"
	"net/http"
	"time"
)

// recorder wraps the ResponseWriter of a request to remember the status code that the handler
// sends. http.ResponseWriter is an interface; embedding it gives recorder all its methods, and
// declaring WriteHeader again replaces just that one.
type recorder struct {
	http.ResponseWriter
	status int
}

func (r *recorder) WriteHeader(status int) {
	r.status = status
	r.ResponseWriter.WriteHeader(status)
}

// Unwrap lets the standard library reach the real writer behind this one. The event stream of
// the next step needs it to push each event out without waiting.
func (r *recorder) Unwrap() http.ResponseWriter {
	return r.ResponseWriter
}

// logged writes one line per request, once it is answered.
//
// The line has the path but not the query, which may carry a room code, and no address: the
// less the log knows about a spectator, the less there is to protect. A read that succeeded is
// logged at debug level, since 150 phones asking for the state every few seconds would bury
// everything else; writes and refusals are always logged.
func (s *Server) logged(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		rec := &recorder{ResponseWriter: w, status: http.StatusOK}

		next.ServeHTTP(rec, r)

		level := slog.LevelInfo
		if r.Method == http.MethodGet && rec.status < 400 {
			level = slog.LevelDebug
		}
		s.log.Log(r.Context(), level, "request",
			"method", r.Method,
			"path", r.URL.Path,
			"status", rec.status,
			// As a plain number of milliseconds: a duration written as text ("1.2ms",
			// "350µs") cannot be sorted or averaged by a log tool.
			"duration_ms", float64(time.Since(start).Microseconds())/1000,
		)
	})
}
