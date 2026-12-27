// Package web holds the pages: templates, stylesheet, scripts and fonts. They are compiled
// into the program, so a server receives one file and the pages can never be out of step with
// the code that serves them.
package web

import "embed"

// Files contains the folders templates and static. A go:embed line can only reach files in
// its own folder or below, which is why this small package sits next to them.
//
//go:embed templates static
var Files embed.FS
