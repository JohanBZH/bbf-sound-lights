import { readFile } from 'fs/promises'
import { resolve } from 'path'
import { pathToFileURL } from 'url'
import openapiTS, { astToString } from 'openapi-typescript'
import { describe, expect, it } from 'vitest'

// api.gen.ts is the service's interface document turned into TypeScript types. It is written
// by a tool and committed, so that the app compiles without running the tool. This test runs
// the tool again and compares: a route or a field changed in polling-app/api/openapi.yaml
// without `npm run gen:api` fails here, and after it the compiler shows every place in the
// app that the change touches.
describe('the generated types of the web vote interface', () => {
  it('are up to date with polling-app/api/openapi.yaml', async () => {
    const root = resolve(__dirname, '../../..')
    const document = pathToFileURL(resolve(root, 'polling-app/api/openapi.yaml'))
    const generated = astToString(await openapiTS(document))
    const committed = await readFile(resolve(root, 'src/shared/webVote/api.gen.ts'), 'utf-8')
    // The command-line tool puts a "do not edit" comment on top; the rest is the same text.
    const body = committed.replace(/^\/\*\*[\s\S]*?\*\/\s*/, '')
    expect(body, 'run `npm run gen:api`').toBe(generated)
  })
})
