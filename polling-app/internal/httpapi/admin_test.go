package httpapi_test

import (
	"bytes"
	"image/png"
	"regexp"
	"strconv"
	"strings"
	"testing"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/httpapi"
)

// q builds the body of a question.
func q(text string, options ...string) map[string]any {
	return map[string]any{"text": text, "options": options}
}

// The whole evening through the interface, as the admin's page drives it, with two phones
// and the MC watching.
func TestAdminRunsAShow(t *testing.T) {
	s := newService(t, func(cfg *httpapi.Config) { cfg.PublicURL = mustURL(t, "https://vote.example.org") })
	admin := s.admin()

	// Before the show: nothing.
	st := admin.get("/api/admin/state")
	if st.status != 200 || field(st, "room") != nil || len(list(st, "waiting")) != 0 || field(st, "mc") != nil {
		t.Fatalf("empty state: %d %s", st.status, st.body)
	}

	// The waiting list is prepared without a room.
	first := admin.post("/api/admin/questions", q("  Le roi doit-il   partir ? ", "Oui", "Non"))
	second := admin.post("/api/admin/questions", q("Et la reine ?", "Oui", "Non", "Peut-être"))
	third := admin.post("/api/admin/questions", q("Le fou ?", "Oui", "Non"))
	if first.status != 201 || field(first, "text") != "Le roi doit-il partir ?" || field(first, "fromMc") != false {
		t.Fatalf("add: %d %s", first.status, first.body)
	}
	id1, id2, id3 := int(num(first, "id")), int(num(second, "id")), int(num(third, "id"))
	path := func(id int, action string) string {
		return "/api/admin/questions/" + itoa(id) + action
	}

	// Edit, reorder, delete.
	edited := admin.put(path(id2, ""), q("Et la reine, alors ?", "Oui", "Non"))
	if edited.status != 200 || field(edited, "text") != "Et la reine, alors ?" || len(list(edited, "options")) != 2 {
		t.Errorf("edit: %d %s", edited.status, edited.body)
	}
	if a := admin.put("/api/admin/waiting", map[string]any{"ids": []int{id2, id1, id3}}); a.status != 204 {
		t.Errorf("reorder: %d %s", a.status, a.body)
	}
	if a := admin.del(path(id3, "")); a.status != 204 {
		t.Errorf("delete: %d %s", a.status, a.body)
	}
	st = admin.get("/api/admin/state")
	if w := list(st, "waiting"); len(w) != 2 || w[0].(map[string]any)["text"] != "Et la reine, alors ?" {
		t.Errorf("waiting list after edit, reorder and delete: %s", st.body)
	}

	// Nothing can be pushed without a room.
	want(t, "push without a room", admin.post(path(id1, "/push"), nil), 409, "room_closed")

	// The room.
	opened := admin.post("/api/admin/room", map[string]any{"name": "Soirée du 15", "limit": 40})
	code, _ := field(opened, "code").(string)
	if opened.status != 201 || !regexp.MustCompile(`^\d{6}$`).MatchString(code) ||
		field(opened, "link") != "https://vote.example.org/?code="+code || num(opened, "limit") != 40 {
		t.Fatalf("open room: %d %s", opened.status, opened.body)
	}
	want(t, "second room", admin.post("/api/admin/room", map[string]any{}), 409, "room_open")

	phone1, phone2 := s.phone(), s.phone()
	for _, p := range []*phone{phone1, phone2} {
		if a := p.post("/api/join", map[string]string{"code": code}); a.status != 200 {
			t.Fatalf("join: %d %s", a.status, a.body)
		}
	}
	if st := admin.get("/api/admin/state"); num(st, "room", "participants") != 2 {
		t.Errorf("participants: %s", st.body)
	}

	// Push: the phones get the question, the admin sees it live.
	pushed := admin.post(path(id1, "/push"), nil)
	if pushed.status != 200 || field(pushed, "text") != "Le roi doit-il partir ?" {
		t.Fatalf("push: %d %s", pushed.status, pushed.body)
	}
	if a := phone1.get("/api/state"); field(a, "phase") != "question" || num(a, "question", "id") != float64(id1) {
		t.Errorf("phone after the push: %s", a.body)
	}
	want(t, "second push", admin.post(path(id2, "/push"), nil), 409, "another_open")
	want(t, "edit of the open question", admin.put(path(id1, ""), q("Trop tard ?", "A", "B")), 409, "not_allowed")
	want(t, "delete of the open question", admin.del(path(id1, "")), 409, "not_allowed")

	// Votes: both vote Oui, one changes to Non.
	for _, v := range []struct {
		p      *phone
		choice int
	}{{phone1, 0}, {phone2, 0}, {phone2, 1}} {
		if a := v.p.post("/api/vote", map[string]any{"questionId": id1, "choice": v.choice}); a.status != 200 {
			t.Fatalf("vote: %d %s", a.status, a.body)
		}
	}
	st = admin.get("/api/admin/state")
	if got := list(st, "question", "counts"); len(got) != 2 || got[0] != 1.0 || got[1] != 1.0 || num(st, "question", "votes") != 2 {
		t.Errorf("live counts: %s", st.body)
	}
	// What the phones are sent never holds a count.
	if a := phone1.get("/api/state"); strings.Contains(a.body, "counts") || strings.Contains(a.body, "votes") {
		t.Errorf("a phone was sent counts: %s", a.body)
	}

	// Close: an exact tie.
	closed := admin.post(path(id1, "/close"), nil)
	if closed.status != 200 || field(closed, "status") != "closed" || field(closed, "outcome", "kind") != "tie" ||
		len(list(closed, "outcome", "leaders")) != 2 {
		t.Errorf("close: %d %s", closed.status, closed.body)
	}
	want(t, "close twice", admin.post(path(id1, "/close"), nil), 409, "not_allowed")
	st = admin.get("/api/admin/state")
	if field(st, "question") != nil || num(st, "lastResult", "id") != float64(id1) {
		t.Errorf("after close: %s", st.body)
	}

	// Ask again: a copy joins the waiting list, the first result stays.
	again := admin.post(path(id1, "/again"), nil)
	if again.status != 201 || num(again, "id") == float64(id1) {
		t.Errorf("ask again: %d %s", again.status, again.body)
	}

	// Cancel: no outcome.
	admin.post(path(id2, "/push"), nil)
	phone1.post("/api/vote", map[string]any{"questionId": id2, "choice": 0})
	cancelled := admin.post(path(id2, "/cancel"), nil)
	if cancelled.status != 200 || field(cancelled, "status") != "cancelled" || field(cancelled, "outcome") != nil {
		t.Errorf("cancel: %d %s", cancelled.status, cancelled.body)
	}
	// A cancelled question is not "the last result".
	if st := admin.get("/api/admin/state"); num(st, "lastResult", "id") != float64(id1) {
		t.Errorf("last result after a cancel: %s", st.body)
	}

	// The limit, while the room is open.
	if a := admin.do("PATCH", "/api/admin/room", map[string]any{"limit": 60}); a.status != 204 {
		t.Errorf("set limit: %d %s", a.status, a.body)
	}
	want(t, "limit out of range", admin.do("PATCH", "/api/admin/room", map[string]any{"limit": 5}), 400, "bad_limit")
	want(t, "limit missing", admin.do("PATCH", "/api/admin/room", map[string]any{}), 400, "bad_request")
	if st := admin.get("/api/admin/state"); num(st, "room", "limit") != 60 {
		t.Errorf("limit after the change: %s", st.body)
	}

	// The end.
	if a := admin.del("/api/admin/room"); a.status != 204 {
		t.Errorf("close room: %d %s", a.status, a.body)
	}
	want(t, "phone after the room closed", phone1.get("/api/state"), 401, "not_joined")
	want(t, "close room twice", admin.del("/api/admin/room"), 409, "no_room")
	want(t, "limit without a room", admin.do("PATCH", "/api/admin/room", map[string]any{"limit": 60}), 409, "no_room")
	want(t, "QR code without a room", admin.get("/api/admin/room/qr.png"), 409, "no_room")

	// History keeps what was asked, with counts and outcome.
	h := admin.get("/api/admin/history")
	shows := list(h, "shows")
	if h.status != 200 || len(shows) != 1 {
		t.Fatalf("history: %d %s", h.status, h.body)
	}
	show := shows[0].(map[string]any)
	asked := show["questions"].([]any)
	if show["name"] != "Soirée du 15" || show["closedAt"] == nil || len(asked) != 2 {
		t.Fatalf("history: %s", h.body)
	}
	firstAsked := asked[0].(map[string]any)
	if firstAsked["text"] != "Le roi doit-il partir ?" || firstAsked["votes"] != 2.0 || firstAsked["status"] != "closed" {
		t.Errorf("first question in history: %v", firstAsked)
	}
	if asked[1].(map[string]any)["status"] != "cancelled" {
		t.Errorf("second question in history: %v", asked[1])
	}
}

func itoa(n int) string { return strconv.Itoa(n) }

func TestAdminRefusals(t *testing.T) {
	s := newService(t)
	admin := s.admin()

	for name, body := range map[string]any{
		"no text":         q("", "A", "B"),
		"one option":      q("Qui ?", "A"),
		"seven options":   q("Qui ?", "A", "B", "C", "D", "E", "F", "G"),
		"same option":     q("Qui ?", "Oui", "oui"),
		"empty option":    q("Qui ?", "A", " "),
		"text too long":   q(strings.Repeat("é", 201), "A", "B"),
		"option too long": q("Qui ?", "A", strings.Repeat("é", 61)),
	} {
		want(t, name, admin.post("/api/admin/questions", body), 400, "bad_question")
	}
	want(t, "not JSON", admin.post("/api/admin/questions", "text=Qui"), 400, "bad_request")
	want(t, "unknown field", admin.post("/api/admin/questions", `{"text":"Qui ?","options":["A","B"],"position":1}`), 400, "bad_request")
	if st := admin.get("/api/admin/state"); len(list(st, "waiting")) != 0 {
		t.Errorf("a refused question was stored: %s", st.body)
	}

	// At the limits, accepted: 200 and 60 characters that take two bytes each.
	if a := admin.post("/api/admin/questions", q(strings.Repeat("é", 200), strings.Repeat("à", 60), "B", "C", "D", "E", "F")); a.status != 201 {
		t.Errorf("a question at the limits: %d %s", a.status, a.body)
	}

	for _, path := range []string{"/api/admin/questions/999", "/api/admin/questions/abc", "/api/admin/questions/0", "/api/admin/questions/-1"} {
		want(t, "PUT "+path, admin.put(path, q("Qui ?", "A", "B")), 404, "not_found")
		want(t, "DELETE "+path, admin.del(path), 404, "not_found")
		want(t, "POST "+path+"/push", admin.post(path+"/push", nil), 404, "not_found")
	}
	want(t, "accept of nothing", admin.post("/api/admin/proposals/999/accept", nil), 404, "not_found")
	want(t, "reject of nothing", admin.post("/api/admin/proposals/999/reject", nil), 404, "not_found")
	want(t, "forget of nothing", admin.del("/api/admin/devices/999"), 404, "not_found")
	want(t, "room limit out of range", admin.post("/api/admin/room", map[string]any{"limit": 301}), 400, "bad_limit")
	want(t, "room name too long", admin.post("/api/admin/room", map[string]any{"name": strings.Repeat("x", 81)}), 400, "bad_request")

	// An order made from a list that is no longer the list.
	a := admin.post("/api/admin/questions", q("Un ?", "A", "B"))
	want(t, "stale order", admin.put("/api/admin/waiting", map[string]any{"ids": []int{int(num(a, "id"))}}), 409, "stale_order")
}

func TestProposalsFromTheMC(t *testing.T) {
	s := newService(t)
	admin, mc := s.admin(), s.mc()

	p1 := mc.post("/api/mc/proposals", q("Le roi ?", "Oui", "Non"))
	p2 := mc.post("/api/mc/proposals", q("La reine ?", "Oui", "Non"))
	p3 := mc.post("/api/mc/proposals", q("Le fou ?", "Oui", "Non"))
	if p1.status != 201 || field(p1, "status") != "pending" {
		t.Fatalf("propose: %d %s", p1.status, p1.body)
	}
	want(t, "a proposal that breaks a rule", mc.post("/api/mc/proposals", q("Qui ?", "A")), 400, "bad_question")
	path := func(a answer, action string) string {
		return "/api/admin/proposals/" + itoa(int(num(a, "id"))) + "/" + action
	}

	// The admin sees them, the MC cannot decide on them.
	st := admin.get("/api/admin/state")
	if len(list(st, "proposals")) != 3 || len(list(st, "waiting")) != 0 {
		t.Fatalf("admin state: %s", st.body)
	}
	want(t, "the MC accepting its own proposal", mc.post(path(p1, "accept"), nil), 403, "forbidden")

	// Accept as it is; accept after editing; reject.
	if a := admin.post(path(p1, "accept"), nil); a.status != 200 || field(a, "fromMc") != true || field(a, "text") != "Le roi ?" {
		t.Errorf("accept: %d %s", a.status, a.body)
	}
	if a := admin.post(path(p2, "accept"), q("La reine doit-elle régner ?", "Oui", "Non", "Peut-être")); a.status != 200 ||
		field(a, "text") != "La reine doit-elle régner ?" || len(list(a, "options")) != 3 {
		t.Errorf("accept with edits: %d %s", a.status, a.body)
	}
	want(t, "accept with edits that break a rule", admin.post(path(p3, "accept"), q("Le fou ?", "Oui")), 400, "bad_question")
	if a := admin.post(path(p3, "reject"), nil); a.status != 204 {
		t.Errorf("reject: %d %s", a.status, a.body)
	}
	want(t, "accept after reject", admin.post(path(p3, "accept"), nil), 409, "not_allowed")
	want(t, "reject after accept", admin.post(path(p1, "reject"), nil), 409, "not_allowed")

	st = admin.get("/api/admin/state")
	if len(list(st, "proposals")) != 0 || len(list(st, "waiting")) != 2 {
		t.Errorf("admin state after deciding: %s", st.body)
	}

	// The MC sees what became of each, newest first, and nothing of another account's.
	mine := mc.get("/api/mc/proposals")
	got := []string{}
	for _, p := range list(mine, "proposals") {
		got = append(got, p.(map[string]any)["status"].(string))
	}
	if strings.Join(got, " ") != "rejected accepted accepted" {
		t.Errorf("my proposals: %s", mine.body)
	}
	if theirs := admin.get("/api/mc/proposals"); len(list(theirs, "proposals")) != 0 {
		t.Errorf("the admin is shown the MC's proposals as its own: %s", theirs.body)
	}
}

func TestTheMCReadsTheVote(t *testing.T) {
	s := newService(t)
	admin, mc := s.admin(), s.mc()

	st := mc.get("/api/mc/state")
	if st.status != 200 || field(st, "room") != nil {
		t.Fatalf("before the show: %d %s", st.status, st.body)
	}
	room := s.openRoom(10)
	asked := s.ask("Le roi doit-il partir ?", "Oui", "Non")
	p := s.phone()
	p.join(room)
	p.vote(asked, 1)

	st = mc.get("/api/mc/state")
	if num(st, "room", "participants") != 1 || field(st, "question", "text") != "Le roi doit-il partir ?" ||
		list(st, "question", "counts")[1] != 1.0 {
		t.Errorf("live: %s", st.body)
	}
	// The MC reads; it holds neither the code nor the waiting list.
	if strings.Contains(st.body, room.Code) || strings.Contains(st.body, "waiting") {
		t.Errorf("the MC's state holds what only the admin needs: %s", st.body)
	}

	admin.post("/api/admin/questions/"+itoa(int(asked.ID))+"/close", nil)
	st = mc.get("/api/mc/state")
	if field(st, "question") != nil || field(st, "lastResult", "outcome", "kind") != "winner" ||
		list(st, "lastResult", "outcome", "leaders")[0] != 1.0 {
		t.Errorf("after close: %s", st.body)
	}
}

func TestTheMCAccount(t *testing.T) {
	s := newService(t)
	admin := s.admin()

	want(t, "password too short", admin.put("/api/admin/mc", map[string]any{"name": mcName, "password": "onze caract"}), 400, "bad_password")
	want(t, "no name", admin.put("/api/admin/mc", map[string]any{"name": " ", "password": goodPassword}), 400, "bad_request")
	want(t, "the admin's own name", admin.put("/api/admin/mc", map[string]any{"name": "johan", "password": goodPassword}), 409, "name_taken")

	created := admin.put("/api/admin/mc", map[string]any{"name": mcName, "password": goodPassword})
	if created.status != 200 || field(created, "name") != mcName {
		t.Fatalf("create: %d %s", created.status, created.body)
	}
	if strings.Contains(s.logs.String(), goodPassword) {
		t.Error("the MC's password was written to the log")
	}
	if st := admin.get("/api/admin/state"); field(st, "mc", "name") != mcName {
		t.Errorf("admin state: %s", st.body)
	}
	mc := s.signIn(mcName, goodPassword, true)

	// A new password: the old one stops working and the tablet is signed out.
	if a := admin.put("/api/admin/mc", map[string]any{"name": mcName, "password": otherPassword}); a.status != 200 {
		t.Fatalf("reset: %d %s", a.status, a.body)
	}
	want(t, "the tablet after the reset", mc.get("/api/mc/state"), 401, "not_signed_in")
	want(t, "the old password", s.phone().post("/api/session", map[string]any{"name": mcName, "password": goodPassword}), 401, "bad_credentials")
	s.signIn(mcName, otherPassword, false)
	// The admin is still signed in.
	if a := admin.get("/api/me"); a.status != 200 {
		t.Errorf("the admin after resetting the MC: %d", a.status)
	}
}

func TestDevices(t *testing.T) {
	s := newService(t)
	admin, mc := s.admin(), s.mc()

	devices := admin.get("/api/admin/devices")
	all := list(devices, "devices")
	if devices.status != 200 || len(all) != 2 {
		t.Fatalf("devices: %d %s", devices.status, devices.body)
	}
	var tablet float64
	current := 0
	for _, d := range all {
		d := d.(map[string]any)
		if d["current"] == true {
			current++
			if d["account"] != adminName {
				t.Errorf("the current device is %v, want the admin's", d)
			}
		}
		if d["account"] == mcName {
			tablet = d["id"].(float64)
			if d["remembered"] != true || d["role"] != "mc" {
				t.Errorf("the MC's device: %v", d)
			}
		}
	}
	if current != 1 {
		t.Errorf("%d devices marked as the current one, want 1", current)
	}
	// The list never holds a token or its hash.
	if strings.Contains(devices.body, "token") || strings.Contains(devices.body, "hash") {
		t.Errorf("the list of devices holds a secret: %s", devices.body)
	}

	// A lost tablet: forgotten, it is out at once, and its open stream is closed.
	stream := mc.listenTo("/api/mc/events")
	stream.state()
	if a := admin.del("/api/admin/devices/" + itoa(int(tablet))); a.status != 204 {
		t.Fatalf("forget: %d %s", a.status, a.body)
	}
	want(t, "the tablet after being forgotten", mc.get("/api/mc/state"), 401, "not_signed_in")
	if !stream.ended() {
		t.Error("the stream of a forgotten device stayed open")
	}
}

func TestQRCode(t *testing.T) {
	s := newService(t)
	admin := s.admin()
	s.openRoom(10)

	a := admin.get("/api/admin/room/qr.png")
	if a.status != 200 || a.header.Get("Content-Type") != "image/png" || a.header.Get("Cache-Control") != "no-store" {
		t.Fatalf("QR code: %d %v", a.status, a.header)
	}
	img, err := png.Decode(bytes.NewReader([]byte(a.body)))
	if err != nil {
		t.Fatalf("not a PNG picture: %v", err)
	}
	// Square, and large enough to be shown big without being enlarged.
	if b := img.Bounds(); b.Dx() != b.Dy() || b.Dx() < 300 {
		t.Errorf("picture is %dx%d", b.Dx(), b.Dy())
	}
}
