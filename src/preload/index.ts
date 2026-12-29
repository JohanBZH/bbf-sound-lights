import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'
import type { AppApi } from '../shared/types/ipc'

// Wraps ipcRenderer.on so the renderer never sees the IpcRendererEvent (which would leak
// Electron internals past the boundary) and can unsubscribe with the returned function.
function subscribe<T>(channel: string, listener: (payload: T) => void): () => void {
  const handler = (_event: Electron.IpcRendererEvent, payload: T): void => listener(payload)
  ipcRenderer.on(channel, handler)
  return () => {
    ipcRenderer.removeListener(channel, handler)
  }
}

// Custom APIs for renderer
const api: AppApi = {
  getVersion: () => ipcRenderer.invoke('app:getVersion'),
  readFileBytes: (filePath) => ipcRenderer.invoke('fs:readFileBytes', filePath),
  findMissingFiles: (filePaths) => ipcRenderer.invoke('fs:findMissingFiles', filePaths),
  getTrackDurations: (filePaths) => ipcRenderer.invoke('audio:getTrackDurations', filePaths),
  showOpenAudioFileDialog: () => ipcRenderer.invoke('dialog:showOpenAudioFileDialog'),
  showOpenVisualFileDialog: () => ipcRenderer.invoke('dialog:showOpenVisualFileDialog'),
  writePreset: (name, preset) => ipcRenderer.invoke('preset:write', name, preset),
  readPreset: (name) => ipcRenderer.invoke('preset:read', name),
  listPresets: () => ipcRenderer.invoke('preset:list'),
  deletePreset: (name) => ipcRenderer.invoke('preset:delete', name),
  renamePreset: (from, to, overwrite) => ipcRenderer.invoke('preset:rename', from, to, overwrite),
  writePlaylist: (name, playlist) => ipcRenderer.invoke('playlist:write', name, playlist),
  readPlaylist: (name) => ipcRenderer.invoke('playlist:read', name),
  listPlaylists: () => ipcRenderer.invoke('playlist:list'),
  deletePlaylist: (name) => ipcRenderer.invoke('playlist:delete', name),
  renamePlaylist: (from, to, overwrite) =>
    ipcRenderer.invoke('playlist:rename', from, to, overwrite),
  setPlaylistTrackNote: (name, trackId, note) =>
    ipcRenderer.invoke('playlist:setTrackNote', name, trackId, note),
  setPlaylistTrackPlayed: (name, trackId, played) =>
    ipcRenderer.invoke('playlist:setTrackPlayed', name, trackId, played),
  clearPlaylistPlayed: (name) => ipcRenderer.invoke('playlist:clearPlayed', name),
  // Synchronous, renderer/preload-side call (not an IPC round trip) -- webUtils.getPathForFile
  // is the modern replacement for the deprecated File.path property, needed to resolve a
  // real filesystem path from a File object dropped in from the OS in a contextIsolated
  // renderer.
  getPathForFile: (file) => webUtils.getPathForFile(file),
  listVotes: () => ipcRenderer.invoke('vote:list'),
  writeVote: (vote) => ipcRenderer.invoke('vote:write', vote),
  getSoundcheckSettings: () => ipcRenderer.invoke('soundcheck:getSettings'),
  setSoundcheckSettings: (settings) => ipcRenderer.invoke('soundcheck:setSettings', settings),
  getMeterStatus: () => ipcRenderer.invoke('soundcheck:getStatus'),
  startTake: () => ipcRenderer.invoke('soundcheck:startTake'),
  stopTake: () => ipcRenderer.invoke('soundcheck:stopTake'),
  onSoundcheckLevel: (listener) => subscribe('soundcheck:level', listener),
  onSoundcheckFastLevel: (listener) => subscribe('soundcheck:fastLevel', listener),
  getTargetSettings: () => ipcRenderer.invoke('target:getSettings'),
  setTargetSettings: (settings) => ipcRenderer.invoke('target:setSettings', settings),
  onSoundcheckStatus: (listener) => subscribe('soundcheck:status', listener),
  getAmbientSettings: () => ipcRenderer.invoke('ambient:getSettings'),
  setAmbientSettings: (settings) => ipcRenderer.invoke('ambient:setSettings', settings),
  openVoteDisplay: () => ipcRenderer.invoke('voteDisplay:open'),
  closeVoteDisplay: () => ipcRenderer.invoke('voteDisplay:close'),
  isVoteDisplayOpen: () => ipcRenderer.invoke('voteDisplay:isOpen'),
  onVoteDisplayOpen: (listener) => subscribe('voteDisplay:openChanged', listener),
  toggleVoteDisplayFrameless: () => ipcRenderer.invoke('voteDisplay:toggleFrameless'),
  updateVoteDisplay: (state) => ipcRenderer.invoke('voteDisplay:update', state),
  getVoteDisplayState: () => ipcRenderer.invoke('voteDisplay:getState'),
  onVoteDisplayState: (listener) => subscribe('voteDisplay:state', listener),
  getLightsSettings: () => ipcRenderer.invoke('lights:getSettings'),
  setLightsSettings: (changes) => ipcRenderer.invoke('lights:setSettings', changes),
  getLightsStatus: () => ipcRenderer.invoke('lights:getStatus'),
  getWebVoteSnapshot: () => ipcRenderer.invoke('webVote:getSnapshot'),
  onWebVoteSnapshot: (listener) => subscribe('webVote:snapshot', listener),
  getWebVoteKeychain: () => ipcRenderer.invoke('webVote:keychain'),
  webVoteSignIn: (input) => ipcRenderer.invoke('webVote:signIn', input),
  webVoteSignOut: () => ipcRenderer.invoke('webVote:signOut'),
  webVoteRequest: (method, path, body) => ipcRenderer.invoke('webVote:request', method, path, body),
  getWebVoteRoomQr: () => ipcRenderer.invoke('webVote:roomQr'),
  refreshWebVote: () => ipcRenderer.invoke('webVote:refresh'),
  setWebVoteHeight: (height) => ipcRenderer.invoke('webVote:setHeight', height)
}

// Use `contextBridge` APIs to expose Electron APIs to
// renderer only if context isolation is enabled, otherwise
// just add to the DOM global.
if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI)
    contextBridge.exposeInMainWorld('api', api)
  } catch (error) {
    console.error(error)
  }
} else {
  // @ts-ignore (define in dts)
  window.electron = electronAPI
  // @ts-ignore (define in dts)
  window.api = api
}
