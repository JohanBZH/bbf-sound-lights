package httpapi_test

import (
	"slices"
	"strings"
	"testing"

	"go.yaml.in/yaml/v3"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/api"
)

// contract is the part of the OpenAPI document this test reads.
type contract struct {
	Paths map[string]map[string]struct {
		OperationID string                 `yaml:"operationId"`
		Security    *[]map[string][]string `yaml:"security"` // a pointer: absent and empty differ
		Responses   map[string]any         `yaml:"responses"`
	} `yaml:"paths"`
	Components struct {
		Schemas struct {
			Error struct {
				Properties struct {
					Error struct {
						Enum []string `yaml:"enum"`
					} `yaml:"error"`
				} `yaml:"properties"`
			} `yaml:"Error"`
		} `yaml:"schemas"`
	} `yaml:"components"`
}

func readContract(t *testing.T) contract {
	t.Helper()
	var doc contract
	if err := yaml.Unmarshal(api.Document, &doc); err != nil {
		t.Fatalf("api/openapi.yaml: %v", err)
	}
	return doc
}

// A hand-written document drifts from the code unless something checks it. This compares the
// two lists: the routes the service really has, and the operations the document describes.
func TestTheContractMatchesTheRoutes(t *testing.T) {
	s := newService(t)
	doc := readContract(t)

	var documented []string
	for path, operations := range doc.Paths {
		for method := range operations {
			documented = append(documented, strings.ToUpper(method)+" "+path)
		}
	}
	var served []string
	for _, pattern := range s.api.Routes() {
		_, path, _ := strings.Cut(pattern, " ")
		// The pages and their files are not part of the interface.
		if strings.HasPrefix(path, "/api/") || path == "/healthz" {
			served = append(served, pattern)
		}
	}
	slices.Sort(documented)
	slices.Sort(served)

	for _, route := range served {
		if !slices.Contains(documented, route) {
			t.Errorf("the service has %q and api/openapi.yaml does not describe it", route)
		}
	}
	for _, operation := range documented {
		if !slices.Contains(served, operation) {
			t.Errorf("api/openapi.yaml describes %q and the service has no such route", operation)
		}
	}
	if len(served) < 30 {
		t.Errorf("only %d interface routes found: the test is looking in the wrong place", len(served))
	}
}

// What the document says about who may call a route must be what the code enforces.
func TestTheContractSaysWhoMayCall(t *testing.T) {
	doc := readContract(t)
	ids := map[string]string{}

	for path, operations := range doc.Paths {
		for method, op := range operations {
			name := strings.ToUpper(method) + " " + path

			if op.OperationID == "" {
				t.Errorf("%s has no operationId", name)
			} else if other, dup := ids[op.OperationID]; dup {
				t.Errorf("%s and %s share the operationId %q", name, other, op.OperationID)
			}
			ids[op.OperationID] = name

			// Every operation says who may call it, even when the answer is "anyone".
			if op.Security == nil {
				t.Errorf("%s does not say who may call it (no security)", name)
				continue
			}
			schemes := []string{}
			for _, requirement := range *op.Security {
				for scheme := range requirement {
					schemes = append(schemes, scheme)
				}
			}
			slices.Sort(schemes)

			staff := strings.HasPrefix(path, "/api/admin/") || strings.HasPrefix(path, "/api/mc/") ||
				path == "/api/me" || path == "/api/openapi.yaml" || path == "/api/docs"
			oneRole := staff && path != "/api/me" // every staff route but this one refuses a role
			_, has401 := op.Responses["401"]
			_, has403 := op.Responses["403"]

			switch {
			case staff:
				if !slices.Equal(schemes, []string{"bearer", "session"}) {
					t.Errorf("%s is a staff route and asks for %v, want the session as cookie or as header", name, schemes)
				}
				if !has401 {
					t.Errorf("%s does not document the answer without a session (401)", name)
				}
				if oneRole && !has403 {
					t.Errorf("%s does not document the answer to the other role (403)", name)
				}
			case path == "/api/state" || path == "/api/events" || path == "/api/vote":
				if !slices.Equal(schemes, []string{"voter"}) {
					t.Errorf("%s asks for %v, want the voter cookie", name, schemes)
				}
			default:
				if len(schemes) != 0 {
					t.Errorf("%s is open to anyone and asks for %v", name, schemes)
				}
			}

			// A route that changes something can be refused as coming from another site.
			if method != "get" && !has403 {
				t.Errorf("%s changes something and does not document the cross-site refusal (403)", name)
			}
		}
	}
}

// Every refusal code the service can send is in the document's list, so that a client
// written against the document knows them all.
func TestTheContractListsEveryRefusalCode(t *testing.T) {
	s := newService(t)
	admin, mc := s.admin(), s.mc()
	known := readContract(t).Components.Schemas.Error.Properties.Error.Enum
	if len(known) < 20 {
		t.Fatalf("the list of codes was not found in the document: %v", known)
	}

	// One request per code, each provoked for real.
	room := s.openRoom(10)
	asked := s.ask("Qui ?", "A", "B")
	p := s.phone()
	p.join(room)
	seen := map[string]bool{}
	for _, a := range []answer{
		p.post("/api/join", "not json"),                                                                                // bad_request
		s.phone().post("/api/join", map[string]string{"code": "000000"}),                                               // wrong_code
		s.phone().get("/api/state"),                                                                                    // not_joined
		p.post("/api/vote", map[string]any{"questionId": asked.ID, "choice": 9}),                                       // no_option
		p.post("/api/vote", map[string]any{"questionId": 999, "choice": 0}),                                            // not_found
		p.do("POST", "/api/vote", map[string]any{"questionId": asked.ID, "choice": 0}, "Sec-Fetch-Site", "cross-site"), // cross_origin
		s.phone().get("/api/me"),                                                                                       // not_signed_in
		s.phone().post("/api/session", map[string]any{"name": "x", "password": "y"}),                                   // bad_credentials
		mc.get("/api/admin/state"),                                                                                     // forbidden
		admin.post("/api/admin/questions", q("Qui ?", "A")),                                                            // bad_question
		admin.do("PATCH", "/api/admin/room", map[string]any{"limit": 1}),                                               // bad_limit
		admin.put("/api/admin/mc", map[string]any{"name": "X", "password": "court"}),                                   // bad_password
		admin.post("/api/admin/room", map[string]any{}),                                                                // room_open
		admin.post("/api/admin/questions/"+itoa(int(asked.ID))+"/push", nil),                                           // not_allowed
		admin.put("/api/admin/waiting", map[string]any{"ids": []int{999}}),                                             // stale_order
		admin.put("/api/admin/mc", map[string]any{"name": adminName, "password": goodPassword}),                        // name_taken
		admin.post("/api/admin/programmes", map[string]any{"name": "", "questions": []any{}}),                          // bad_programme
	} {
		seen[a.code()] = true
	}
	second := admin.post("/api/admin/questions", q("Quoi ?", "A", "B"))
	seen[admin.post("/api/admin/questions/"+itoa(int(num(second, "id")))+"/push", nil).code()] = true // another_open
	admin.post("/api/admin/questions/"+itoa(int(asked.ID))+"/close", nil)
	seen[p.post("/api/vote", map[string]any{"questionId": asked.ID, "choice": 0}).code()] = true // not_open
	admin.del("/api/admin/room")
	seen[admin.del("/api/admin/room").code()] = true                                                  // no_room
	seen[admin.post("/api/admin/questions/"+itoa(int(num(second, "id")))+"/push", nil).code()] = true // room_closed

	for code := range seen {
		if code == "" {
			t.Error("one of the requests above was not refused")
		} else if !slices.Contains(known, code) {
			t.Errorf("the service answers %q, which api/openapi.yaml does not list", code)
		}
	}
	// room_full, too_many, too_many_programmes and internal are provoked in their own tests; with them, the
	// requests above must have produced every code of the list.
	for _, code := range known {
		if !seen[code] && code != "room_full" && code != "too_many" && code != "too_many_programmes" && code != "internal" {
			t.Errorf("api/openapi.yaml lists %q and nothing above produced it", code)
		}
	}
}

func TestTheContractIsServedToTheAdmin(t *testing.T) {
	s := newService(t)
	a := s.admin().get("/api/openapi.yaml")
	if a.status != 200 || !strings.HasPrefix(a.header.Get("Content-Type"), "application/yaml") || a.body != string(api.Document) {
		t.Errorf("contract: status %d, type %q, %d bytes (the file has %d)",
			a.status, a.header.Get("Content-Type"), len(a.body), len(api.Document))
	}
}
