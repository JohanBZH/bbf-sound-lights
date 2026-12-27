package httpapi

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"html/template"
	"io/fs"
	"mime"
	"net/http"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/web"
)

// pageData is what the templates can use.
type pageData struct {
	Assets  string // prefix of the static files, such as /static/3f9a1c20
	Contact string
}

// loadPages reads the templates compiled into the program and works out the version of the
// static files.
func (s *Server) loadPages() error {
	s.pages = map[string]*template.Template{}
	for _, name := range []string{"spectator", "privacy"} {
		// Each page is the shared layout plus its own file. html/template escapes
		// everything a page inserts, according to where it lands (text, attribute,
		// address): a value can never turn into markup.
		t, err := template.ParseFS(web.Files, "templates/layout.html", "templates/"+name+".html")
		if err != nil {
			return fmt.Errorf("page %s: %w", name, err)
		}
		s.pages[name] = t
	}

	version, err := hashFiles(web.Files, "static")
	if err != nil {
		return err
	}
	s.assets = "/static/" + version
	return nil
}

// hashFiles returns a short fingerprint of every file under root: it changes when any of them
// changes, and only then.
//
// It is what lets a phone keep the stylesheet, the script and the fonts for good without ever
// using stale ones. Their address contains the fingerprint, so a new version of the program
// serves them at a new address, and the old copies are simply never asked for again.
func hashFiles(files fs.FS, root string) (string, error) {
	h := sha256.New()
	err := fs.WalkDir(files, root, func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		content, err := fs.ReadFile(files, path)
		if err != nil {
			return err
		}
		// The name is part of the fingerprint too: renaming a file must change it.
		fmt.Fprintf(h, "%s\x00%d\x00", path, len(content))
		h.Write(content)
		return nil
	})
	if err != nil {
		return "", fmt.Errorf("fingerprint of the static files: %w", err)
	}
	return hex.EncodeToString(h.Sum(nil))[:12], nil
}

// renderPage writes one of the pages.
func (s *Server) renderPage(w http.ResponseWriter, r *http.Request, name string) {
	// Rendered into memory first: if the template fails halfway, the visitor gets a clean
	// error and not the top half of a page.
	var out bytes.Buffer
	data := pageData{Assets: s.assets, Contact: s.contact}
	if err := s.pages[name].ExecuteTemplate(&out, "layout.html", data); err != nil {
		s.log.ErrorContext(r.Context(), "render page", "page", name, "error", err)
		http.Error(w, "page unavailable", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	// "no-cache" does not mean "do not keep": it means "ask before reusing". The page is
	// small, and it is the one thing that must always point at the current static files.
	w.Header().Set("Cache-Control", "no-cache")
	out.WriteTo(w)
}

func (s *Server) handleSpectatorPage(w http.ResponseWriter, r *http.Request) {
	s.renderPage(w, r, "spectator")
}

func (s *Server) handlePrivacyPage(w http.ResponseWriter, r *http.Request) {
	s.renderPage(w, r, "privacy")
}

// handleStatic: GET /static/{version}/{file...}
func (s *Server) handleStatic(w http.ResponseWriter, r *http.Request) {
	if "/static/"+r.PathValue("version") == s.assets {
		// A year, and "immutable": the browser does not even ask whether it changed.
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	} else {
		// A page from before a deployment asks for the old address: it gets the current
		// file, without the promise that it never changes.
		w.Header().Set("Cache-Control", "no-cache")
	}
	// The files come from inside the program, and a path that tries to climb out of
	// "static" with ".." is not a valid name for an fs.FS: Stat refuses it.
	name := "static/" + r.PathValue("file")
	info, err := fs.Stat(web.Files, name)
	if err != nil || info.IsDir() {
		// A folder is not a file. Said here in so many words, so that it does not rest on
		// what ServeFileFS happens to do with one (today: a redirect that ends in a 404).
		http.NotFound(w, r)
		return
	}
	http.ServeFileFS(w, r, web.Files, name)
}

func init() {
	// Go finds the type of a file from its extension, with a short built-in list and then
	// the operating system's. The container will have no such list, and woff2 is not in
	// the built-in one.
	mime.AddExtensionType(".woff2", "font/woff2")
}
