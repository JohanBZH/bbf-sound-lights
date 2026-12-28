package httpapi

import (
	"net/http"
	"os"
	"runtime"

	"github.com/JohanBZH/bbf-sound-lights/polling-app/api"
	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/metrics"
	"github.com/JohanBZH/bbf-sound-lights/polling-app/internal/store"
)

// metricsDoc is the status page's data: the counters of package metrics, plus what is read on
// the spot from the Go runtime, the disk and the database.
type metricsDoc struct {
	metrics.Snapshot
	Version       string     `json:"version"`
	GoVersion     string     `json:"goVersion"`
	Goroutines    int        `json:"goroutines"`
	MemoryBytes   uint64     `json:"memoryBytes"`
	DatabaseBytes int64      `json:"databaseBytes"`
	Room          *mcRoomDoc `json:"room"`
}

func (s *Server) handleMetrics(w http.ResponseWriter, r *http.Request, _ store.Session) {
	doc := metricsDoc{
		Snapshot:   s.metrics.Snapshot(),
		Version:    s.version,
		GoVersion:  runtime.Version(),
		Goroutines: runtime.NumGoroutine(),
	}

	// What the program has asked the system for and not given back. It is the figure to
	// compare with the memory limit of the container.
	var mem runtime.MemStats
	runtime.ReadMemStats(&mem)
	doc.MemoryBytes = mem.Sys - mem.HeapReleased

	// The database is the file plus its journal, which holds the latest writes until they
	// are folded into the file.
	if s.dbPath != "" {
		for _, path := range []string{s.dbPath, s.dbPath + "-wal"} {
			if info, err := os.Stat(path); err == nil {
				doc.DatabaseBytes += info.Size()
			}
		}
	}

	room, joined, _, _, err := s.live(r)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if room != nil {
		doc.Room = &mcRoomDoc{Name: room.Name, Limit: room.Limit, Participants: joined}
	}
	s.writeJSON(w, r, http.StatusOK, doc)
}

// handleContract serves the OpenAPI document, the same bytes as api/openapi.yaml in the
// repository: the file is compiled into the program.
func (s *Server) handleContract(w http.ResponseWriter, r *http.Request, _ store.Session) {
	w.Header().Set("Content-Type", "application/yaml; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	w.Write(api.Document)
}

// handleDocs serves the page that shows the document as a reference with a "try it" panel.
func (s *Server) handleDocs(w http.ResponseWriter, r *http.Request, _ store.Session) {
	// The viewer builds its interface with styles it writes into the page as it goes, which
	// the policy of the other pages forbids. This one page gets a policy that allows inline
	// styles and nothing else more: scripts still come from this service only, and the page
	// still cannot talk to any other site.
	w.Header().Set("Content-Security-Policy", docsPolicy)
	s.renderPage(w, r, "docs")
}
