import { describe, expect, it } from 'vitest'
import type { AppApi } from './ipc'

describe('AppApi', () => {
  it('is satisfied by an object exposing getVersion as an async function', () => {
    const api: AppApi = {
      getVersion: () => Promise.resolve('0.1.0')
    }

    expect(typeof api.getVersion).toBe('function')
    return expect(api.getVersion()).resolves.toBe('0.1.0')
  })
})
