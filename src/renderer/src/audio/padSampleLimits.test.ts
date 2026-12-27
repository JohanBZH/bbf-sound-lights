import { describe, expect, it } from 'vitest'
import {
  PAD_SAMPLE_MAX_SECONDS,
  PAD_SAMPLE_WARN_SECONDS,
  decodedAudioBytes,
  describeLength,
  formatBytes
} from './padSampleLimits'

describe('decodedAudioBytes', () => {
  it('is seconds x sample rate x channels x 4 bytes, whatever the file weighs on disk', () => {
    expect(decodedAudioBytes(1, 48000)).toBe(384_000)
    expect(decodedAudioBytes(1, 44100, 1)).toBe(176_400)
  })

  it('makes a 4-minute stereo track 88 MB and a 3-hour one 3.9 GB', () => {
    expect(formatBytes(decodedAudioBytes(4 * 60, 48000))).toBe('88 MB')
    expect(formatBytes(decodedAudioBytes(3 * 3600, 48000))).toBe('3.9 GB')
  })
})

describe('formatBytes', () => {
  it('uses whole megabytes, then gigabytes with one decimal', () => {
    expect(formatBytes(10)).toBe('1 MB')
    expect(formatBytes(230 * 1024 * 1024)).toBe('230 MB')
    expect(formatBytes(1536 * 1024 * 1024)).toBe('1.5 GB')
  })
})

describe('describeLength', () => {
  it('reads as minutes and seconds under an hour, hours and minutes from an hour up', () => {
    expect(describeLength(252)).toBe('4:12')
    expect(describeLength(PAD_SAMPLE_MAX_SECONDS)).toBe('10:00')
    expect(describeLength(3 * 3600 + 2 * 60 + 10)).toBe('3 h 02 min')
  })
})

describe('thresholds', () => {
  it('warn before refusing', () => {
    expect(PAD_SAMPLE_WARN_SECONDS).toBeLessThan(PAD_SAMPLE_MAX_SECONDS)
  })
})
