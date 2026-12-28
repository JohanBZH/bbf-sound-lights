package httpapi

import (
	"net/http"
	"strconv"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/store"
	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/vote"
)

// mcStateDoc is what the MC's page draws: the counts as they come in, and the outcome in one
// line once the question is closed. No code, no waiting list: the MC reads, the admin runs.
type mcStateDoc struct {
	Version    int64      `json:"version"`
	Room       *mcRoomDoc `json:"room"`
	Question   *liveDoc   `json:"question"`
	LastResult *resultDoc `json:"lastResult"`
}

type mcRoomDoc struct {
	Name         string `json:"name"`
	Limit        int    `json:"limit"`
	Participants int    `json:"participants"`
}

func (s *Server) handleMCState(w http.ResponseWriter, r *http.Request, _ store.Session) {
	version, err := s.store.StaffPulse(r.Context()) // first: see handleAdminState
	if err != nil {
		s.fail(w, r, err)
		return
	}
	doc := mcStateDoc{Version: version}
	room, joined, open, last, err := s.live(r)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if room != nil {
		doc.Room = &mcRoomDoc{Name: room.Name, Limit: room.Limit, Participants: joined}
		doc.Question, doc.LastResult = open, last
	}
	s.writeJSON(w, r, http.StatusOK, doc)
}

// proposalDoc is one proposal as its author sees it.
type proposalDoc struct {
	ID      int64    `json:"id"`
	Text    string   `json:"text"`
	Options []string `json:"options"`
	// Status is pending, accepted or rejected. What happens to an accepted question
	// afterwards (waiting, asked, closed) is the admin's business; for its author it stays
	// "accepted".
	Status string `json:"status"`
}

func newProposalDoc(q store.Question) proposalDoc {
	status := "accepted"
	switch q.Status {
	case vote.Proposed:
		status = "pending"
	case vote.Rejected:
		status = "rejected"
	}
	return proposalDoc{ID: q.ID, Text: q.Text, Options: q.Options, Status: status}
}

func (s *Server) handleMyProposals(w http.ResponseWriter, r *http.Request, who store.Session) {
	mine, err := s.store.ProposalsBy(r.Context(), who.UserID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	docs := []proposalDoc{}
	for _, q := range mine {
		docs = append(docs, newProposalDoc(q))
	}
	s.writeJSON(w, r, http.StatusOK, struct {
		Proposals []proposalDoc `json:"proposals"`
	}{docs})
}

func (s *Server) handlePropose(w http.ResponseWriter, r *http.Request, who store.Session) {
	var in questionIn
	if !s.readJSON(w, r, &in) {
		return
	}
	c, ok := s.content(w, r, in)
	if !ok {
		return
	}
	// Counted per account, after the content is known to be valid: a typo does not use up
	// the allowance.
	if !s.allow(w, r, s.limits.proposal, strconv.FormatInt(who.UserID, 10)) {
		return
	}
	q, err := s.store.Propose(r.Context(), who.UserID, c)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.writeJSON(w, r, http.StatusCreated, newProposalDoc(q))
}
