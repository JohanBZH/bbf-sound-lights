import { promises as fs } from 'fs'
import { dirname } from 'path'

// Where the session of the web vote is kept between two runs of the app.
//
// A session is what the service gives after a correct password: a long random text which,
// sent with a request, stands for "this is the admin". Whoever holds it is the admin until it
// expires, without the password. So it is never written to disk as it is. It goes through the
// operating system's keychain (Electron's safeStorage): the system encrypts it with a key
// that it keeps for this user's session and that this app never sees. The file holds the
// encrypted bytes, useless on another account or another machine.

/** The part of Electron's safeStorage this needs. A test gives its own. */
export interface Keychain {
  isEncryptionAvailable(): boolean
  getSelectedStorageBackend?(): string
  encryptString(plainText: string): Buffer
  decryptString(encrypted: Buffer): string
}

export interface HeldSession {
  // The service that gave the session. Kept with it so that it is only ever sent back there.
  server: string
  token: string
}

export interface SessionVault {
  /** Whether a session written here is really protected, so whether to write one at all. */
  canRemember(): boolean
  /** The name of the store that protects it, to show the operator. */
  backend(): string
  load(): Promise<HeldSession | null>
  save(session: HeldSession): Promise<void>
  clear(): Promise<void>
}

/**
 * Whether the keychain is one. On Linux, when no password manager is found, Electron still
 * "encrypts", with a key that is written in its own source code ('basic_text'): the result is
 * readable by anyone who has the file. That is not protection, so it counts as none.
 */
export function keychainIsReal(
  keychain: Keychain,
  platform: NodeJS.Platform = process.platform
): boolean {
  try {
    if (!keychain.isEncryptionAvailable()) return false
    if (platform !== 'linux') return true
    const backend = keychain.getSelectedStorageBackend?.() ?? 'unknown'
    return backend !== 'basic_text' && backend !== 'unknown'
  } catch {
    return false
  }
}

export function createSessionVault(
  filePath: string,
  keychain: Keychain,
  platform: NodeJS.Platform = process.platform
): SessionVault {
  // Asked once, and only when it matters (a kept session to read, a sign-in form to show):
  // on some systems the first question to the keychain puts a prompt on the screen, and
  // somebody who never uses the web vote must never see it.
  let real: boolean | null = null
  const canRemember = (): boolean => (real ??= keychainIsReal(keychain, platform))

  const clear = async (): Promise<void> => {
    await fs.rm(filePath, { force: true })
  }

  return {
    canRemember,

    backend() {
      // Only Linux has several: elsewhere the system has one keychain, and it is used.
      if (platform !== 'linux') return 'system'
      try {
        return keychain.getSelectedStorageBackend?.() ?? 'unknown'
      } catch {
        return 'unknown'
      }
    },

    async load() {
      let encrypted: Buffer
      try {
        encrypted = await fs.readFile(filePath)
      } catch {
        // No file: no session, and no reason to ask the keychain anything.
        return null
      }
      if (!canRemember()) return null
      try {
        const parsed: unknown = JSON.parse(keychain.decryptString(encrypted))
        const { server, token } = (parsed ?? {}) as { server?: unknown; token?: unknown }
        if (typeof server === 'string' && typeof token === 'string' && token !== '') {
          return { server, token }
        }
      } catch {
        // A file from another account, a key that has changed: no session.
      }
      return null
    },

    async save(session) {
      if (!canRemember()) {
        // Nothing protects it here: better no file than a readable one.
        await clear()
        return
      }
      const encrypted = keychain.encryptString(JSON.stringify(session))
      await fs.mkdir(dirname(filePath), { recursive: true })
      // Written beside, then moved over: a crash in between leaves the old file or the new
      // one, never half of one. Readable by this user only.
      const temporary = `${filePath}.tmp`
      await fs.writeFile(temporary, encrypted, { mode: 0o600 })
      await fs.rename(temporary, filePath)
    },

    clear
  }
}

/** A vault that keeps nothing: for a machine without a keychain, and for tests. */
export function createMemoryVault(remembers = false): SessionVault & { held: HeldSession | null } {
  const vault = {
    held: null as HeldSession | null,
    canRemember: () => remembers,
    backend: () => (remembers ? 'memory' : 'none'),
    load: async () => vault.held,
    save: async (session: HeldSession) => {
      vault.held = remembers ? session : null
    },
    clear: async () => {
      vault.held = null
    }
  }
  return vault
}
