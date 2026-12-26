import { useAppStore } from '../store/appStore'
import { retainSamples } from './sampleCache'

/** Frees the decoded audio of every file no pad points at any more. */
export function releaseUnusedSamples(): void {
  const filePaths: string[] = []
  for (const pad of Object.values(useAppStore.getState().pads)) {
    if (pad.filePath !== null) filePaths.push(pad.filePath)
  }
  retainSamples(filePaths)
}
