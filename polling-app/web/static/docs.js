// Starts the interface reference. In its own file because the pages of this site carry no
// inline script: the content security policy would refuse it.
;(() => {
  'use strict'

  window.Scalar.createApiReference('#app', {
    url: '/api/openapi.yaml',
    // Everything below switches off something that talks to another site. The page's
    // policy forbids those requests anyway; this keeps the viewer from trying.
    withDefaultFonts: false,
    telemetry: false,
    hideClientButton: true,
    showDeveloperTools: 'never',
    agent: { disabled: true },
    mcp: { disabled: true },
    // "Try it" sends requests from this page to this site, with the admin's own session.
    persistAuth: false
  })
})()
