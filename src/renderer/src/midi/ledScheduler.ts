import { useAppStore } from '../store/appStore'
import { extraPadIdsForDeck, type PadId } from '../../../shared/types/padId'
import { padIdsForDeckMode } from '../../../shared/types/deckMode'
import { PAD_ID_TO_NOTE } from './controllerProfile'

const LED_INTERVAL_MS = 300

export type LedCondition = 'off' | 'on' | 'blinking'

/**
 * HYPOTHESIS, not yet verified against real hardware (see Story 1.7's Scope Note): a note-on
 * on the pad's own input note number, non-zero velocity for "lit", velocity 0 for "unlit". If
 * this turns out wrong on the real controller, this is the one function to correct -- do not
 * duplicate the byte-construction logic anywhere else.
 */
export function sendPadLed(output: MIDIOutput, padId: PadId, on: boolean): void {
  output.send([0x90, PAD_ID_TO_NOTE[padId], on ? 0x7f : 0x00])
}

export function computeLedState(pad: { filePath: string | null; playing: boolean }): LedCondition {
  if (!pad.filePath) return 'off'
  return pad.playing ? 'blinking' : 'on'
}

function ledFrameOn(condition: LedCondition, tick: number): boolean {
  if (condition === 'off') return false
  if (condition === 'on') return true
  return tick % 2 === 0
}

let ledOutput: MIDIOutput | null = null
let intervalId: ReturnType<typeof setInterval> | null = null
let tick = 0
const lastFrame = new Map<PadId, boolean>()

export function setLedOutput(output: MIDIOutput | null): void {
  if (output !== ledOutput) {
    // Only changes are sent (see runTick), measured against what was last sent. A controller
    // that was unplugged and plugged back in comes up with every LED off, so what was sent to
    // the previous connection says nothing about this one: forget it and send everything.
    lastFrame.clear()
  }
  ledOutput = output
}

function runTick(): void {
  if (!ledOutput) return
  tick += 1
  const state = useAppStore.getState()
  // The physical LEDs strictly follow whichever tab is currently displayed per deck -- a pad
  // still playing in a hidden (non-active) group must never reach the hardware, since that
  // grid position's real LED is lit for whatever the hardware itself is displaying.
  // The 3 extra pads per deck (positions 5-7) are never hidden by a mode switch -- they're
  // always part of the visible set, unlike the mode-gated pads above.
  const visiblePadIds: PadId[] = [
    ...padIdsForDeckMode(1, state.deck1Mode),
    ...extraPadIdsForDeck(1),
    ...padIdsForDeckMode(2, state.deck2Mode),
    ...extraPadIdsForDeck(2)
  ]

  for (const padId of visiblePadIds) {
    const condition = computeLedState(state.pads[padId])
    const frame = ledFrameOn(condition, tick)

    if (condition === 'blinking' || lastFrame.get(padId) !== frame) {
      try {
        sendPadLed(ledOutput, padId, frame)
      } catch (error) {
        // send() throws once the port is closed (the controller was unplugged). This runs
        // from a timer, three times a second: stop until connection.ts hands over a live
        // output again, rather than throwing on every tick.
        console.warn('MIDI LED output failed, waiting for the controller to reconnect:', error)
        setLedOutput(null)
        return
      }
      lastFrame.set(padId, frame)
    }
  }
}

export function initLedScheduler(): void {
  if (intervalId !== null) {
    clearInterval(intervalId)
  }
  tick = 0
  lastFrame.clear()
  intervalId = setInterval(runTick, LED_INTERVAL_MS)
}
