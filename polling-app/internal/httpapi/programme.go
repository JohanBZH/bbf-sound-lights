package httpapi

import (
	"fmt"
	"net/http"
	"time"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/store"
	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/vote"
)

// maxProgrammeBody is the largest programme the interface reads: 30 questions of 200
// characters with 6 options of 60, in a script that takes several bytes a character, with
// room to spare. Every other route keeps the 4 KiB of maxBody; these are admin-only.
const maxProgrammeBody = 64 << 10

// programmeIn is the body of the two routes that write a programme: the whole of it, every
// time. A programme is small and edited by one person, so "send it all again" is simpler and
// safer than a route per question and an order to keep in step.
type programmeIn struct {
	Name      string       `json:"name"`
	Limit     *int         `json:"limit"`
	Questions []questionIn `json:"questions"`
}

// programmeDoc is one programme, whole (schema Programme in api/openapi.yaml).
type programmeDoc struct {
	ID        int64        `json:"id"`
	Name      string       `json:"name"`
	Limit     int          `json:"limit"`
	Questions []questionIn `json:"questions"`
	UpdatedAt time.Time    `json:"updatedAt"`
}

// programmeLineDoc is one line of the list: enough to choose, without the questions.
type programmeLineDoc struct {
	ID        int64     `json:"id"`
	Name      string    `json:"name"`
	Limit     int       `json:"limit"`
	Questions int       `json:"questions"`
	UpdatedAt time.Time `json:"updatedAt"`
}

func newProgrammeDoc(p store.Programme) programmeDoc {
	doc := programmeDoc{ID: p.ID, Name: p.Name, Limit: p.Limit, Questions: []questionIn{}, UpdatedAt: p.UpdatedAt}
	for _, q := range p.Questions {
		doc.Questions = append(doc.Questions, questionIn{Text: q.Text, Options: q.Options})
	}
	return doc
}

// programme reads and checks the body of a writing route. On failure it answers 400 with the
// rule that was broken, naming the question when it is one of them, and returns false.
func (s *Server) programme(w http.ResponseWriter, r *http.Request) (vote.Programme, bool) {
	var in programmeIn
	if !s.readJSONUpTo(w, r, &in, maxProgrammeBody) {
		return vote.Programme{}, false
	}
	// Checked before the questions, so that a list of ten thousand is refused without
	// being walked.
	if len(in.Questions) > vote.MaxProgrammeQuestions {
		s.refuse(w, r, http.StatusBadRequest, "bad_programme", vote.ErrTooManyQuestions.Error())
		return vote.Programme{}, false
	}
	questions := make([]vote.Question, 0, len(in.Questions))
	for i, q := range in.Questions {
		checked, err := vote.NewQuestion(q.Text, q.Options)
		if err != nil {
			s.refuse(w, r, http.StatusBadRequest, "bad_programme", fmt.Sprintf("question %d: %s", i+1, err))
			return vote.Programme{}, false
		}
		questions = append(questions, checked)
	}
	limit := vote.DefaultLimit
	if in.Limit != nil {
		limit = *in.Limit
	}
	p, err := vote.NewProgramme(in.Name, limit, questions)
	if err != nil {
		s.refuse(w, r, http.StatusBadRequest, "bad_programme", err.Error())
		return vote.Programme{}, false
	}
	return p, true
}

func (s *Server) handleProgrammes(w http.ResponseWriter, r *http.Request, _ store.Session) {
	list, err := s.store.Programmes(r.Context())
	if err != nil {
		s.fail(w, r, err)
		return
	}
	lines := make([]programmeLineDoc, 0, len(list))
	for _, p := range list {
		lines = append(lines, programmeLineDoc{
			ID: p.ID, Name: p.Name, Limit: p.Limit, Questions: len(p.Questions), UpdatedAt: p.UpdatedAt,
		})
	}
	s.writeJSON(w, r, http.StatusOK, map[string]any{"programmes": lines})
}

func (s *Server) handleProgramme(w http.ResponseWriter, r *http.Request, _ store.Session) {
	id, ok := s.pathID(w, r, store.ErrNoProgramme)
	if !ok {
		return
	}
	p, err := s.store.Programme(r.Context(), id)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.writeJSON(w, r, http.StatusOK, newProgrammeDoc(p))
}

func (s *Server) handleCreateProgramme(w http.ResponseWriter, r *http.Request, _ store.Session) {
	content, ok := s.programme(w, r)
	if !ok {
		return
	}
	p, err := s.store.CreateProgramme(r.Context(), content)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.writeJSON(w, r, http.StatusCreated, newProgrammeDoc(p))
}

func (s *Server) handleReplaceProgramme(w http.ResponseWriter, r *http.Request, _ store.Session) {
	id, ok := s.pathID(w, r, store.ErrNoProgramme)
	if !ok {
		return
	}
	content, ok := s.programme(w, r)
	if !ok {
		return
	}
	p, err := s.store.UpdateProgramme(r.Context(), id, content)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.writeJSON(w, r, http.StatusOK, newProgrammeDoc(p))
}

func (s *Server) handleDeleteProgramme(w http.ResponseWriter, r *http.Request, _ store.Session) {
	id, ok := s.pathID(w, r, store.ErrNoProgramme)
	if !ok {
		return
	}
	if err := s.store.DeleteProgramme(r.Context(), id); err != nil {
		s.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
