import type { ImportedFile } from './importedFile'
import type { Preset } from './preset'
import type { Playlist } from './playlist'
import type {
  LevelReport,
  MeterStatus,
  SoundcheckSettings,
  TakeResult,
  Vote,
  VoteDisplayState
} from './soundcheck'

export interface DirEntry {
  name: string
  path: string
  isDirectory: boolean
}

export interface AppApi {
  getVersion(): Promise<string>
  getHomeDirectory(): Promise<string>
  listDirectory(dirPath?: string): Promise<DirEntry[]>
  readFileBytes(filePath: string): Promise<ArrayBuffer>
  // Durations in seconds keyed by file path; unreadable files are absent from the result.
  getTrackDurations(filePaths: string[]): Promise<Record<string, number>>
  showOpenAudioFileDialog(): Promise<string[]>
  getImportedFiles(): Promise<ImportedFile[]>
  addImportedFiles(filePaths: string[]): Promise<ImportedFile[]>
  removeImportedFiles(filePaths: string[]): Promise<ImportedFile[]>
  clearImportedFiles(): Promise<void>
  writePreset(name: string, preset: Preset): Promise<void>
  readPreset(name: string): Promise<Preset | null>
  listPresets(): Promise<string[]>
  deletePreset(name: string): Promise<void>
  writePlaylist(name: string, playlist: Playlist): Promise<void>
  readPlaylist(name: string): Promise<Playlist | null>
  listPlaylists(): Promise<string[]>
  deletePlaylist(name: string): Promise<void>
  getPathForFile(file: File): string
  listVotes(): Promise<Vote[]>
  writeVote(vote: Vote): Promise<void>
  getSoundcheckSettings(): Promise<SoundcheckSettings>
  setSoundcheckSettings(settings: SoundcheckSettings): Promise<SoundcheckSettings>
  getMeterStatus(): Promise<MeterStatus | null>
  startTake(): Promise<void>
  stopTake(): Promise<TakeResult>
  // Push channels from main (2 Hz levels, status changes). Each returns its unsubscribe.
  onSoundcheckLevel(listener: (report: LevelReport) => void): () => void
  onSoundcheckStatus(listener: (status: MeterStatus) => void): () => void
  // Audience display window: opened by the operator on New vote, fed the latest phase.
  openVoteDisplay(): Promise<void>
  closeVoteDisplay(): Promise<void>
  toggleVoteDisplayFrameless(): Promise<void>
  updateVoteDisplay(state: VoteDisplayState): Promise<void>
  getVoteDisplayState(): Promise<VoteDisplayState>
  onVoteDisplayState(listener: (state: VoteDisplayState) => void): () => void
}
