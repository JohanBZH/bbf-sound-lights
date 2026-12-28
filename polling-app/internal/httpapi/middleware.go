package httpapi

import (
	"log/slog"
	"net/http"
	"time"
)

// recorder wraps a ResponseWriter to remember the status code that was sent. Embedding the
// interface gives recorder all its methods; only WriteHeader is replaced.
type recorder struct {
	http.ResponseWriter
	status int
}

func (r *recorder) WriteHeader(status int) {
	r.status = status
	r.ResponseWriter.WriteHeader(status)
}

// Unwrap lets http.ResponseController reach the real writer through this wrapper. Without
// it, the event stream could neither flush nor set its own deadlines.
func (r *recorder) Unwrap() http.ResponseWriter {
	return r.ResponseWriter
}

// logged counts every request and writes one log line for it.
//
// What is left out matters as much as what is written. The path is logged without its query,
// because the query of a join link holds the room's code. No address and no cookie are
// logged: nothing in the log can tie a request to a person or a phone.
func (s *Server) logged(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		rec := &recorder{ResponseWriter: w, status: http.StatusOK}

		next.ServeHTTP(rec, r)

		s.metrics.Request(rec.status)

		// A page that polls and 150 phones make a lot of successful reads: those are
		// logged only when asked for. Writes and refusals always are.
		level := slog.LevelInfo
		if r.Method == http.MethodGet && rec.status < 400 {
			level = slog.LevelDebug
		}
		s.log.Log(r.Context(), level, "request",
			"method", r.Method,
			"path", r.URL.Path,
			"status", rec.status,
			"duration_ms", float64(time.Since(start).Microseconds())/1000,
		)
	})
}

// pagePolicy is the content security policy of every response: the list of what a page of
// this site may load and do, which the browser enforces. It starts from "nothing" and allows
// this site's own files, one kind at a time.
//
// Its purpose is to limit the damage of a mistake. Suppose a question's text were one day
// inserted into a page as markup instead of text: a <script> in it would still not run,
// because the policy only runs scripts that come from files of this site, and it could send
// nothing to another site, because connect-src allows this site only.
const pagePolicy = "default-src 'none'; " +
	"script-src 'self'; " +
	"style-src 'self'; " +
	"img-src 'self' data:; " + // data: for the stone texture drawn inside the stylesheet
	"font-src 'self'; " +
	"connect-src 'self'; " +
	"manifest-src 'self'; " +
	"form-action 'self'; " +
	"base-uri 'none'; " +
	"frame-ancestors 'none'" // no other site may show these pages inside a frame

// docsPolicy is the policy of the interface documentation page alone: see handleDocs.
const docsPolicy = "default-src 'none'; " +
	"script-src 'self'; " +
	"style-src 'self' 'unsafe-inline'; " +
	"img-src 'self' data: blob:; " +
	"font-src 'self' data:; " +
	"connect-src 'self'; " +
	"worker-src 'self' blob:; " +
	"form-action 'self'; " +
	"base-uri 'none'; " +
	"frame-ancestors 'none'"

// hardened sets, on every response, the headers that tell the browser to be strict.
func (s *Server) hardened(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Content-Security-Policy", pagePolicy)
		// Believe the Content-Type the service announces; never guess another from the
		// content.
		h.Set("X-Content-Type-Options", "nosniff")
		// The address of a page, which can hold the room's code, is never told to
		// another site that a link leads to.
		h.Set("Referrer-Policy", "same-origin")
		// The older way of saying frame-ancestors 'none', for browsers that predate it.
		h.Set("X-Frame-Options", "DENY")
		// A window opened from another site gets no handle on these pages, and another
		// site cannot embed these files.
		h.Set("Cross-Origin-Opener-Policy", "same-origin")
		h.Set("Cross-Origin-Resource-Policy", "same-origin")
		// The pages use none of this; a script that got in could not either.
		h.Set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()")
		// Search engines have no business here.
		h.Set("X-Robots-Tag", "noindex, nofollow")
		if s.secure {
			// For a year, this browser will not even try plain HTTP for this name.
			h.Set("Strict-Transport-Security", "max-age=31536000")
		}
		next.ServeHTTP(w, r)
	})
}
