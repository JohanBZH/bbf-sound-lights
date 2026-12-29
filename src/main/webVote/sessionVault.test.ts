import { mkdtemp, readFile, rm, stat, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createSessionVault, keychainIsReal, type Keychain } from './sessionVault'

// A keychain that "encrypts" by reversing the text behind a marker: enough to tell an
// encrypted file from a readable one, and a file of this keychain from another's.
function fakeKeychain(backend = 'gnome_libsecret', available = true, key = 'K1'): Keychain {
  return {
    isEncryptionAvailable: () => available,
    getSelectedStorageBackend: () => backend,
    encryptString: (text) => Buffer.from(`${key}:${[...text].reverse().join('')}`),
    decryptString: (bytes) => {
      const text = bytes.toString()
      if (!text.startsWith(`${key}:`)) throw new Error('not encrypted with this key')
      return [...text.slice(key.length + 1)].reverse().join('')
    }
  }
}

const SESSION = { server: 'https://vote.example', token: 'a-long-random-session' }

let dir: string
let file: string

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'bbf-vault-'))
  file = join(dir, 'inner', 'web-vote-session.bin')
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('keychainIsReal', () => {
  it('is true for a password manager, on Linux and elsewhere', () => {
    expect(keychainIsReal(fakeKeychain('gnome_libsecret'), 'linux')).toBe(true)
    expect(keychainIsReal(fakeKeychain('kwallet6'), 'linux')).toBe(true)
    expect(keychainIsReal(fakeKeychain('whatever'), 'darwin')).toBe(true)
    expect(keychainIsReal(fakeKeychain('whatever'), 'win32')).toBe(true)
  })

  it('is false on Linux when the "encryption" uses a key anyone can read', () => {
    expect(keychainIsReal(fakeKeychain('basic_text'), 'linux')).toBe(false)
    expect(keychainIsReal(fakeKeychain('unknown'), 'linux')).toBe(false)
  })

  it('is false when encryption is not available, or the question itself fails', () => {
    expect(keychainIsReal(fakeKeychain('gnome_libsecret', false), 'linux')).toBe(false)
    const broken: Keychain = {
      ...fakeKeychain(),
      isEncryptionAvailable: () => {
        throw new Error('not ready')
      }
    }
    expect(keychainIsReal(broken, 'linux')).toBe(false)
  })
})

describe('the session vault', () => {
  it('gives back what it was given, and the file does not show the session', async () => {
    const vault = createSessionVault(file, fakeKeychain(), 'linux')
    await vault.save(SESSION)

    expect(await vault.load()).toEqual(SESSION)
    const onDisk = (await readFile(file)).toString()
    expect(onDisk).not.toContain(SESSION.token)
    expect(onDisk).not.toContain(SESSION.server)
  })

  it('writes a file that only this user can read', async () => {
    const vault = createSessionVault(file, fakeKeychain(), 'linux')
    await vault.save(SESSION)
    expect((await stat(file)).mode & 0o777).toBe(0o600)
  })

  it('has no session when there is no file, a damaged one, or one of another keychain', async () => {
    const vault = createSessionVault(file, fakeKeychain(), 'linux')
    expect(await vault.load()).toBeNull()

    await vault.save(SESSION)
    const other = createSessionVault(file, fakeKeychain('gnome_libsecret', true, 'K2'), 'linux')
    expect(await other.load()).toBeNull()

    await writeFile(file, 'K1:}"nekot":1{') // decrypts, and is not a session
    expect(await vault.load()).toBeNull()
  })

  it('clear removes the file, and is not an error when there is none', async () => {
    const vault = createSessionVault(file, fakeKeychain(), 'linux')
    await vault.save(SESSION)
    await vault.clear()
    expect(await vault.load()).toBeNull()
    await expect(vault.clear()).resolves.toBeUndefined()
  })

  it('does not ask the keychain anything while there is no file to read', async () => {
    let asked = 0
    const watched: Keychain = {
      ...fakeKeychain(),
      isEncryptionAvailable: () => {
        asked++
        return true
      }
    }
    const vault = createSessionVault(file, watched, 'linux')
    expect(await vault.load()).toBeNull()
    expect(asked).toBe(0)

    // Asked when it matters, and once: the answer does not change while the app runs.
    await vault.save(SESSION)
    await vault.load()
    vault.canRemember()
    expect(asked).toBe(1)
  })

  it('without a real keychain writes nothing, reads nothing, and removes what was there', async () => {
    await createSessionVault(file, fakeKeychain(), 'linux').save(SESSION)

    const unprotected = createSessionVault(file, fakeKeychain('basic_text'), 'linux')
    expect(unprotected.canRemember()).toBe(false)
    expect(await unprotected.load()).toBeNull()
    await unprotected.save(SESSION)
    await expect(stat(file)).rejects.toMatchObject({ code: 'ENOENT' })
  })
})
