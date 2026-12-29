import type { Preset } from './preset'
import type { Playlist } from './playlist'
import type { LevelReport, MeterStatus, SoundcheckSettings, TakeResult, Vote } from './soundcheck'
import type { TargetSettings } from './target'
import type { AmbientSettings } from './ambient'
import type { AudienceDisplayState } from './audience'
import type { LightLinkStatus, LightsSettings } from './lights'
import type {
  WebVoteAnswer,
  WebVoteKeychain,
  WebVoteMethod,
  WebVoteSettings,
  WebVoteSignIn,
  WebVoteSignInResult,
  WebVoteSnapshot
} from './webVote'

export interface AppApi {
  getVersion(): Promise<string>
  readFileBytes(filePath: string): Promise<ArrayBuffer>
  // The subset of the given paths that cannot be read right now (moved, deleted, unplugged).
  findMissingFiles(filePaths: string[]): Promise<string[]>
  // Durations in seconds keyed by file path; unreadable files are absent from the result.
  getTrackDurations(filePaths: string[]): Promise<Record<string, number>>
  showOpenAudioFileDialog(): Promise<string[]>
  // Pictures and videos for the audience screen's ambient background.
  showOpenVisualFileDialog(): Promise<string[]>
  // Presets and playlists. Every call rejects with a message meant for the user when it
  // fails (invalid name, damaged file, name already taken).
  writePreset(name: string, preset: Preset): Promise<void>
  // Always a complete preset: gaps in an old or hand-edited file are filled with defaults.
  readPreset(name: string): Promise<Preset | null>
  listPresets(): Promise<string[]>
  deletePreset(name: string): Promise<void>
  renamePreset(from: string, to: string, overwrite?: boolean): Promise<void>
  // Replaces the whole saved playlist (the Save button).
  writePlaylist(name: string, playlist: Playlist): Promise<void>
  // Every track comes back with an id.
  readPlaylist(name: string): Promise<Playlist | null>
  listPlaylists(): Promise<string[]>
  deletePlaylist(name: string): Promise<void>
  renamePlaylist(from: string, to: string, overwrite?: boolean): Promise<void>
  // The one automatic edit, applied to the saved file as a patch. It changes that note and
  // nothing else, and does nothing if the playlist (or the track) is no longer saved.
  setPlaylistTrackNote(name: string, trackId: string, note: string): Promise<void>
  // The "played" marks of a show, saved the same way: one tick, or all of them cleared.
  setPlaylistTrackPlayed(name: string, trackId: string, played: boolean): Promise<void>
  clearPlaylistPlayed(name: string): Promise<void>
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
  // The level of the last 300 ms in dBFS, ten times per second while the meter runs; null
  // until the meter has 300 ms of sound.
  onSoundcheckFastLevel(listener: (dbfs: number | null) => void): () => void
  onSoundcheckStatus(listener: (status: MeterStatus) => void): () => void
  // "Cible". Reading never fails (defaults); writing returns the settings as saved, brought
  // back inside their limits.
  getTargetSettings(): Promise<TargetSettings>
  setTargetSettings(settings: TargetSettings): Promise<TargetSettings>
  // "Ambiance": same contract as the target's settings.
  getAmbientSettings(): Promise<AmbientSettings>
  setAmbientSettings(settings: AmbientSettings): Promise<AmbientSettings>
  // Audience display window, opened by the operator and fed the latest screen to show: the
  // vote's, the target's or an ambient background (the "vote" in these names dates from when
  // it only showed votes).
  openVoteDisplay(): Promise<void>
  closeVoteDisplay(): Promise<void>
  // Whether the audience window exists, for the operator window: asked once, then told at
  // each opening and closing (the window can also be closed from its own title bar).
  isVoteDisplayOpen(): Promise<boolean>
  onVoteDisplayOpen(listener: (open: boolean) => void): () => void
  toggleVoteDisplayFrameless(): Promise<void>
  updateVoteDisplay(state: AudienceDisplayState): Promise<void>
  getVoteDisplayState(): Promise<AudienceDisplayState>
  onVoteDisplayState(listener: (state: AudienceDisplayState) => void): () => void
  // Lights: the address of the WLED device. Same contract as the target's settings; what is
  // not an address is saved as none.
  getLightsSettings(): Promise<LightsSettings>
  // Changes the fields given and keeps the others; returns the settings as saved.
  setLightsSettings(changes: Partial<LightsSettings>): Promise<LightsSettings>
  // Asks the device whether it is there, now. null: no address has been entered. Never
  // rejects because the device is away: that is an answer, with its reason.
  getLightsStatus(): Promise<LightLinkStatus | null>
  // The web vote, a service on a server. The main process holds the session and makes the
  // requests; the page gets the picture of things (asked once, then told at each change)
  // and asks for admin actions by their path. Answered to the operator window only.
  getWebVoteSnapshot(): Promise<WebVoteSnapshot>
  onWebVoteSnapshot(listener: (snapshot: WebVoteSnapshot) => void): () => void
  // Whether a session can be kept between two runs, and by what: it needs the system's
  // keychain. Asked by the sign-in form only, because answering consults the keychain.
  getWebVoteKeychain(): Promise<WebVoteKeychain>
  webVoteSignIn(input: WebVoteSignIn): Promise<WebVoteSignInResult>
  webVoteSignOut(): Promise<void>
  // null: not signed in, not an admin route, or the service did not answer.
  webVoteRequest(method: WebVoteMethod, path: string, body?: unknown): Promise<WebVoteAnswer | null>
  // The QR code of the open room as a `data:` address, or null.
  getWebVoteRoomQr(): Promise<string | null>
  refreshWebVote(): Promise<void>
  setWebVoteHeight(height: number): Promise<WebVoteSettings>
}
