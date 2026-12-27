import { describe, expect, it } from 'vitest'
import { useAppStore } from './appStore'
import { ALL_PAD_IDS } from '../../../shared/types/padId'
import type { PresetPadEntry } from '../../../shared/types/preset'

describe('appStore', () => {
  it('starts disconnected with no device name', () => {
    const state = useAppStore.getState()

    expect(state.midiConnection).toEqual({ status: 'disconnected', deviceName: null })
  })

  it('setMidiConnection updates status and device name', () => {
    useAppStore.getState().setMidiConnection('connected', 'DJControl Instinct')

    expect(useAppStore.getState().midiConnection).toEqual({
      status: 'connected',
      deviceName: 'DJControl Instinct'
    })
  })

  it('setMidiConnection back to disconnected clears the device name', () => {
    useAppStore.getState().setMidiConnection('connected', 'DJControl Instinct')
    useAppStore.getState().setMidiConnection('disconnected', null)

    expect(useAppStore.getState().midiConnection).toEqual({
      status: 'disconnected',
      deviceName: null
    })
  })

  it('initializes all pads to not pressed, no sample assigned', () => {
    const { pads } = useAppStore.getState()

    expect(Object.keys(pads).length).toBe(ALL_PAD_IDS.length)
    for (const padId of ALL_PAD_IDS) {
      expect(pads[padId]).toEqual({
        pressed: false,
        filePath: null,
        sampleName: null,
        playbackMode: 'toggle-play-stop',
        gainTrim: 1,
        playing: false
      })
    }
  })

  it('assignSample sets filePath and sampleName without affecting other pads', () => {
    useAppStore.getState().assignSample('deck1-sampler-1', '/music/kick.wav', 'kick')

    const { pads } = useAppStore.getState()
    expect(pads['deck1-sampler-1'].filePath).toBe('/music/kick.wav')
    expect(pads['deck1-sampler-1'].sampleName).toBe('kick')
    expect(pads['deck1-sampler-2'].filePath).toBeNull()
  })

  it('assignSample replaces a previous assignment on the same pad', () => {
    useAppStore.getState().assignSample('deck1-sampler-1', '/music/kick.wav', 'kick')
    useAppStore.getState().assignSample('deck1-sampler-1', '/music/snare.wav', 'snare')

    const pad = useAppStore.getState().pads['deck1-sampler-1']
    expect(pad.filePath).toBe('/music/snare.wav')
    expect(pad.sampleName).toBe('snare')
  })

  it('renamePad updates only sampleName, leaving filePath untouched', () => {
    useAppStore.getState().assignSample('deck1-sampler-1', '/music/kick.wav', 'kick')
    useAppStore.getState().renamePad('deck1-sampler-1', 'my kick')

    const pad = useAppStore.getState().pads['deck1-sampler-1']
    expect(pad.sampleName).toBe('my kick')
    expect(pad.filePath).toBe('/music/kick.wav')
  })

  it('padPressed marks the pad pressed without affecting others', () => {
    useAppStore.getState().padPressed('deck1-sampler-1')

    const { pads } = useAppStore.getState()
    expect(pads['deck1-sampler-1'].pressed).toBe(true)
    expect(pads['deck1-sampler-2'].pressed).toBe(false)
  })

  it('padReleased marks the pad not pressed', () => {
    useAppStore.getState().padPressed('deck1-loop-in')
    useAppStore.getState().padReleased('deck1-loop-in')

    expect(useAppStore.getState().pads['deck1-loop-in'].pressed).toBe(false)
  })

  it('padPressed/padReleased preserve an existing sample assignment', () => {
    useAppStore.getState().assignSample('deck1-loop-in', '/music/kick.wav', 'kick')
    useAppStore.getState().padPressed('deck1-loop-in')

    const pad = useAppStore.getState().pads['deck1-loop-in']
    expect(pad.pressed).toBe(true)
    expect(pad.filePath).toBe('/music/kick.wav')
    expect(pad.sampleName).toBe('kick')
  })

  it('setPlaybackMode updates only the given pad, preserving other fields', () => {
    useAppStore.getState().assignSample('deck1-sampler-1', '/music/kick.wav', 'kick')
    useAppStore.getState().setPlaybackMode('deck1-sampler-1', 'loop')

    const pad = useAppStore.getState().pads['deck1-sampler-1']
    expect(pad.playbackMode).toBe('loop')
    expect(pad.filePath).toBe('/music/kick.wav')
    expect(pad.sampleName).toBe('kick')
    expect(useAppStore.getState().pads['deck1-sampler-2'].playbackMode).toBe('toggle-play-stop')
  })

  it('setGainTrim updates only the given pad, preserving other fields', () => {
    useAppStore.getState().assignSample('deck1-sampler-1', '/music/kick.wav', 'kick')
    useAppStore.getState().setGainTrim('deck1-sampler-1', 0.5)

    const pad = useAppStore.getState().pads['deck1-sampler-1']
    expect(pad.gainTrim).toBe(0.5)
    expect(pad.filePath).toBe('/music/kick.wav')
    expect(pad.sampleName).toBe('kick')
    expect(useAppStore.getState().pads['deck1-sampler-2'].gainTrim).toBe(1)
  })

  it('padPressed on an unassigned pad never sets playing', () => {
    useAppStore.getState().padPressed('deck1-sampler-3')

    expect(useAppStore.getState().pads['deck1-sampler-3'].playing).toBe(false)
  })

  it('padPressed on a one-shot-retrigger pad sets playing true and stays true on repeated presses', () => {
    useAppStore.getState().assignSample('deck2-sampler-1', '/music/kick.wav', 'kick')
    useAppStore.getState().setPlaybackMode('deck2-sampler-1', 'one-shot-retrigger')

    useAppStore.getState().padPressed('deck2-sampler-1')
    expect(useAppStore.getState().pads['deck2-sampler-1'].playing).toBe(true)

    useAppStore.getState().padPressed('deck2-sampler-1')
    expect(useAppStore.getState().pads['deck2-sampler-1'].playing).toBe(true)
  })

  it('padPressed on a toggle-play-stop pad flips playing on each press', () => {
    useAppStore.getState().assignSample('deck2-sampler-2', '/music/kick.wav', 'kick')
    useAppStore.getState().setPlaybackMode('deck2-sampler-2', 'toggle-play-stop')

    useAppStore.getState().padPressed('deck2-sampler-2')
    expect(useAppStore.getState().pads['deck2-sampler-2'].playing).toBe(true)

    useAppStore.getState().padPressed('deck2-sampler-2')
    expect(useAppStore.getState().pads['deck2-sampler-2'].playing).toBe(false)

    useAppStore.getState().padPressed('deck2-sampler-2')
    expect(useAppStore.getState().pads['deck2-sampler-2'].playing).toBe(true)
  })

  it('padPressed on a loop pad flips playing (arm/disarm) on each press', () => {
    useAppStore.getState().assignSample('deck2-sampler-3', '/music/kick.wav', 'kick')
    useAppStore.getState().setPlaybackMode('deck2-sampler-3', 'loop')

    useAppStore.getState().padPressed('deck2-sampler-3')
    expect(useAppStore.getState().pads['deck2-sampler-3'].playing).toBe(true)

    useAppStore.getState().padPressed('deck2-sampler-3')
    expect(useAppStore.getState().pads['deck2-sampler-3'].playing).toBe(false)
  })

  it('padPlaybackEnded sets playing false without touching other fields', () => {
    useAppStore.getState().assignSample('deck1-sampler-4', '/music/kick.wav', 'kick')
    useAppStore.getState().padPressed('deck1-sampler-4')
    useAppStore.getState().padPlaybackEnded('deck1-sampler-4')

    const pad = useAppStore.getState().pads['deck1-sampler-4']
    expect(pad.playing).toBe(false)
    expect(pad.filePath).toBe('/music/kick.wav')
    expect(pad.sampleName).toBe('kick')
    expect(pad.playbackMode).toBe('toggle-play-stop')
    expect(pad.gainTrim).toBe(1)
  })

  it('padPlaybackEnded is idempotent when playing is already false', () => {
    useAppStore.getState().padPlaybackEnded('deck1-sampler-2')

    expect(useAppStore.getState().pads['deck1-sampler-2'].playing).toBe(false)
  })

  it('setChannelVolume updates only the given channel', () => {
    useAppStore.getState().setChannelVolume(1, 0.75)

    const { mixer } = useAppStore.getState()
    expect(mixer.channel1.volume).toBe(0.75)
    expect(mixer.channel2.volume).not.toBe(0.75)
  })

  it('setEq updates only the given channel and band', () => {
    useAppStore.getState().setEq(2, 'high', 0.9)

    const { mixer } = useAppStore.getState()
    expect(mixer.channel2.eqHigh).toBe(0.9)
    expect(mixer.channel1.eqHigh).not.toBe(0.9)
    expect(mixer.channel2.eqMid).not.toBe(0.9)
  })

  it('setCrossfader updates the crossfader value', () => {
    useAppStore.getState().setCrossfader(0.1)

    expect(useAppStore.getState().mixer.crossfader).toBe(0.1)
  })

  // The bank the controller powers up in, and the one the screen shows: the LED scheduler
  // lights the pads of the store's mode, so starting elsewhere lit pads nobody can see.
  it('starts both decks in the loop bank', () => {
    const state = useAppStore.getState()

    expect(state.deck1Mode).toBe('loop')
    expect(state.deck2Mode).toBe('loop')
  })

  it('setDeckMode updates only the given deck', () => {
    useAppStore.getState().setDeckMode(1, 'hotcue')

    expect(useAppStore.getState().deck1Mode).toBe('hotcue')
    expect(useAppStore.getState().deck2Mode).toBe('loop')
  })

  it('setDeckMode on deck 2 does not affect deck 1', () => {
    useAppStore.getState().setDeckMode(1, 'sampler')

    useAppStore.getState().setDeckMode(2, 'hotcue')

    expect(useAppStore.getState().deck2Mode).toBe('hotcue')
    expect(useAppStore.getState().deck1Mode).toBe('sampler')
  })

  it('setDeckMode does not touch pad or mixer state', () => {
    useAppStore.getState().assignSample('deck1-sampler-1', '/music/kick.wav', 'kick')
    useAppStore.getState().setChannelVolume(1, 0.3)

    useAppStore.getState().setDeckMode(1, 'effect')

    const state = useAppStore.getState()
    expect(state.pads['deck1-sampler-1'].filePath).toBe('/music/kick.wav')
    expect(state.mixer.channel1.volume).toBe(0.3)
  })

  it('each deck can independently be set to a different mode', () => {
    useAppStore.getState().setDeckMode(1, 'hotcue')
    useAppStore.getState().setDeckMode(2, 'effect')

    expect(useAppStore.getState().deck1Mode).toBe('hotcue')
    expect(useAppStore.getState().deck2Mode).toBe('effect')
  })

  it('cycleDeckMode advances loop -> effect -> sampler -> hotcue -> loop', () => {
    useAppStore.getState().setDeckMode(1, 'loop')

    useAppStore.getState().cycleDeckMode(1)
    expect(useAppStore.getState().deck1Mode).toBe('effect')

    useAppStore.getState().cycleDeckMode(1)
    expect(useAppStore.getState().deck1Mode).toBe('sampler')

    useAppStore.getState().cycleDeckMode(1)
    expect(useAppStore.getState().deck1Mode).toBe('hotcue')

    useAppStore.getState().cycleDeckMode(1)
    expect(useAppStore.getState().deck1Mode).toBe('loop')
  })

  it('cycleDeckMode only affects the given deck', () => {
    useAppStore.getState().setDeckMode(1, 'loop')
    useAppStore.getState().setDeckMode(2, 'hotcue')

    useAppStore.getState().cycleDeckMode(1)

    expect(useAppStore.getState().deck1Mode).toBe('effect')
    expect(useAppStore.getState().deck2Mode).toBe('hotcue')
  })

  it('turnDeckModeWheel direction 1 advances loop -> effect -> sampler -> hotcue -> loop', () => {
    useAppStore.getState().setDeckMode(2, 'loop')

    useAppStore.getState().turnDeckModeWheel(2, 1)
    expect(useAppStore.getState().deck2Mode).toBe('effect')

    useAppStore.getState().turnDeckModeWheel(2, 1)
    expect(useAppStore.getState().deck2Mode).toBe('sampler')

    useAppStore.getState().turnDeckModeWheel(2, 1)
    expect(useAppStore.getState().deck2Mode).toBe('hotcue')

    useAppStore.getState().turnDeckModeWheel(2, 1)
    expect(useAppStore.getState().deck2Mode).toBe('loop')
  })

  it('turnDeckModeWheel direction -1 steps backward through the same order', () => {
    useAppStore.getState().setDeckMode(2, 'loop')

    useAppStore.getState().turnDeckModeWheel(2, -1)

    expect(useAppStore.getState().deck2Mode).toBe('hotcue')
  })

  it('turnDeckModeWheel only affects the given deck', () => {
    useAppStore.getState().setDeckMode(1, 'sampler')
    useAppStore.getState().setDeckMode(2, 'loop')

    useAppStore.getState().turnDeckModeWheel(2, 1)

    expect(useAppStore.getState().deck2Mode).toBe('effect')
    expect(useAppStore.getState().deck1Mode).toBe('sampler')
  })

  it('loadPreset replaces every pad and the full mixer, resetting pressed/playing to false', () => {
    useAppStore.setState((state) => ({
      pads: {
        ...state.pads,
        'deck2-hotcue-1-clear': {
          ...state.pads['deck2-hotcue-1-clear'],
          playing: false,
          pressed: false
        }
      }
    }))
    useAppStore.getState().assignSample('deck2-hotcue-1-clear', '/music/kick.wav', 'kick')
    useAppStore.getState().setPlaybackMode('deck2-hotcue-1-clear', 'toggle-play-stop')
    useAppStore.getState().padPressed('deck2-hotcue-1-clear')
    expect(useAppStore.getState().pads['deck2-hotcue-1-clear'].playing).toBe(true)

    const presetPads = Object.fromEntries(
      ALL_PAD_IDS.map((padId) => [
        padId,
        {
          filePath: `/presets/${padId}.wav`,
          sampleName: padId,
          playbackMode: 'loop' as const,
          gainTrim: 0.42
        }
      ])
    ) as Record<(typeof ALL_PAD_IDS)[number], PresetPadEntry>
    const presetMixer = {
      channel1: { volume: 0.11, eqHigh: 0.2, eqMid: 0.3, eqLow: 0.4 },
      channel2: { volume: 0.55, eqHigh: 0.6, eqMid: 0.7, eqLow: 0.8 },
      crossfader: 0.9
    }

    useAppStore.getState().loadPreset(presetPads, presetMixer)

    const state = useAppStore.getState()
    expect(state.mixer).toEqual(presetMixer)
    for (const padId of ALL_PAD_IDS) {
      expect(state.pads[padId]).toEqual({
        filePath: `/presets/${padId}.wav`,
        sampleName: padId,
        playbackMode: 'loop',
        gainTrim: 0.42,
        pressed: false,
        playing: false
      })
    }
  })

  it('starts both channel queues empty, no focus/playing index, not playing', () => {
    const state = useAppStore.getState()

    expect(state.queue1).toEqual({
      tracks: [],
      focusIndex: null,
      playingIndex: null,
      playing: false,
      repeatMode: 'off',
      loadedPlaylistName: null
    })
    expect(state.queue2).toEqual({
      tracks: [],
      focusIndex: null,
      playingIndex: null,
      playing: false,
      repeatMode: 'off',
      loadedPlaylistName: null
    })
  })

  it('loadQueueTracks replaces a channel queue and resets focus/playing', () => {
    useAppStore.getState().setQueueFocus(1, 0)
    useAppStore.getState().togglePlayStop(1)

    useAppStore
      .getState()
      .loadQueueTracks(1, [{ filePath: '/music/a.mp3' }, { filePath: '/music/b.mp3' }])

    expect(useAppStore.getState().queue1).toMatchObject({
      tracks: [{ filePath: '/music/a.mp3' }, { filePath: '/music/b.mp3' }],
      focusIndex: null,
      playingIndex: null,
      playing: false,
      repeatMode: 'off',
      loadedPlaylistName: null
    })
  })

  it('loadQueueTracks on channel 1 does not affect channel 2', () => {
    useAppStore.getState().loadQueueTracks(2, [{ filePath: '/music/z.mp3' }])

    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/a.mp3' }])

    expect(useAppStore.getState().queue2.tracks).toMatchObject([{ filePath: '/music/z.mp3' }])
  })

  it('addQueueTrack appends to the end of a channel queue', () => {
    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/a.mp3' }])

    useAppStore.getState().addQueueTrack(1, '/music/b.mp3')

    expect(useAppStore.getState().queue1.tracks).toMatchObject([
      { filePath: '/music/a.mp3' },
      { filePath: '/music/b.mp3' }
    ])
  })

  it('removeQueueTrack removes the track at the given index', () => {
    useAppStore
      .getState()
      .loadQueueTracks(1, [
        { filePath: '/music/a.mp3' },
        { filePath: '/music/b.mp3' },
        { filePath: '/music/c.mp3' }
      ])

    useAppStore.getState().removeQueueTrack(1, 1)

    expect(useAppStore.getState().queue1.tracks).toMatchObject([
      { filePath: '/music/a.mp3' },
      { filePath: '/music/c.mp3' }
    ])
  })

  it('removeQueueTrack shifts focusIndex/playingIndex down when removing a track before them', () => {
    useAppStore
      .getState()
      .loadQueueTracks(1, [
        { filePath: '/music/a.mp3' },
        { filePath: '/music/b.mp3' },
        { filePath: '/music/c.mp3' }
      ])
    useAppStore.getState().setQueueFocus(1, 2)
    useAppStore.setState((state) => ({ queue1: { ...state.queue1, playingIndex: 2 } }))

    useAppStore.getState().removeQueueTrack(1, 0)

    expect(useAppStore.getState().queue1.focusIndex).toBe(1)
    expect(useAppStore.getState().queue1.playingIndex).toBe(1)
  })

  it('removeQueueTrack clears playingIndex/playing when removing the playing track', () => {
    useAppStore
      .getState()
      .loadQueueTracks(1, [{ filePath: '/music/a.mp3' }, { filePath: '/music/b.mp3' }])
    useAppStore.getState().setQueueFocus(1, 0)
    useAppStore.getState().togglePlayStop(1)

    useAppStore.getState().removeQueueTrack(1, 0)

    expect(useAppStore.getState().queue1.focusIndex).toBeNull()
    expect(useAppStore.getState().queue1.playingIndex).toBeNull()
    expect(useAppStore.getState().queue1.playing).toBe(false)
  })

  it('sortQueueTracks reorders tracks alphabetically by display name, ascending', () => {
    useAppStore
      .getState()
      .loadQueueTracks(1, [
        { filePath: '/music/charlie.mp3' },
        { filePath: '/music/alpha.mp3' },
        { filePath: '/music/bravo.mp3' }
      ])

    useAppStore.getState().sortQueueTracks(1, 'asc')

    expect(useAppStore.getState().queue1.tracks).toMatchObject([
      { filePath: '/music/alpha.mp3' },
      { filePath: '/music/bravo.mp3' },
      { filePath: '/music/charlie.mp3' }
    ])
  })

  it('sortQueueTracks reorders descending when asked', () => {
    useAppStore
      .getState()
      .loadQueueTracks(1, [{ filePath: '/music/alpha.mp3' }, { filePath: '/music/bravo.mp3' }])

    useAppStore.getState().sortQueueTracks(1, 'desc')

    expect(useAppStore.getState().queue1.tracks).toMatchObject([
      { filePath: '/music/bravo.mp3' },
      { filePath: '/music/alpha.mp3' }
    ])
  })

  it('sortQueueTracks keeps focus/playingIndex pointed at the same track after reordering', () => {
    useAppStore
      .getState()
      .loadQueueTracks(1, [{ filePath: '/music/charlie.mp3' }, { filePath: '/music/alpha.mp3' }])
    useAppStore.getState().setQueueFocus(1, 0)
    useAppStore.getState().togglePlayStop(1)

    useAppStore.getState().sortQueueTracks(1, 'asc')

    expect(useAppStore.getState().queue1.tracks).toMatchObject([
      { filePath: '/music/alpha.mp3' },
      { filePath: '/music/charlie.mp3' }
    ])
    expect(useAppStore.getState().queue1.focusIndex).toBe(1)
    expect(useAppStore.getState().queue1.playingIndex).toBe(1)
    expect(useAppStore.getState().queue1.playing).toBe(true)
  })

  it('sortQueueTracks only affects the given channel', () => {
    useAppStore
      .getState()
      .loadQueueTracks(2, [{ filePath: '/music/zeta.mp3' }, { filePath: '/music/alpha.mp3' }])

    useAppStore.getState().sortQueueTracks(1, 'asc')

    expect(useAppStore.getState().queue2.tracks).toMatchObject([
      { filePath: '/music/zeta.mp3' },
      { filePath: '/music/alpha.mp3' }
    ])
  })

  it('setQueueFocus sets which track has focus without touching playback', () => {
    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/a.mp3' }])
    useAppStore.getState().setQueueFocus(1, 0)
    useAppStore.getState().togglePlayStop(1)

    useAppStore.getState().setQueueFocus(1, 0)

    expect(useAppStore.getState().queue1.focusIndex).toBe(0)
    expect(useAppStore.getState().queue1.playing).toBe(true)
  })

  it('moveQueueFocus moves focus by the given delta, clamped to the track list bounds', () => {
    useAppStore
      .getState()
      .loadQueueTracks(1, [
        { filePath: '/music/a.mp3' },
        { filePath: '/music/b.mp3' },
        { filePath: '/music/c.mp3' }
      ])
    useAppStore.getState().setQueueFocus(1, 0)

    useAppStore.getState().moveQueueFocus(1, 1)
    expect(useAppStore.getState().queue1.focusIndex).toBe(1)

    useAppStore.getState().moveQueueFocus(1, 1)
    useAppStore.getState().moveQueueFocus(1, 1)
    expect(useAppStore.getState().queue1.focusIndex).toBe(2)

    useAppStore.getState().moveQueueFocus(1, -10)
    expect(useAppStore.getState().queue1.focusIndex).toBe(0)
  })

  it('moveQueueFocus does not move playback -- the playing track keeps playing while focus moves elsewhere', () => {
    useAppStore
      .getState()
      .loadQueueTracks(1, [{ filePath: '/music/a.mp3' }, { filePath: '/music/b.mp3' }])
    useAppStore.getState().setQueueFocus(1, 0)
    useAppStore.getState().togglePlayStop(1)

    useAppStore.getState().moveQueueFocus(1, 1)

    expect(useAppStore.getState().queue1.focusIndex).toBe(1)
    expect(useAppStore.getState().queue1.playingIndex).toBe(0)
    expect(useAppStore.getState().queue1.playing).toBe(true)
  })

  it('focusFirstQueueTrack focuses index 0 of a freshly loaded queue that has no focus yet', () => {
    useAppStore
      .getState()
      .loadQueueTracks(1, [{ filePath: '/music/a.mp3' }, { filePath: '/music/b.mp3' }])

    useAppStore.getState().focusFirstQueueTrack(1)

    expect(useAppStore.getState().queue1.focusIndex).toBe(0)
  })

  it('focusFirstQueueTrack does nothing on an empty queue', () => {
    useAppStore.getState().loadQueueTracks(1, [])

    useAppStore.getState().focusFirstQueueTrack(1)

    expect(useAppStore.getState().queue1.focusIndex).toBeNull()
  })

  it('focusFirstQueueTrack only affects the given channel', () => {
    useAppStore
      .getState()
      .loadQueueTracks(2, [{ filePath: '/music/x.mp3' }, { filePath: '/music/y.mp3' }])
    useAppStore.getState().setQueueFocus(2, 1)

    useAppStore.getState().focusFirstQueueTrack(1)

    expect(useAppStore.getState().queue2.focusIndex).toBe(1)
  })

  it('togglePlayStop on a fresh focus starts that track playing', () => {
    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/a.mp3' }])
    useAppStore.getState().setQueueFocus(1, 0)

    useAppStore.getState().togglePlayStop(1)

    expect(useAppStore.getState().queue1.playingIndex).toBe(0)
    expect(useAppStore.getState().queue1.playing).toBe(true)
  })

  it('togglePlayStop on the already-playing focused track pauses it (position preserved by trackPlayer)', () => {
    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/a.mp3' }])
    useAppStore.getState().setQueueFocus(1, 0)
    useAppStore.getState().togglePlayStop(1)

    useAppStore.getState().togglePlayStop(1)

    expect(useAppStore.getState().queue1.playingIndex).toBe(0)
    expect(useAppStore.getState().queue1.playing).toBe(false)
  })

  it('togglePlayStop resumes a paused track when toggled again with the same focus', () => {
    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/a.mp3' }])
    useAppStore.getState().setQueueFocus(1, 0)
    useAppStore.getState().togglePlayStop(1)
    useAppStore.getState().togglePlayStop(1)

    useAppStore.getState().togglePlayStop(1)

    expect(useAppStore.getState().queue1.playing).toBe(true)
  })

  it('togglePlayStop switches to a newly-focused different track, starting it fresh', () => {
    useAppStore
      .getState()
      .loadQueueTracks(1, [{ filePath: '/music/a.mp3' }, { filePath: '/music/b.mp3' }])
    useAppStore.getState().setQueueFocus(1, 0)
    useAppStore.getState().togglePlayStop(1)
    useAppStore.getState().moveQueueFocus(1, 1)

    useAppStore.getState().togglePlayStop(1)

    expect(useAppStore.getState().queue1.playingIndex).toBe(1)
    expect(useAppStore.getState().queue1.playing).toBe(true)
  })

  it('togglePlayStop does nothing when nothing is focused', () => {
    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/a.mp3' }])

    useAppStore.getState().togglePlayStop(1)

    expect(useAppStore.getState().queue1.playingIndex).toBeNull()
    expect(useAppStore.getState().queue1.playing).toBe(false)
  })

  it('togglePlayStop for one channel does not affect the other', () => {
    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/a.mp3' }])
    useAppStore.getState().setQueueFocus(1, 0)

    useAppStore.getState().togglePlayStop(1)

    expect(useAppStore.getState().queue2.playing).toBe(false)
  })

  it('queueTrackEnded advances playingIndex (and focus, since it was following) and keeps playing when a next track exists', () => {
    useAppStore
      .getState()
      .loadQueueTracks(1, [{ filePath: '/music/a.mp3' }, { filePath: '/music/b.mp3' }])
    useAppStore.getState().setQueueFocus(1, 0)
    useAppStore.getState().togglePlayStop(1)

    useAppStore.getState().queueTrackEnded(1)

    expect(useAppStore.getState().queue1.playingIndex).toBe(1)
    expect(useAppStore.getState().queue1.focusIndex).toBe(1)
    expect(useAppStore.getState().queue1.playing).toBe(true)
  })

  it('queueTrackEnded does not move focus if focus had already diverged from playback', () => {
    useAppStore
      .getState()
      .loadQueueTracks(1, [
        { filePath: '/music/a.mp3' },
        { filePath: '/music/b.mp3' },
        { filePath: '/music/c.mp3' }
      ])
    useAppStore.getState().setQueueFocus(1, 0)
    useAppStore.getState().togglePlayStop(1)
    useAppStore.getState().moveQueueFocus(1, 2)

    useAppStore.getState().queueTrackEnded(1)

    expect(useAppStore.getState().queue1.playingIndex).toBe(1)
    expect(useAppStore.getState().queue1.focusIndex).toBe(2)
  })

  it('queueTrackEnded stops playback at the end of the queue instead of wrapping', () => {
    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/a.mp3' }])
    useAppStore.getState().setQueueFocus(1, 0)
    useAppStore.getState().togglePlayStop(1)

    useAppStore.getState().queueTrackEnded(1)

    expect(useAppStore.getState().queue1.playingIndex).toBe(0)
    expect(useAppStore.getState().queue1.playing).toBe(false)
  })

  it('queueTrackEnded wraps to the first track when repeatMode is "queue"', () => {
    useAppStore
      .getState()
      .loadQueueTracks(1, [{ filePath: '/music/a.mp3' }, { filePath: '/music/b.mp3' }])
    useAppStore.setState((state) => ({ queue1: { ...state.queue1, repeatMode: 'queue' } }))
    useAppStore.getState().setQueueFocus(1, 1)
    useAppStore.getState().togglePlayStop(1)

    useAppStore.getState().queueTrackEnded(1)

    expect(useAppStore.getState().queue1.playingIndex).toBe(0)
    expect(useAppStore.getState().queue1.focusIndex).toBe(0)
    expect(useAppStore.getState().queue1.playing).toBe(true)
  })

  it('playQueueTrackAt sets focus, playingIndex and playing together for a valid index', () => {
    useAppStore
      .getState()
      .loadQueueTracks(1, [{ filePath: '/music/a.mp3' }, { filePath: '/music/b.mp3' }])

    useAppStore.getState().playQueueTrackAt(1, 1)

    expect(useAppStore.getState().queue1.focusIndex).toBe(1)
    expect(useAppStore.getState().queue1.playingIndex).toBe(1)
    expect(useAppStore.getState().queue1.playing).toBe(true)
  })

  it('playQueueTrackAt does nothing for an out-of-range index', () => {
    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/a.mp3' }])

    useAppStore.getState().playQueueTrackAt(1, 5)

    expect(useAppStore.getState().queue1.playingIndex).toBeNull()
    expect(useAppStore.getState().queue1.playing).toBe(false)
  })

  it('skipQueueTrack moves to and plays the next track relative to what is currently playing', () => {
    useAppStore
      .getState()
      .loadQueueTracks(1, [
        { filePath: '/music/a.mp3' },
        { filePath: '/music/b.mp3' },
        { filePath: '/music/c.mp3' }
      ])
    useAppStore.getState().playQueueTrackAt(1, 0)

    useAppStore.getState().skipQueueTrack(1, 1)

    expect(useAppStore.getState().queue1.playingIndex).toBe(1)
    expect(useAppStore.getState().queue1.focusIndex).toBe(1)
    expect(useAppStore.getState().queue1.playing).toBe(true)
  })

  it('skipQueueTrack falls back to the focused track when nothing is playing yet', () => {
    useAppStore
      .getState()
      .loadQueueTracks(1, [{ filePath: '/music/a.mp3' }, { filePath: '/music/b.mp3' }])
    useAppStore.getState().setQueueFocus(1, 1)

    useAppStore.getState().skipQueueTrack(1, -1)

    expect(useAppStore.getState().queue1.playingIndex).toBe(0)
  })

  it('skipQueueTrack does not wrap past the end of the queue', () => {
    useAppStore
      .getState()
      .loadQueueTracks(1, [{ filePath: '/music/a.mp3' }, { filePath: '/music/b.mp3' }])
    useAppStore.getState().playQueueTrackAt(1, 1)

    useAppStore.getState().skipQueueTrack(1, 1)

    expect(useAppStore.getState().queue1.playingIndex).toBe(1)
  })

  it('skipQueueTrack does not wrap past the start of the queue', () => {
    useAppStore
      .getState()
      .loadQueueTracks(1, [{ filePath: '/music/a.mp3' }, { filePath: '/music/b.mp3' }])
    useAppStore.getState().playQueueTrackAt(1, 0)

    useAppStore.getState().skipQueueTrack(1, -1)

    expect(useAppStore.getState().queue1.playingIndex).toBe(0)
  })

  it('skipQueueTrack on one channel does not affect the other', () => {
    useAppStore.getState().loadQueueTracks(2, [{ filePath: '/music/z.mp3' }])
    useAppStore.getState().loadQueueTracks(1, [{ filePath: '/music/a.mp3' }])

    useAppStore.getState().skipQueueTrack(1, 1)

    expect(useAppStore.getState().queue2.playingIndex).toBeNull()
  })

  it('reorderQueueTrack moves a track and keeps focus/playing following it by identity', () => {
    useAppStore
      .getState()
      .loadQueueTracks(1, [
        { filePath: '/music/a.mp3' },
        { filePath: '/music/b.mp3' },
        { filePath: '/music/c.mp3' }
      ])
    useAppStore.getState().playQueueTrackAt(1, 0) // playing/focused on a.mp3

    useAppStore.getState().reorderQueueTrack(1, 0, 2)

    expect(useAppStore.getState().queue1.tracks).toMatchObject([
      { filePath: '/music/b.mp3' },
      { filePath: '/music/c.mp3' },
      { filePath: '/music/a.mp3' }
    ])
    expect(useAppStore.getState().queue1.playingIndex).toBe(2)
    expect(useAppStore.getState().queue1.focusIndex).toBe(2)
  })

  it('reorderQueueTrack does nothing for an out-of-range or no-op move', () => {
    useAppStore
      .getState()
      .loadQueueTracks(1, [{ filePath: '/music/a.mp3' }, { filePath: '/music/b.mp3' }])

    useAppStore.getState().reorderQueueTrack(1, 0, 0)
    useAppStore.getState().reorderQueueTrack(1, 0, 5)

    expect(useAppStore.getState().queue1.tracks).toMatchObject([
      { filePath: '/music/a.mp3' },
      { filePath: '/music/b.mp3' }
    ])
  })

  it('cycleRepeatMode cycles off -> queue -> track -> off', () => {
    useAppStore.setState((state) => ({ queue1: { ...state.queue1, repeatMode: 'off' } }))
    expect(useAppStore.getState().queue1.repeatMode).toBe('off')

    useAppStore.getState().cycleRepeatMode(1)
    expect(useAppStore.getState().queue1.repeatMode).toBe('queue')

    useAppStore.getState().cycleRepeatMode(1)
    expect(useAppStore.getState().queue1.repeatMode).toBe('track')

    useAppStore.getState().cycleRepeatMode(1)
    expect(useAppStore.getState().queue1.repeatMode).toBe('off')
  })

  it('cycleRepeatMode on one channel does not affect the other', () => {
    useAppStore.getState().cycleRepeatMode(1)

    expect(useAppStore.getState().queue2.repeatMode).toBe('off')
  })

  it('setTrackDuration records a duration keyed by file path, without affecting other paths', () => {
    useAppStore.getState().setTrackDuration('/music/a.mp3', 123.4)

    expect(useAppStore.getState().trackDurations['/music/a.mp3']).toBe(123.4)
    expect(useAppStore.getState().trackDurations['/music/b.mp3']).toBeUndefined()
  })

  it('setTrackPosition records a playback position keyed by file path, without affecting other paths', () => {
    useAppStore.getState().setTrackPosition('/music/a.mp3', 12.3)

    expect(useAppStore.getState().trackPositions['/music/a.mp3']).toBe(12.3)
    expect(useAppStore.getState().trackPositions['/music/b.mp3']).toBeUndefined()
  })
})
