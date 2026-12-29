package httpapi

import (
	"context"
	"errors"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"rsc.io/qr"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/auth"
	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/store"
	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/vote"
)

// ---------- What the admin's page is sent ----------

type adminStateDoc struct {
	Version    int64         `json:"version"`
	Room       *adminRoomDoc `json:"room"`       // null when no room is open
	Question   *liveDoc      `json:"question"`   // the open question with its live counts
	LastResult *resultDoc    `json:"lastResult"` // the question most recently closed in the room
	Waiting    []waitingDoc  `json:"waiting"`
	Proposals  []questionDoc `json:"proposals"`
	MC         *mcAccountDoc `json:"mc"` // null until the admin creates the account
}

type adminRoomDoc struct {
	ID           int64  `json:"id"`
	Name         string `json:"name"`
	Code         string `json:"code"`
	Link         string `json:"link"`
	Limit        int    `json:"limit"`
	Participants int    `json:"participants"`
}

// liveDoc is a question while it is open.
type liveDoc struct {
	ID      int64    `json:"id"`
	Text    string   `json:"text"`
	Options []string `json:"options"`
	Counts  []int    `json:"counts"`
	Votes   int      `json:"votes"`
}

// resultDoc is a question once it is closed or cancelled.
type resultDoc struct {
	ID      int64         `json:"id"`
	Text    string        `json:"text"`
	Options []string      `json:"options"`
	Status  string        `json:"status"`
	Counts  []int         `json:"counts"`
	Votes   int           `json:"votes"`
	Outcome *vote.Outcome `json:"outcome"` // null for a cancelled question
	Closed  *time.Time    `json:"closedAt"`
}

type waitingDoc struct {
	ID      int64    `json:"id"`
	Text    string   `json:"text"`
	Options []string `json:"options"`
	FromMC  bool     `json:"fromMc"`
}

type mcAccountDoc struct {
	Name string `json:"name"`
}

func total(counts []int) int {
	sum := 0
	for _, c := range counts {
		sum += c
	}
	return sum
}

func newResultDoc(q store.Question) *resultDoc {
	doc := &resultDoc{
		ID: q.ID, Text: q.Text, Options: q.Options, Status: string(q.Status),
		Counts: q.Counts, Votes: total(q.Counts), Outcome: q.Outcome,
	}
	if doc.Counts == nil {
		doc.Counts = []int{}
	}
	if !q.ClosedAt.IsZero() {
		doc.Closed = &q.ClosedAt
	}
	return doc
}

// joinLink is the address a QR code leads to: the public address with the code in it.
func (s *Server) joinLink(code string) string {
	u := *s.public // a copy: the configuration itself is not modified
	u.Path = "/"
	u.RawQuery = url.Values{"code": {code}}.Encode()
	return u.String()
}

// live reads the room part that the admin and the MC both see: the room, the open question
// with its counts, and the last result.
func (s *Server) live(r *http.Request) (room *store.Room, joined int, open *liveDoc, last *resultDoc, err error) {
	ctx := r.Context()
	current, err := s.store.CurrentRoom(ctx)
	if errors.Is(err, store.ErrNoRoom) {
		return nil, 0, nil, nil, nil
	}
	if err != nil {
		return nil, 0, nil, nil, err
	}
	if joined, err = s.store.Participants(ctx, current.ID); err != nil {
		return nil, 0, nil, nil, err
	}

	q, err := s.store.OpenQuestion(ctx)
	switch {
	case err == nil:
		counts, err := s.store.Counts(ctx, q.ID)
		if err != nil && !errors.Is(err, store.ErrNotFound) {
			return nil, 0, nil, nil, err
		}
		if err == nil {
			open = &liveDoc{ID: q.ID, Text: q.Text, Options: q.Options, Counts: counts, Votes: total(counts)}
		}
	case !errors.Is(err, store.ErrNotFound):
		return nil, 0, nil, nil, err
	}

	res, err := s.store.LastResult(ctx, current.ID)
	switch {
	case err == nil:
		last = newResultDoc(res)
	case !errors.Is(err, store.ErrNotFound):
		return nil, 0, nil, nil, err
	}
	return &current, joined, open, last, nil
}

func (s *Server) handleAdminState(w http.ResponseWriter, r *http.Request, _ store.Session) {
	ctx := r.Context()
	// The version is read first. If something changes while the rest is being read, the
	// page holds newer content under an older number, and the event that follows makes it
	// ask again: harmless. Read last, the page could hold older content under the newer
	// number, and would ignore that event.
	version, err := s.store.StaffPulse(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	doc := adminStateDoc{Version: version, Waiting: []waitingDoc{}, Proposals: []questionDoc{}}

	room, joined, open, last, err := s.live(r)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if room != nil {
		doc.Room = &adminRoomDoc{
			ID: room.ID, Name: room.Name, Code: room.Code, Link: s.joinLink(room.Code),
			Limit: room.Limit, Participants: joined,
		}
		doc.Question, doc.LastResult = open, last
	}

	waiting, err := s.store.WaitingList(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	for _, q := range waiting {
		doc.Waiting = append(doc.Waiting, waitingDoc{ID: q.ID, Text: q.Text, Options: q.Options, FromMC: q.ProposedBy != 0})
	}
	proposals, err := s.store.PendingProposals(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	for _, q := range proposals {
		doc.Proposals = append(doc.Proposals, questionDoc{ID: q.ID, Text: q.Text, Options: q.Options})
	}

	mc, err := s.store.MC(ctx)
	switch {
	case err == nil:
		doc.MC = &mcAccountDoc{Name: mc.Name}
	case !errors.Is(err, store.ErrNoUser):
		s.fail(w, r, err)
		return
	}
	s.writeJSON(w, r, http.StatusOK, doc)
}

// ---------- The room ----------

func (s *Server) handleOpenRoom(w http.ResponseWriter, r *http.Request, _ store.Session) {
	var in struct {
		Name      string `json:"name"`
		Limit     *int   `json:"limit"`
		Programme *int64 `json:"programme"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}
	var (
		room store.Room
		err  error
	)
	if in.Programme != nil {
		// The programme brings the name, the limit and the questions; a name or a limit
		// sent with it would be a second source for the same thing.
		if in.Name != "" || in.Limit != nil {
			s.refuse(w, r, http.StatusBadRequest, "bad_request", "with a programme, the name and the limit come from it")
			return
		}
		room, err = s.store.OpenRoomWith(r.Context(), *in.Programme)
	} else {
		name := strings.Join(strings.Fields(in.Name), " ")
		if name == "" {
			name = "Spectacle"
		}
		if len([]rune(name)) > vote.MaxNameLen {
			s.refuse(w, r, http.StatusBadRequest, "bad_request", "the name of the room is too long")
			return
		}
		limit := vote.DefaultLimit
		if in.Limit != nil {
			limit = *in.Limit
		}
		room, err = s.store.OpenRoom(r.Context(), name, limit)
	}
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.writeJSON(w, r, http.StatusCreated, adminRoomDoc{
		ID: room.ID, Name: room.Name, Code: room.Code, Link: s.joinLink(room.Code), Limit: room.Limit,
	})
}

func (s *Server) handleSetLimit(w http.ResponseWriter, r *http.Request, _ store.Session) {
	var in struct {
		Limit *int `json:"limit"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}
	if in.Limit == nil {
		s.refuse(w, r, http.StatusBadRequest, "bad_request", "limit is required")
		return
	}
	room, err := s.store.CurrentRoom(r.Context())
	if err == nil {
		err = s.store.SetLimit(r.Context(), room.ID, *in.Limit)
	}
	if err != nil {
		s.failStaff(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleCloseRoom(w http.ResponseWriter, r *http.Request, _ store.Session) {
	room, err := s.store.CurrentRoom(r.Context())
	if err == nil {
		err = s.store.CloseRoom(r.Context(), room.ID)
	}
	if err != nil {
		s.failStaff(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// handleQR draws the join link as a QR code. The picture is made by the service: the link
// holds the room's code and is not sent to any outside generator.
func (s *Server) handleQR(w http.ResponseWriter, r *http.Request, _ store.Session) {
	room, err := s.store.CurrentRoom(r.Context())
	if err != nil {
		s.failStaff(w, r, err)
		return
	}
	// Level M survives about 15 % of the picture being unreadable: enough for a screen
	// filmed by a phone from the back of a hall, without making the pattern denser.
	code, err := qr.Encode(s.joinLink(room.Code), qr.M)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	code.Scale = 12 // pixels per module; the page scales the picture down, never up
	w.Header().Set("Content-Type", "image/png")
	w.Header().Set("Cache-Control", "no-store")
	w.Write(code.PNG())
}

// ---------- The waiting list ----------

// questionIn is the body of every route that writes a question.
type questionIn struct {
	Text    string   `json:"text"`
	Options []string `json:"options"`
}

// content checks what was sent through the rules of package vote. On failure it answers 400
// with the rule that was broken and returns false.
func (s *Server) content(w http.ResponseWriter, r *http.Request, in questionIn) (vote.Question, bool) {
	c, err := vote.NewQuestion(in.Text, in.Options)
	if err != nil {
		s.refuse(w, r, http.StatusBadRequest, "bad_question", err.Error())
		return vote.Question{}, false
	}
	return c, true
}

// id reads the {id} of a question's path. A path such as /questions/abc names nothing that
// exists.
func (s *Server) id(w http.ResponseWriter, r *http.Request) (int64, bool) {
	return s.pathID(w, r, store.ErrNotFound)
}

// pathID reads the {id} of the path, and answers with missing when it cannot be an id.
func (s *Server) pathID(w http.ResponseWriter, r *http.Request, missing error) (int64, bool) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		s.fail(w, r, missing)
		return 0, false
	}
	return id, true
}

func newWaitingDoc(q store.Question) waitingDoc {
	return waitingDoc{ID: q.ID, Text: q.Text, Options: q.Options, FromMC: q.ProposedBy != 0}
}

func (s *Server) handleAddQuestion(w http.ResponseWriter, r *http.Request, _ store.Session) {
	var in questionIn
	if !s.readJSON(w, r, &in) {
		return
	}
	c, ok := s.content(w, r, in)
	if !ok {
		return
	}
	q, err := s.store.AddQuestion(r.Context(), c)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.writeJSON(w, r, http.StatusCreated, newWaitingDoc(q))
}

func (s *Server) handleEditQuestion(w http.ResponseWriter, r *http.Request, _ store.Session) {
	id, ok := s.id(w, r)
	if !ok {
		return
	}
	var in questionIn
	if !s.readJSON(w, r, &in) {
		return
	}
	c, ok := s.content(w, r, in)
	if !ok {
		return
	}
	q, err := s.store.UpdateQuestion(r.Context(), id, c)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.writeJSON(w, r, http.StatusOK, newWaitingDoc(q))
}

func (s *Server) handleDeleteQuestion(w http.ResponseWriter, r *http.Request, _ store.Session) {
	id, ok := s.id(w, r)
	if !ok {
		return
	}
	if err := s.store.DeleteQuestion(r.Context(), id); err != nil {
		s.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleReorder(w http.ResponseWriter, r *http.Request, _ store.Session) {
	var in struct {
		IDs []int64 `json:"ids"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}
	if err := s.store.Reorder(r.Context(), in.IDs); err != nil {
		s.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// ---------- Push, close, cancel, ask again ----------

func (s *Server) handlePush(w http.ResponseWriter, r *http.Request, _ store.Session) {
	id, ok := s.id(w, r)
	if !ok {
		return
	}
	q, err := s.store.PushQuestion(r.Context(), id)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.writeJSON(w, r, http.StatusOK, liveDoc{ID: q.ID, Text: q.Text, Options: q.Options, Counts: make([]int, len(q.Options))})
}

func (s *Server) handleClose(w http.ResponseWriter, r *http.Request, _ store.Session) {
	s.finish(w, r, s.store.CloseQuestion)
}

func (s *Server) handleCancel(w http.ResponseWriter, r *http.Request, _ store.Session) {
	s.finish(w, r, s.store.CancelQuestion)
}

// finish serves close and cancel, which differ only by the store method they call. A method
// used as a value, as here, is an ordinary function that remembers its receiver.
func (s *Server) finish(w http.ResponseWriter, r *http.Request, end func(ctx context.Context, id int64) (store.Question, error)) {
	id, ok := s.id(w, r)
	if !ok {
		return
	}
	q, err := end(r.Context(), id)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.writeJSON(w, r, http.StatusOK, newResultDoc(q))
}

func (s *Server) handleAgain(w http.ResponseWriter, r *http.Request, _ store.Session) {
	id, ok := s.id(w, r)
	if !ok {
		return
	}
	q, err := s.store.AskAgain(r.Context(), id)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.writeJSON(w, r, http.StatusCreated, newWaitingDoc(q))
}

// ---------- Proposals ----------

func (s *Server) handleAccept(w http.ResponseWriter, r *http.Request, _ store.Session) {
	id, ok := s.id(w, r)
	if !ok {
		return
	}
	// The body is optional. Without one the proposal is accepted as it is; with one, the
	// admin edited it and the edited content is what joins the waiting list.
	var edited *vote.Question
	if r.ContentLength != 0 {
		var in questionIn
		if !s.readJSON(w, r, &in) {
			return
		}
		c, ok := s.content(w, r, in)
		if !ok {
			return
		}
		edited = &c
	}
	q, err := s.store.AcceptProposal(r.Context(), id, edited)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.writeJSON(w, r, http.StatusOK, newWaitingDoc(q))
}

func (s *Server) handleReject(w http.ResponseWriter, r *http.Request, _ store.Session) {
	id, ok := s.id(w, r)
	if !ok {
		return
	}
	if err := s.store.RejectProposal(r.Context(), id); err != nil {
		s.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// ---------- History ----------

type showDoc struct {
	ID        int64       `json:"id"`
	Name      string      `json:"name"`
	OpenedAt  time.Time   `json:"openedAt"`
	ClosedAt  *time.Time  `json:"closedAt"` // null while the room is open
	Questions []resultDoc `json:"questions"`
}

func (s *Server) handleHistory(w http.ResponseWriter, r *http.Request, _ store.Session) {
	shows, err := s.store.History(r.Context())
	if err != nil {
		s.fail(w, r, err)
		return
	}
	docs := []showDoc{}
	for _, show := range shows {
		doc := showDoc{ID: show.Room.ID, Name: show.Room.Name, OpenedAt: show.Room.CreatedAt, Questions: []resultDoc{}}
		if !show.Room.ClosedAt.IsZero() {
			doc.ClosedAt = &show.Room.ClosedAt
		}
		for _, q := range show.Questions {
			doc.Questions = append(doc.Questions, *newResultDoc(q))
		}
		docs = append(docs, doc)
	}
	s.writeJSON(w, r, http.StatusOK, struct {
		Shows []showDoc `json:"shows"`
	}{docs})
}

// ---------- Devices and the MC's account ----------

type deviceDoc struct {
	ID         int64     `json:"id"`
	Account    string    `json:"account"`
	Role       string    `json:"role"`
	Label      string    `json:"label"`
	Remembered bool      `json:"remembered"`
	LastSeenAt time.Time `json:"lastSeenAt"`
	ExpiresAt  time.Time `json:"expiresAt"`
	Current    bool      `json:"current"` // the device this very request comes from
}

func (s *Server) handleDevices(w http.ResponseWriter, r *http.Request, who store.Session) {
	sessions, err := s.store.Sessions(r.Context())
	if err != nil {
		s.fail(w, r, err)
		return
	}
	docs := []deviceDoc{}
	for _, sess := range sessions {
		docs = append(docs, deviceDoc{
			ID: sess.ID, Account: sess.UserName, Role: string(sess.Role), Label: sess.Label,
			Remembered: sess.Remembered, LastSeenAt: sess.LastSeenAt, ExpiresAt: sess.ExpiresAt,
			Current: sess.ID == who.ID,
		})
	}
	s.writeJSON(w, r, http.StatusOK, struct {
		Devices []deviceDoc `json:"devices"`
	}{docs})
}

func (s *Server) handleForgetDevice(w http.ResponseWriter, r *http.Request, _ store.Session) {
	id, ok := s.id(w, r)
	if !ok {
		return
	}
	if err := s.store.ForgetSession(r.Context(), id); err != nil {
		if errors.Is(err, store.ErrNoSession) {
			err = store.ErrNotFound
		}
		s.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// handlePutMC creates the MC's account or gives it a new name and password. PUT, not POST:
// sending the same request twice leaves the same single account.
func (s *Server) handlePutMC(w http.ResponseWriter, r *http.Request, _ store.Session) {
	var in struct {
		Name     string `json:"name"`
		Password string `json:"password"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}
	name := strings.Join(strings.Fields(in.Name), " ")
	if name == "" || len([]rune(name)) > 40 {
		s.refuse(w, r, http.StatusBadRequest, "bad_request", "the name must have 1 to 40 characters")
		return
	}
	if err := auth.CheckPassword(in.Password); err != nil {
		s.refuse(w, r, http.StatusBadRequest, "bad_password", err.Error())
		return
	}
	record, err := s.hasher.Hash(r.Context(), in.Password)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	mc, err := s.store.PutMC(r.Context(), name, record)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.log.InfoContext(r.Context(), "MC account set", "account", mc.Name)
	s.writeJSON(w, r, http.StatusOK, mcAccountDoc{Name: mc.Name})
}

// failStaff is fail for the routes of the staff, where "no room is open" is a state of the
// show (409) and not a phone that must join again (401).
func (s *Server) failStaff(w http.ResponseWriter, r *http.Request, err error) {
	if errors.Is(err, store.ErrNoRoom) {
		s.refuse(w, r, http.StatusConflict, "no_room", store.ErrNoRoom.Error())
		return
	}
	s.fail(w, r, err)
}
