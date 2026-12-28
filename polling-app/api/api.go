// Package api holds the contract of the service: the OpenAPI document, written by hand before
// the code that implements it.
package api

import _ "embed" // the blank import is what allows the //go:embed line below

// Document is openapi.yaml, compiled into the program. The service serves these bytes at
// /api/openapi.yaml, and a test compares them with the routes that really exist.
//
//go:embed openapi.yaml
var Document []byte
