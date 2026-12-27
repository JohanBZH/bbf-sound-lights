import { beforeEach, describe, expect, it, vi } from 'vitest'
import { errorMessage, reportError } from './reportError'
import { useAppStore } from '../store/appStore'

describe('errorMessage', () => {
  it('keeps what the main process said and drops the IPC wrapping around it', () => {
    const fromIpc = new Error(
      `Error invoking remote method 'playlist:write': Error: A name cannot contain / \\ : * ? " < > |`
    )

    expect(errorMessage(fromIpc)).toBe('A name cannot contain / \\ : * ? " < > |')
  })

  it('drops the error class name the wrapping leaves in front', () => {
    expect(
      errorMessage(
        new Error(
          `Error invoking remote method 'preset:read': CorruptFileError: The preset "a" is damaged and cannot be read.`
        )
      )
    ).toBe('The preset "a" is damaged and cannot be read.')
  })

  it('returns a plain message unchanged', () => {
    expect(errorMessage(new Error('disk full'))).toBe('disk full')
    expect(errorMessage('just a string')).toBe('just a string')
  })

  it('never returns an empty message', () => {
    expect(errorMessage(new Error(''))).toBe('Unknown error')
    expect(errorMessage(undefined)).toBe('Unknown error')
    expect(errorMessage({ not: 'an error' })).toBe('Unknown error')
  })
})

describe('reportError', () => {
  beforeEach(() => {
    useAppStore.setState({ notices: [] })
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it('pushes one error notice saying what was being done and why it failed', () => {
    reportError('Could not save the playlist', new Error('disk full'))

    expect(useAppStore.getState().notices).toHaveLength(1)
    expect(useAppStore.getState().notices[0]).toMatchObject({
      kind: 'error',
      message: 'Could not save the playlist: disk full'
    })
  })

  it('keeps the full error in the console for whoever debugs it later', () => {
    const error = new Error('disk full')

    reportError('Could not save the playlist', error)

    expect(console.error).toHaveBeenCalledWith('Could not save the playlist:', error)
  })

  it('the same failure repeating is one notice with a count', () => {
    reportError('Could not save the note', new Error('disk full'))
    reportError('Could not save the note', new Error('disk full'))
    reportError('Could not save the note', new Error('still full'))

    const { notices } = useAppStore.getState()
    expect(notices).toHaveLength(1)
    expect(notices[0]).toMatchObject({ message: 'Could not save the note: still full', count: 3 })
  })
})
