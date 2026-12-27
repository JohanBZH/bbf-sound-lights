package httpapi

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/store"
	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/vote"
)

// maxBody is the largest request body the interface reads. The biggest legitimate one so far
// is a few dozen bytes.
const maxBody = 4 << 10 // 4 KiB

// errorDoc is the body of every refusal (schema Error in api/openapi.yaml).
type errorDoc struct {
	Error   string `json:"error"`
	Message string `json:"message"`
}

// writeJSON sends v as the JSON body of a response.
func (s *Server) writeJSON(w http.ResponseWriter, r *http.Request, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	// What a phone is told now is stale a second later: nothing between the service and the
	// phone may keep a copy.
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(v); err != nil {
		// The headers are gone already; all that is left is to note it. The usual cause
		// is a phone that went away mid-answer.
		s.log.DebugContext(r.Context(), "write response", "error", err)
	}
}

func (s *Server) refuse(w http.ResponseWriter, r *http.Request, status int, code, message string) {
	s.writeJSON(w, r, status, errorDoc{Error: code, Message: message})
}

// readJSON reads the body of a request into v, which must be a pointer to a struct. On
// failure it answers 400 itself and returns false, so a handler only writes:
//
//	if !s.readJSON(w, r, &in) { return }
func (s *Server) readJSON(w http.ResponseWriter, r *http.Request, v any) bool {
	// Stops reading, and fails, past maxBody: nobody can make the service hold a huge body
	// in memory.
	body := http.MaxBytesReader(w, r.Body, maxBody)
	dec := json.NewDecoder(body)
	// A field the route does not know is more likely a mistake in the page than something
	// to ignore quietly.
	dec.DisallowUnknownFields()

	if err := dec.Decode(v); err != nil {
		s.refuse(w, r, http.StatusBadRequest, "bad_request", "the body must be a JSON object: "+err.Error())
		return false
	}
	// One object and nothing after it.
	if _, err := dec.Token(); !errors.Is(err, io.EOF) {
		s.refuse(w, r, http.StatusBadRequest, "bad_request", "the body must hold a single JSON object")
		return false
	}
	return true
}

// refusals maps the errors of the lower packages to what a client is told. The rules and the
// store know nothing about HTTP; this table is the only place where "the room is full"
// becomes "409".
//
// 409 is used whenever the request itself is fine and the state of the show refuses it.
var refusals = []struct {
	err    error
	status int
	code   string
}{
	{store.ErrWrongCode, http.StatusNotFound, "wrong_code"},
	{vote.ErrRoomFull, http.StatusConflict, "room_full"},
	// "No room is open" and "you are not in it" look the same from a phone: either way it
	// must go back to the join screen.
	{store.ErrNotParticipant, http.StatusUnauthorized, "not_joined"},
	{store.ErrNoRoom, http.StatusUnauthorized, "not_joined"},
	{vote.ErrNotOpen, http.StatusConflict, "not_open"},
	{vote.ErrNoOption, http.StatusBadRequest, "no_option"},
	{store.ErrNotFound, http.StatusNotFound, "not_found"},
}

// fail answers a request that the store refused or could not serve.
func (s *Server) fail(w http.ResponseWriter, r *http.Request, err error) {
	for _, known := range refusals {
		// errors.Is also finds the error when a lower layer wrapped it with more detail.
		if errors.Is(err, known.err) {
			s.refuse(w, r, known.status, known.code, known.err.Error())
			return
		}
	}
	// Anything else is a fault of the service. The detail goes to the log, never to the
	// client: an error text can reveal a file path or a piece of SQL.
	s.log.ErrorContext(r.Context(), "request failed", "path", r.URL.Path, "error", err)
	s.refuse(w, r, http.StatusInternalServerError, "internal", "the service could not answer")
}
