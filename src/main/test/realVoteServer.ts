import { execFile, spawn, type ChildProcess } from 'child_process'
import { existsSync } from 'fs'
import { mkdir, mkdtemp, rm } from 'fs/promises'
import { createServer } from 'net'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { promisify } from 'util'

// The real web vote service (polling-app, in Go), built and run on this machine for a test:
// its own database in a temporary folder, a free port on localhost, an admin account. What
// is tested against it is the contract between the two programs, which no stand-in written
// by the same hand as the client can check.
//
// It needs the Go toolchain. `goIsAvailable()` lets a suite skip itself on a machine without
// it (the show laptop only runs the packaged app, never the tests).

const run = promisify(execFile)

const POLLING_APP = resolve(__dirname, '../../../polling-app')
// One build for the whole run, kept between runs: Go rebuilds only what changed.
const BINARY = join(tmpdir(), 'bbf-sound-lights-tests', 'polling-server')

export const ADMIN = { name: 'regie', password: 'un mot de passe long' }

export async function goIsAvailable(): Promise<boolean> {
  if (!existsSync(join(POLLING_APP, 'go.mod'))) return false
  try {
    await run('go', ['version'])
    return true
  } catch {
    return false
  }
}

function freePort(): Promise<number> {
  return new Promise((done, fail) => {
    const probe = createServer()
    probe.once('error', fail)
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address()
      const port = typeof address === 'object' && address ? address.port : 0
      probe.close(() => done(port))
    })
  })
}

/** Runs one command of the service's own command line (`server admin NAME`, `server open`). */
function command(env: NodeJS.ProcessEnv, args: string[], input = ''): Promise<string> {
  return new Promise((done, fail) => {
    const child = execFile(BINARY, args, { env }, (error, stdout, stderr) => {
      if (error) fail(new Error(`server ${args.join(' ')}: ${stderr || error.message}`))
      else done(stdout)
    })
    child.stdin?.end(input)
  })
}

export interface RealVoteServer {
  /** "http://localhost:PORT": what the operator would type. */
  url: string
  /** One request, as a program that is not this app would send it. */
  call(
    method: string,
    path: string,
    options?: { token?: string; body?: unknown }
  ): Promise<{ status: number; data: unknown }>
  /** Signs in and returns the session, without going through the app. */
  signIn(name: string, password: string): Promise<string>
  /**
   * A phone of the audience: enters the room with its code, and can then vote. Each call is
   * another phone (another `voter` cookie).
   */
  phone(code: string): Promise<{ vote(questionId: number, option: number): Promise<number> }>
  /** Runs a command of the service's command line against the same database. */
  command(args: string[], input?: string): Promise<string>
  stop(): Promise<void>
}

export async function startRealVoteServer(): Promise<RealVoteServer> {
  await mkdir(join(BINARY, '..'), { recursive: true })
  await run('go', ['build', '-o', BINARY, './cmd/server'], { cwd: POLLING_APP })

  const dir = await mkdtemp(join(tmpdir(), 'bbf-vote-'))
  const port = await freePort()
  const url = `http://localhost:${port}`
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    POLLING_DB: join(dir, 'polling.db'),
    POLLING_ADDR: `127.0.0.1:${port}`,
    POLLING_PUBLIC_URL: url,
    // The cheapest settings the service accepts: a test checks that the password is asked
    // for, not how long a check takes.
    POLLING_ARGON2: 'm=8192,t=1,p=1'
  }
  await command(env, ['admin', ADMIN.name], `${ADMIN.password}\n`)

  const output: string[] = []
  const child: ChildProcess = spawn(BINARY, ['serve'], { env, stdio: ['ignore', 'pipe', 'pipe'] })
  child.stdout?.on('data', (chunk: Buffer) => output.push(chunk.toString()))
  child.stderr?.on('data', (chunk: Buffer) => output.push(chunk.toString()))

  const call: RealVoteServer['call'] = async (method, path, { token, body } = {}) => {
    const response = await fetch(url + path, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' })
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    })
    return { status: response.status, data: await response.json().catch(() => null) }
  }

  // Ready when it answers its health check.
  const deadline = Date.now() + 15_000
  for (;;) {
    if (child.exitCode !== null) {
      throw new Error(`the service stopped at once:\n${output.join('')}`)
    }
    const up = await fetch(`${url}/healthz`).then(
      (response) => response.ok,
      () => false
    )
    if (up) break
    if (Date.now() > deadline) {
      child.kill()
      throw new Error(`the service did not start:\n${output.join('')}`)
    }
    await new Promise((wait) => setTimeout(wait, 50))
  }

  return {
    url,
    call,
    async signIn(name, password) {
      const { status, data } = await call('POST', '/api/session', {
        body: { name, password, token: true }
      })
      const token = (data as { token?: unknown } | null)?.token
      if (status !== 200 || typeof token !== 'string') {
        throw new Error(`sign-in of ${name} failed (${status})`)
      }
      return token
    },
    async phone(code) {
      const joined = await fetch(`${url}/api/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code })
      })
      const cookie = (joined.headers.get('set-cookie') ?? '').split(';')[0]
      if (!joined.ok || cookie === '') throw new Error(`a phone could not join (${joined.status})`)
      return {
        async vote(questionId, option) {
          const response = await fetch(`${url}/api/vote`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: cookie },
            body: JSON.stringify({ questionId, choice: option })
          })
          return response.status
        }
      }
    },
    command: (args, input) => command(env, args, input),
    async stop() {
      if (child.exitCode === null) {
        const exited = new Promise((done) => child.once('exit', done))
        child.kill('SIGTERM')
        await exited
      }
      await rm(dir, { recursive: true, force: true })
    }
  }
}
