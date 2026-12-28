package httpapi_test

import (
	"io"
	"log/slog"
	"regexp"
	"strings"
	"testing"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/httpapi"
)

func discard() *slog.Logger { return slog.New(slog.NewTextHandler(io.Discard, nil)) }

// assets finds the address of every static file a page asks for.
var assets = regexp.MustCompile(`(?:href|src)="(/static/[^"]+)"`)

func TestSpectatorPage(t *testing.T) {
	s := newService(t)
	p := s.phone()

	page := p.get("/")
	if page.status != 200 || !strings.HasPrefix(page.header.Get("Content-Type"), "text/html") {
		t.Fatalf("page: %d %s", page.status, page.header.Get("Content-Type"))
	}
	if cc := page.header.Get("Cache-Control"); cc != "no-cache" {
		t.Errorf("Cache-Control of the page = %q, want no-cache", cc)
	}
	for _, text := range []string{
		`<html lang="fr">`, "Entrez le code", "La salle est complète", "La question arrive",
		"Le vote est clos", "Connexion perdue", `href="/confidentialite"`, "Données personnelles",
	} {
		if !strings.Contains(page.body, text) {
			t.Errorf("the page lacks %q", text)
		}
	}
	// The content security policy of a later step forbids both.
	if strings.Contains(page.body, "<style") || strings.Contains(page.body, "style=") ||
		regexp.MustCompile(`<script(?:\s[^>]*)?>\s*[^<\s]`).MatchString(page.body) {
		t.Error("the page holds an inline style or an inline script")
	}

	found := assets.FindAllStringSubmatch(page.body, -1)
	if len(found) < 3 {
		t.Fatalf("the page refers to %d static files, want the stylesheet, the script and a font", len(found))
	}
	types := map[string]string{".css": "text/css", ".js": "text/javascript", ".woff2": "font/woff2"}
	total := len(page.body)
	for _, m := range found {
		file := p.get(m[1])
		if file.status != 200 {
			t.Errorf("%s: status %d", m[1], file.status)
			continue
		}
		total += len(file.body)
		if cc := file.header.Get("Cache-Control"); !strings.Contains(cc, "immutable") {
			t.Errorf("%s: Cache-Control = %q, want immutable", m[1], cc)
		}
		for ext, want := range types {
			if strings.HasSuffix(m[1], ext) && !strings.HasPrefix(file.header.Get("Content-Type"), want) {
				t.Errorf("%s: Content-Type = %q, want %s", m[1], file.header.Get("Content-Type"), want)
			}
		}
	}

	// The second font is asked for by the stylesheet, not by the page.
	prefix := m1(t, regexp.MustCompile(`(/static/[0-9a-f]+)/spectator\.css`), page.body)
	regular := p.get(prefix + "/fonts/cinzel-latin-400-normal.woff2")
	if regular.status != 200 {
		t.Errorf("regular font: status %d", regular.status)
	}
	total += len(regular.body)

	// Quality target of the spec: the spectator page weighs under 100 kB, everything included.
	if total > 100_000 {
		t.Errorf("the spectator page weighs %d bytes with its files, over the 100 kB budget", total)
	}
	t.Logf("spectator page with its files: %d bytes", total)
}

func m1(t *testing.T, re *regexp.Regexp, s string) string {
	t.Helper()
	m := re.FindStringSubmatch(s)
	if m == nil {
		t.Fatalf("%s not found", re)
	}
	return m[1]
}

func TestStaticFiles(t *testing.T) {
	s := newService(t)
	p := s.phone()

	// An address from before a deployment still works, without the promise of never changing.
	old := p.get("/static/000000000000/spectator.css")
	if old.status != 200 || old.header.Get("Cache-Control") != "no-cache" {
		t.Errorf("old address: status %d, Cache-Control %q", old.status, old.header.Get("Cache-Control"))
	}

	for _, path := range []string{
		"/static/x/missing.css",
		"/static/x/fonts",  // a folder must not be listed
		"/static/x/fonts/", //
		"/static/x/",
		"/static/x/../../templates/layout.html", // out of the static folder
		"/templates/layout.html",
		"/nothing-here",
	} {
		if a := p.get(path); a.status != 404 {
			t.Errorf("GET %s: status %d, want 404 (body starts %.60q)", path, a.status, a.body)
		}
	}
}

func TestPrivacyPage(t *testing.T) {
	s := newService(t, func(cfg *httpapi.Config) { cfg.Contact = `La troupe <b>&</b> "amis"` })
	page := s.phone().get("/confidentialite")
	if page.status != 200 {
		t.Fatalf("status %d", page.status)
	}
	for _, text := range []string{"Données personnelles", "Cloudflare", "n’enregistre pas votre adresse IP", `href="/"`} {
		if !strings.Contains(page.body, text) {
			t.Errorf("the page lacks %q", text)
		}
	}
	// The contact line comes from the configuration and is inserted as text, never as markup.
	if strings.Contains(page.body, "<b>") || !strings.Contains(page.body, "&lt;b&gt;&amp;&lt;/b&gt;") {
		t.Error("the contact line was inserted as markup")
	}

	// Without a contact line the paragraph is left out.
	plain := newService(t).phone().get("/confidentialite")
	if strings.Contains(plain.body, "Une question") {
		t.Error("the contact paragraph is shown although no contact is configured")
	}
}
