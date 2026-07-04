import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'
import type { AppApi } from '../shared/types/ipc'

// Custom APIs for renderer
const api: AppApi = {
  getVersion: () => ipcRenderer.invoke('app:getVersion'),
  getHomeDirectory: () => ipcRenderer.invoke('fs:getHomeDirectory'),
  listDirectory: (dirPath) => ipcRenderer.invoke('fs:listDirectory', dirPath),
  readFileBytes: (filePath) => ipcRenderer.invoke('fs:readFileBytes', filePath),
  showOpenAudioFileDialog: () => ipcRenderer.invoke('dialog:showOpenAudioFileDialog'),
  getImportedFiles: () => ipcRenderer.invoke('library:getImportedFiles'),
  addImportedFiles: (filePaths) => ipcRenderer.invoke('library:addImportedFiles', filePaths),
  writePreset: (name, preset) => ipcRenderer.invoke('preset:write', name, preset),
  readPreset: (name) => ipcRenderer.invoke('preset:read', name),
  listPresets: () => ipcRenderer.invoke('preset:list'),
  deletePreset: (name) => ipcRenderer.invoke('preset:delete', name)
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
