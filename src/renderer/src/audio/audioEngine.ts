import { useAppStore } from '../store/appStore'
import type { PadState } from '../store/appStore'
import type { MixerState } from '../store/appStore'
import { getAudioContext } from './audioContext'
import { getCachedSample } from './sampleCache'
import { ALL_PAD_IDS, getPadChannel, type PadId } from '../../../shared/types/padId'

const RAMP_SECONDS = 0.02
// Amended 2026-07-04: was +/-24dB, which stacked with 2 channels summing at the destination
// caused hard digital clipping (heard as "noise"/loss of precision) well before either knob
// reached its extreme. +/-12dB matches a typical DJ mixer's EQ range and leaves real headroom.
const EQ_RANGE_DB = 24 // 0..1 maps to -12dB..+12dB, 0.5 = 0dB (neutral)

interface ChannelChain {
  volume: GainNode
  eqLow: BiquadFilterNode
  eqMid: BiquadFilterNode
  eqHigh: BiquadFilterNode
  crossfaderGain: GainNode
}

let initialized = false
let padGainNodes: Record<PadId, GainNode> | null = null
let channelChains: Record<1 | 2, ChannelChain> | null = null
let masterLimiter: DynamicsCompressorNode | null = null

const activeNodes = new Map<PadId, AudioBufferSourceNode>()

function rampParam(param: AudioParam, target: number, ctx: AudioContext): void {
  const now = ctx.currentTime
  param.cancelScheduledValues(now)
  param.setValueAtTime(param.value, now)
  param.linearRampToValueAtTime(target, now + RAMP_SECONDS)
}

function eqValueToDb(value: number): number {
  return (value - 0.5) * EQ_RANGE_DB
}

function buildChannelChain(ctx: AudioContext, destination: AudioNode): ChannelChain {
  const volume = ctx.createGain()
  const eqLow = ctx.createBiquadFilter()
  eqLow.type = 'lowshelf'
  eqLow.frequency.value = 320
  const eqMid = ctx.createBiquadFilter()
  eqMid.type = 'peaking'
  eqMid.frequency.value = 1000
  eqMid.Q.value = 1
  const eqHigh = ctx.createBiquadFilter()
  eqHigh.type = 'highshelf'
  eqHigh.frequency.value = 3200
  const crossfaderGain = ctx.createGain()

  volume.connect(eqLow)
  eqLow.connect(eqMid)
  eqMid.connect(eqHigh)
  eqHigh.connect(crossfaderGain)
  crossfaderGain.connect(destination)

  return { volume, eqLow, eqMid, eqHigh, crossfaderGain }
}

function applyMixerParams(mixer: MixerState): void {
  if (!channelChains) return
  const ctx = getAudioContext()
  const channel1Gain = Math.cos((mixer.crossfader * Math.PI) / 2)
  const channel2Gain = Math.sin((mixer.crossfader * Math.PI) / 2)

  const specs: [1 | 2, number][] = [
    [1, channel1Gain],
    [2, channel2Gain]
  ]
  for (const [channel, crossfaderValue] of specs) {
    const chain = channelChains[channel]
    const mixerChannel = channel === 1 ? mixer.channel1 : mixer.channel2
    rampParam(chain.volume.gain, mixerChannel.volume, ctx)
    rampParam(chain.eqLow.gain, eqValueToDb(mixerChannel.eqLow), ctx)
    rampParam(chain.eqMid.gain, eqValueToDb(mixerChannel.eqMid), ctx)
    rampParam(chain.eqHigh.gain, eqValueToDb(mixerChannel.eqHigh), ctx)
    rampParam(chain.crossfaderGain.gain, crossfaderValue, ctx)
  }
}

/**
 * Stops the pad's currently tracked node, if any, without letting it report completion --
 * it's being cut short intentionally (retrigger or explicit stop), not ending naturally.
 */
function stopTrackedNode(padId: PadId): void {
  const node = activeNodes.get(padId)
  if (node) {
    node.onended = null
    activeNodes.delete(padId)
    node.stop()
  }
}

function createAndStartNode(padId: PadId, pad: PadState, loop: boolean): void {
  if (!pad.filePath || !padGainNodes) return
  const buffer = getCachedSample(pad.filePath)
  if (!buffer) {
    // The pad points at a file whose audio is not loaded. The store already counts the pad as
    // playing, so tell it otherwise; without that the pad stays lit with no sound, and the
    // next press "stops" it instead of trying again. Deferred: this runs inside a store
    // subscription, and the store must not be changed from within one.
    console.warn(`pad ${padId}: no decoded audio for ${pad.filePath}`)
    queueMicrotask(() => useAppStore.getState().padPlaybackEnded(padId))
    return
  }

  const ctx = getAudioContext()
  const source = ctx.createBufferSource()
  source.buffer = buffer
  source.connect(padGainNodes[padId])

  if (loop) {
    source.loop = true
    source.loopStart = 0
    source.loopEnd = buffer.duration
  }

  activeNodes.set(padId, source)
  source.onended = () => {
    if (activeNodes.get(padId) === source) {
      activeNodes.delete(padId)
      useAppStore.getState().padPlaybackEnded(padId)
    }
  }
  source.start()
}

// One-shot-retrigger (amended 2026-07-03): no overlap -- each press cuts off whatever is
// already playing on this pad and restarts from the beginning.
function startOneShot(padId: PadId, pad: PadState): void {
  stopTrackedNode(padId)
  createAndStartNode(padId, pad, false)
}

function startTrackedNode(padId: PadId, pad: PadState): void {
  createAndStartNode(padId, pad, pad.playbackMode === 'loop')
}

/**
 * Lets other audio-producing modules (e.g. the playlist track player) tap into the same
 * per-channel volume/EQ/crossfader/limiter chain pads already use, without exposing the
 * whole channelChains map.
 */
export function getChannelVolumeInput(channel: 1 | 2): GainNode | null {
  return channelChains ? channelChains[channel].volume : null
}

export function initAudioEngine(): void {
  if (initialized) return
  initialized = true

  const ctx = getAudioContext()
  // Master limiter (amended 2026-07-04): both channels previously connected straight to
  // ctx.destination, which hard-clips (audible as harsh noise, not a soft/analog-style
  // saturation) the instant summed peaks exceed 0dBFS -- easy to hit once EQ boost and/or
  // multiple pads on one channel stack up. A shared compressor acts as a safety limiter
  // catching that before it becomes audible clipping.
  masterLimiter = ctx.createDynamicsCompressor()
  masterLimiter.threshold.value = -6
  masterLimiter.knee.value = 6
  masterLimiter.ratio.value = 12
  masterLimiter.attack.value = 0.003
  masterLimiter.release.value = 0.15
  masterLimiter.connect(ctx.destination)

  channelChains = {
    1: buildChannelChain(ctx, masterLimiter),
    2: buildChannelChain(ctx, masterLimiter)
  }

  const initialPads = useAppStore.getState().pads
  padGainNodes = Object.fromEntries(
    ALL_PAD_IDS.map((padId) => {
      const gain = ctx.createGain()
      gain.gain.value = initialPads[padId].gainTrim
      gain.connect(channelChains![getPadChannel(padId)].volume)
      return [padId, gain]
    })
  ) as Record<PadId, GainNode>

  applyMixerParams(useAppStore.getState().mixer)

  useAppStore.subscribe((state, prevState) => {
    if (state.mixer !== prevState.mixer) {
      applyMixerParams(state.mixer)
    }

    for (const padId of ALL_PAD_IDS) {
      const pad = state.pads[padId]
      const prevPad = prevState.pads[padId]

      if (pad.gainTrim !== prevPad.gainTrim) {
        rampParam(padGainNodes![padId].gain, pad.gainTrim, ctx)
      }

      if (pad.playbackMode === 'one-shot-retrigger') {
        if (pad.pressed && !prevPad.pressed) {
          startOneShot(padId, pad)
        } else if (!pad.playing && prevPad.playing) {
          // Not a press: the pad was reset from outside (a preset was loaded over it). When
          // the sound simply reached its end this is a no-op, its node is already gone.
          stopTrackedNode(padId)
        }
      } else {
        if (pad.playing && !prevPad.playing) {
          startTrackedNode(padId, pad)
        } else if (!pad.playing && prevPad.playing) {
          stopTrackedNode(padId)
        }
      }
    }
  })
}
