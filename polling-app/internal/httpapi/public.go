package httpapi

import (
	"errors"
	"net/http"
	"strings"
	"time"
	"unicode"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/store"
)

// stateDoc is the public state of a room as one browser sees it (schema State).
//
// It is a type of its own, not store.State with tags added, on purpose: store.Question also
// carries counts and an outcome, which spectators must never see. A field that does not exist
// here cannot leak, whatever a later change does to the store.
type stateDoc struct {
	Version  int64        `json:"version"`
	Phase    string       `json:"phase"`
	Question *questionDoc `json:"question"` // null while waiting
	Choice   *int         `json:"choice"`   // null when this browser has not voted
}

type questionDoc struct {
	ID      int64    `json:"id"`
	Text    string   `json:"text"`
	Options []string `json:"options"`
}

func newStateDoc(st store.State) stateDoc {
	doc := stateDoc{Version: st.Room.Version, Phase: "waiting"}
	if st.Question != nil {
		doc.Phase = "question"
		doc.Question = &questionDoc{
			ID:      st.Question.ID,
			Text:    st.Question.Text,
			Options: st.Question.Options,
		}
		doc.Choice = st.Choice
	}
	return doc
}

// handleJoin: POST /api/join
func (s *Server) handleJoin(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Code string `json:"code"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}
	// People type "482 913" as it is displayed. Keep the digits, drop the rest.
	code := strings.Map(func(c rune) rune {
		if unicode.IsDigit(c) {
			return c
		}
		return -1
	}, in.Code)

	// A browser that comes back keeps its token, and so its place in the room and its vote.
	token := ""
	hash, known := voter(r)
	if !known {
		token = newVoter()
		hash = store.HashToken(token)
	}

	// Only wrong codes are counted against an address: see limit.Limiter.Charge for why
	// the count is taken after the fact.
	from := s.address(r)
	if blocked, wait := s.limits.wrongCode.Blocked(from); blocked {
		s.tooMany(w, r, wait)
		return
	}
	if _, err := s.store.Join(r.Context(), code, hash); err != nil {
		if errors.Is(err, store.ErrWrongCode) {
			s.limits.wrongCode.Charge(from)
		}
		s.fail(w, r, err)
		return
	}
	st, err := s.store.StateFor(r.Context(), hash)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	// The cookie is only given once the browser is really in: a wrong code leaves no trace
	// in the browser.
	if !known {
		s.setVoter(w, token)
	}
	s.writeJSON(w, r, http.StatusOK, newStateDoc(st))
}

// handleState: GET /api/state
func (s *Server) handleState(w http.ResponseWriter, r *http.Request) {
	hash, known := voter(r)
	if !known {
		s.fail(w, r, errNotJoined)
		return
	}
	st, err := s.store.StateFor(r.Context(), hash)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.writeJSON(w, r, http.StatusOK, newStateDoc(st))
}

// ballotDoc is a vote, as sent and as acknowledged (schema Ballot).
//
// The fields are pointers so that "absent" and "0" can be told apart: 0 is a valid choice,
// and a body without the field must not be read as a vote for the first option.
type ballotDoc struct {
	QuestionID *int64 `json:"questionId"`
	Choice     *int   `json:"choice"`
}

// handleVote: POST /api/vote
func (s *Server) handleVote(w http.ResponseWriter, r *http.Request) {
	var in ballotDoc
	if !s.readJSON(w, r, &in) {
		return
	}
	if in.QuestionID == nil || in.Choice == nil {
		s.refuse(w, r, http.StatusBadRequest, "bad_request", "questionId and choice are required")
		return
	}
	hash, known := voter(r)
	if !known {
		s.fail(w, r, errNotJoined)
		return
	}

	// When Vote returns nil the vote is on disk. Only then is the phone told "recorded".
	if !s.allow(w, r, s.limits.vote, string(hash)) {
		return
	}

	start := time.Now()
	if err := s.store.Vote(r.Context(), hash, *in.QuestionID, *in.Choice); err != nil {
		s.fail(w, r, err)
		return
	}
	s.metrics.Vote(time.Since(start))
	s.writeJSON(w, r, http.StatusOK, in)
}

// handleHealth: GET /healthz
func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	type health struct {
		Status string `json:"status"`
	}
	if err := s.store.Ping(r.Context()); err != nil {
		s.log.ErrorContext(r.Context(), "health check", "error", err)
		s.writeJSON(w, r, http.StatusServiceUnavailable, health{Status: "unavailable"})
		return
	}
	s.writeJSON(w, r, http.StatusOK, health{Status: "ok"})
}
