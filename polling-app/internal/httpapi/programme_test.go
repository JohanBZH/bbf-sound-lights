package httpapi_test

import (
	"strings"
	"testing"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/store"
	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/vote"
)

// prog is the body of a programme with the questions given.
func prog(name string, limit int, questions ...map[string]any) map[string]any {
	if questions == nil {
		questions = []map[string]any{}
	}
	return map[string]any{"name": name, "limit": limit, "questions": questions}
}

func TestProgrammes(t *testing.T) {
	s := newService(t)
	admin, mc := s.admin(), s.mc()

	if a := admin.get("/api/admin/programmes"); a.status != 200 || len(list(a, "programmes")) != 0 {
		t.Fatalf("before any programme: %d %s", a.status, a.body)
	}

	a := admin.post("/api/admin/programmes", prog("  Banquet   du roi ", 80,
		q("Qui doit régner ?", "La reine", "Le fou"), q("Le dragon ?", "Épargné", "Chassé", "Adopté")))
	if a.status != 201 || field(a, "name") != "Banquet du roi" || num(a, "limit") != 80 || len(list(a, "questions")) != 2 {
		t.Fatalf("create: %d %s", a.status, a.body)
	}
	id := itoa(int(num(a, "id")))
	if second := list(a, "questions")[1].(map[string]any); second["text"] != "Le dragon ?" || len(second["options"].([]any)) != 3 {
		t.Errorf("second question: %v", second)
	}

	// The limit has a default; the list gives counts, not questions.
	b := admin.post("/api/admin/programmes", map[string]any{"name": "Tournoi", "questions": []any{}})
	if b.status != 201 || num(b, "limit") != float64(vote.DefaultLimit) {
		t.Errorf("default limit: %d %s", b.status, b.body)
	}
	lines := list(admin.get("/api/admin/programmes"), "programmes")
	if len(lines) != 2 {
		t.Fatalf("list: %v", lines)
	}
	if first := lines[0].(map[string]any); first["name"] != "Banquet du roi" || first["questions"] != float64(2) {
		t.Errorf("first line: %v", first)
	}

	// Refusals: the rules, by name; the name already taken; the id that names nothing.
	for name, body := range map[string]map[string]any{
		"no name":             prog("", 80),
		"a question at fault": prog("Autre", 80, q("Qui ?", "A")),
		"too many questions":  prog("Autre", 80, make([]map[string]any, vote.MaxProgrammeQuestions+1)...),
	} {
		want(t, name, admin.post("/api/admin/programmes", body), 400, "bad_programme")
	}
	if a := admin.post("/api/admin/programmes", prog("Autre", 80, q("Bien ?", "A", "B"), q("Qui ?", "A"))); !strings.Contains(a.body, "question 2") {
		t.Errorf("the refusal does not name the question: %s", a.body)
	}
	want(t, "a limit out of bounds", admin.post("/api/admin/programmes", prog("Autre", 5)), 400, "bad_programme")
	want(t, "the same name", admin.post("/api/admin/programmes", prog("banquet du ROI", 80)), 409, "name_taken")
	want(t, "an unknown field", admin.post("/api/admin/programmes", map[string]any{"name": "X", "questions": []any{}, "extra": 1}), 400, "bad_request")
	want(t, "reading an unknown id", admin.get("/api/admin/programmes/999"), 404, "not_found")
	want(t, "reading a path that is no id", admin.get("/api/admin/programmes/abc"), 404, "not_found")
	want(t, "replacing an unknown id", admin.put("/api/admin/programmes/999", prog("Rien", 80)), 404, "not_found")
	want(t, "deleting an unknown id", admin.del("/api/admin/programmes/999"), 404, "not_found")
	want(t, "the MC", mc.get("/api/admin/programmes"), 403, "forbidden")

	// Replacing sends the whole programme again.
	a = admin.put("/api/admin/programmes/"+id, prog("Banquet de la reine", 120, q("Une seule ?", "Oui", "Non")))
	if a.status != 200 || field(a, "name") != "Banquet de la reine" || num(a, "limit") != 120 || len(list(a, "questions")) != 1 {
		t.Errorf("replace: %d %s", a.status, a.body)
	}
	if a := admin.get("/api/admin/programmes/" + id); a.status != 200 || len(list(a, "questions")) != 1 {
		t.Errorf("read after replace: %d %s", a.status, a.body)
	}
	want(t, "taking another's name", admin.put("/api/admin/programmes/"+id, prog("tournoi", 120)), 409, "name_taken")

	if a := admin.del("/api/admin/programmes/" + id); a.status != 204 {
		t.Errorf("delete: %d %s", a.status, a.body)
	}
	if lines := list(admin.get("/api/admin/programmes"), "programmes"); len(lines) != 1 {
		t.Errorf("after the delete: %v", lines)
	}
}

// A programme may be larger than what every other route accepts, and not without bound.
func TestAProgrammeMayBeLargerThanOtherBodies(t *testing.T) {
	s := newService(t)
	admin := s.admin()

	long := strings.Repeat("é", vote.MaxTextLen-2) + " ?"
	option := func(i int) string { return strings.Repeat("ö", vote.MaxOptionLen-1) + itoa(i) }
	var questions []map[string]any
	for range vote.MaxProgrammeQuestions {
		questions = append(questions, q(long, option(1), option(2), option(3), option(4), option(5), option(6)))
	}
	a := admin.post("/api/admin/programmes", prog("La plus longue", 150, questions...))
	if a.status != 201 || len(list(a, "questions")) != vote.MaxProgrammeQuestions {
		t.Fatalf("the largest programme the rules allow: %d %.200s", a.status, a.body)
	}

	huge := prog(strings.Repeat("x", 80<<10), 150)
	want(t, "a body past the bound", admin.post("/api/admin/programmes", huge), 400, "bad_request")
}

func TestTheListOfProgrammesIsBounded(t *testing.T) {
	s := newService(t)
	admin := s.admin()
	for i := range store.MaxProgrammes {
		if a := admin.post("/api/admin/programmes", prog("Soirée "+itoa(i), 150)); a.status != 201 {
			t.Fatalf("programme %d: %d %s", i, a.status, a.body)
		}
	}
	want(t, "one too many", admin.post("/api/admin/programmes", prog("Une de trop", 150)), 409, "too_many_programmes")
}

func TestOpenARoomWithAProgramme(t *testing.T) {
	s := newService(t)
	admin := s.admin()
	a := admin.post("/api/admin/programmes", prog("Banquet du roi", 80,
		q("Qui doit régner ?", "La reine", "Le fou"), q("Le dragon ?", "Épargné", "Chassé")))
	id := int(num(a, "id"))

	want(t, "an unknown programme", admin.post("/api/admin/room", map[string]any{"programme": 999}), 404, "not_found")
	want(t, "a name beside the programme", admin.post("/api/admin/room", map[string]any{"programme": id, "name": "Autre"}), 400, "bad_request")
	want(t, "a limit beside the programme", admin.post("/api/admin/room", map[string]any{"programme": id, "limit": 20}), 400, "bad_request")
	if st := admin.get("/api/admin/state"); field(st, "room") != nil || len(list(st, "waiting")) != 0 {
		t.Fatalf("a refused opening left something behind: %s", st.body)
	}

	room := admin.post("/api/admin/room", map[string]any{"programme": id})
	if room.status != 201 || field(room, "name") != "Banquet du roi" || num(room, "limit") != 80 || len(field(room, "code").(string)) != 6 {
		t.Fatalf("open: %d %s", room.status, room.body)
	}
	st := admin.get("/api/admin/state")
	waiting := list(st, "waiting")
	if len(waiting) != 2 || waiting[0].(map[string]any)["text"] != "Qui doit régner ?" || waiting[1].(map[string]any)["text"] != "Le dragon ?" {
		t.Fatalf("waiting list: %s", st.body)
	}

	// The copies behave like any waiting question: one is pushed, and the programme still
	// holds its two.
	first := itoa(int(waiting[0].(map[string]any)["id"].(float64)))
	if a := admin.post("/api/admin/questions/"+first+"/push", nil); a.status >= 300 {
		t.Errorf("push: %d %s", a.status, a.body)
	}
	if a := admin.get("/api/admin/programmes/" + itoa(id)); len(list(a, "questions")) != 2 {
		t.Errorf("the programme after a push: %s", a.body)
	}
	want(t, "a second room", admin.post("/api/admin/room", map[string]any{"programme": id}), 409, "room_open")
}
