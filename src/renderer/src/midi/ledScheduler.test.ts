import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computeLedState, sendPadLed, initLedScheduler, setLedOutput } from './ledScheduler'
import { useAppStore } from '../store/appStore'
import { PAD_ID_TO_NOTE } from './controllerProfile'
import { ALL_PAD_IDS } from '../../../shared/types/padId'

describe('computeLedState', () => {
  it('is "off" when the pad has no sample assigned', () => {
    expect(computeLedState({ filePath: null, playing: false })).toBe('off')
  })

  it('is "on" when a sample is assigned and not playing', () => {
    expect(computeLedState({ filePath: '/music/kick.wav', playing: false })).toBe('on')
  })

  it('is "blinking" when a sample is assigned and playing', () => {
    expect(computeLedState({ filePath: '/music/kick.wav', playing: true })).toBe('blinking')
  })
})

describe('sendPadLed', () => {
  it('sends a note-on with full velocity for the "on" frame', () => {
    const send = vi.fn()
    sendPadLed({ send } as unknown as MIDIOutput, 'deck1-sampler-1', true)

    expect(send).toHaveBeenCalledWith([0x90, PAD_ID_TO_NOTE['deck1-sampler-1'], 0x7f])
  })

  it('sends a note-on with zero velocity for the "off" frame', () => {
    const send = vi.fn()
    sendPadLed({ send } as unknown as MIDIOutput, 'deck1-sampler-1', false)

    expect(send).toHaveBeenCalledWith([0x90, PAD_ID_TO_NOTE['deck1-sampler-1'], 0x00])
  })
})

describe('initLedScheduler', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    useAppStore.setState((state) => ({
      pads: Object.fromEntries(
        ALL_PAD_IDS.map((padId) => [
          padId,
          { ...state.pads[padId], filePath: null, playing: false }
        ])
      ) as typeof state.pads,
      deck1Mode: 'sampler',
      deck2Mode: 'sampler'
    }))
  })

  afterEach(() => {
    vi.useRealTimers()
    setLedOutput(null)
  })

  it('does nothing when no output is set', () => {
    initLedScheduler()
    vi.advanceTimersByTime(1000)
    // no throw is the assertion here -- no output means no-op
  })

  it('sends steady "on" frames for an assigned, non-playing pad on every tick', () => {
    const send = vi.fn()
    setLedOutput({ send } as unknown as MIDIOutput)
    useAppStore.getState().assignSample('deck1-sampler-1', '/music/kick.wav', 'kick')

    initLedScheduler()
    vi.advanceTimersByTime(300)

    expect(send).toHaveBeenCalledWith([0x90, PAD_ID_TO_NOTE['deck1-sampler-1'], 0x7f])
  })

  it('alternates on/off frames for a playing pad across successive ticks', () => {
    const send = vi.fn()
    setLedOutput({ send } as unknown as MIDIOutput)
    useAppStore.getState().assignSample('deck1-sampler-1', '/music/kick.wav', 'kick')
    useAppStore.setState((state) => ({
      pads: {
        ...state.pads,
        'deck1-sampler-1': { ...state.pads['deck1-sampler-1'], playing: true }
      }
    }))

    initLedScheduler()
    vi.advanceTimersByTime(300)
    const firstCall = send.mock.calls.find(
      (call) => call[0][1] === PAD_ID_TO_NOTE['deck1-sampler-1']
    )

    send.mockClear()
    vi.advanceTimersByTime(300)
    const secondCall = send.mock.calls.find(
      (call) => call[0][1] === PAD_ID_TO_NOTE['deck1-sampler-1']
    )

    expect(firstCall?.[0][2]).not.toBe(secondCall?.[0][2])
  })

  it('does not send LED updates for a playing pad in a deck’s hidden (non-active) group', () => {
    const send = vi.fn()
    setLedOutput({ send } as unknown as MIDIOutput)
    // deck1 stays in its default 'sampler' mode -- 'deck1-hotcue-1-activate' belongs to the
    // hidden 'hotcue' group and must never reach the physical LEDs while hidden.
    useAppStore.getState().assignSample('deck1-hotcue-1-activate', '/music/kick.wav', 'kick')
    useAppStore.setState((state) => ({
      pads: {
        ...state.pads,
        'deck1-hotcue-1-activate': { ...state.pads['deck1-hotcue-1-activate'], playing: true }
      }
    }))

    initLedScheduler()
    vi.advanceTimersByTime(300)

    const hiddenCall = send.mock.calls.find(
      (call) => call[0][1] === PAD_ID_TO_NOTE['deck1-hotcue-1-activate']
    )
    expect(hiddenCall).toBeUndefined()
  })

  it('sends LED updates only for the 4 pads of each deck’s currently active mode', () => {
    const send = vi.fn()
    setLedOutput({ send } as unknown as MIDIOutput)
    useAppStore.getState().setDeckMode(1, 'loop')
    useAppStore.getState().assignSample('deck1-loop-in', '/music/kick.wav', 'kick')
    // now-hidden sampler pad on the same deck, also assigned -- must not be sent either.
    useAppStore.getState().assignSample('deck1-sampler-1', '/music/kick.wav', 'kick')

    initLedScheduler()
    vi.advanceTimersByTime(300)

    expect(send).toHaveBeenCalledWith([0x90, PAD_ID_TO_NOTE['deck1-loop-in'], 0x7f])
    expect(send.mock.calls.some((call) => call[0][1] === PAD_ID_TO_NOTE['deck1-sampler-1'])).toBe(
      false
    )
  })

  // Regression: only changes are sent, compared with what was last sent. After the controller
  // was unplugged and plugged back in (all LEDs off), a steadily lit pad counted as "already
  // sent" and stayed dark until its state next changed.
  it('sends every LED again to a controller that reconnects', () => {
    useAppStore.getState().assignSample('deck1-sampler-1', '/music/kick.wav', 'kick')
    const firstSend = vi.fn()
    setLedOutput({ send: firstSend } as unknown as MIDIOutput)
    initLedScheduler()
    vi.advanceTimersByTime(600)
    const sentToFirst = firstSend.mock.calls.filter(
      (call) => call[0][1] === PAD_ID_TO_NOTE['deck1-sampler-1']
    )
    expect(sentToFirst).toHaveLength(1) // steady: sent once, then nothing to repeat

    const secondSend = vi.fn()
    setLedOutput(null)
    setLedOutput({ send: secondSend } as unknown as MIDIOutput)
    vi.advanceTimersByTime(300)

    expect(secondSend).toHaveBeenCalledWith([0x90, PAD_ID_TO_NOTE['deck1-sampler-1'], 0x7f])
  })

  // Regression: send() throws once the port is closed. From a 300 ms timer, that was an
  // uncaught exception three times a second for as long as the controller stayed unplugged.
  it('stops sending when the output throws, and resumes with the next output', () => {
    useAppStore.getState().assignSample('deck1-sampler-1', '/music/kick.wav', 'kick')
    useAppStore.setState((state) => ({
      pads: {
        ...state.pads,
        'deck1-sampler-1': { ...state.pads['deck1-sampler-1'], playing: true }
      }
    }))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const brokenSend = vi.fn(() => {
      throw new DOMException('The port is closed', 'InvalidStateError')
    })
    setLedOutput({ send: brokenSend } as unknown as MIDIOutput)
    initLedScheduler()

    expect(() => vi.advanceTimersByTime(3000)).not.toThrow()
    expect(brokenSend).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenCalledTimes(1)

    const send = vi.fn()
    setLedOutput({ send } as unknown as MIDIOutput)
    vi.advanceTimersByTime(300)
    expect(send).toHaveBeenCalled()
    warn.mockRestore()
  })
})
