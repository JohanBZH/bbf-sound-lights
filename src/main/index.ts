import { app, shell, BrowserWindow, ipcMain, session, dialog, screen } from 'electron'
import { join, basename } from 'path'
import { promises as fs } from 'fs'
import { homedir } from 'os'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import type { DirEntry } from '../shared/types/ipc'
import type { ImportedFile } from '../shared/types/importedFile'
import type { Preset } from '../shared/types/preset'
import { readPreset, writePreset, listPresets, deletePreset } from './presetStore'
import type { Playlist } from '../shared/types/playlist'
import { readPlaylist, writePlaylist, listPlaylists, deletePlaylist } from './playlistStore'
import { readTrackDurations } from './trackMetadata'
import type { SoundcheckSettings, Vote, VoteDisplayState } from '../shared/types/soundcheck'
import { listVotes, writeVote } from './voteStore'
import { normalizeSettings, readSettings, writeSettings } from './soundcheckSettings'
import { MeterService, type NativeMeter } from './meterService'

const AUDIO_EXTENSIONS = ['wav', 'mp3', 'flac', 'ogg']

function presetsDir(): string {
  return join(app.getPath('userData'), 'presets')
}

function playlistsDir(): string {
  return join(app.getPath('userData'), 'playlists')
}

function votesDir(): string {
  return join(app.getPath('userData'), 'votes')
}

function soundcheckSettingsPath(): string {
  return join(app.getPath('userData'), 'soundcheck-settings.json')
}

// NFR8: the native addon is optional at runtime. A missing or broken binary (not built yet,
// wrong platform) must leave every other feature working, so it is loaded lazily and any
// failure is reported through the meter status instead of crashing the main process.
async function loadNativeMeter(): Promise<{ native: NativeMeter | null; error: string | null }> {
  try {
    const native = await import('audio-addon')
    return { native, error: null }
  } catch (error) {
    console.error('audio-addon failed to load:', error)
    return { native: null, error: `native audio addon failed to load: ${String(error)}` }
  }
}

let meterService: MeterService | null = null
let soundcheckSettings: SoundcheckSettings | null = null

async function startMeterService(): Promise<void> {
  soundcheckSettings = await readSettings(soundcheckSettingsPath())
  const { native, error } = await loadNativeMeter()
  meterService = new MeterService(
    native,
    {
      level: (report) => mainWindow?.webContents.send('soundcheck:level', report),
      status: (status) => mainWindow?.webContents.send('soundcheck:status', status)
    },
    soundcheckSettings.device,
    error
  )
  meterService.start()
}

async function updateSoundcheckSettings(raw: unknown): Promise<SoundcheckSettings> {
  const settings = normalizeSettings(raw)
  await writeSettings(soundcheckSettingsPath(), settings)
  // Re-applying the device even when unchanged is deliberate: choosing USB again is how the
  // operator asks for a re-detection after plugging the mic in during a fallback.
  meterService?.setPreferred(settings.device)
  soundcheckSettings = settings
  return settings
}

// AD-1: main process is the only thing that touches the filesystem. Errors (missing/
// inaccessible path) are allowed to reject the IPC call cleanly -- no special sandboxing
// beyond that, per this app's single-user desktop threat model (see Story 1.5 Dev Notes).
async function listDirectory(dirPath?: string): Promise<DirEntry[]> {
  const targetPath = dirPath ?? homedir()
  const dirents = await fs.readdir(targetPath, { withFileTypes: true })
  return dirents.map((dirent) => ({
    name: dirent.name,
    path: join(targetPath, dirent.name),
    isDirectory: dirent.isDirectory()
  }))
}

async function readFileBytes(filePath: string): Promise<ArrayBuffer> {
  const nodeBuffer = await fs.readFile(filePath)
  // Buffer may be a view into a larger pooled ArrayBuffer -- slice to get exactly this
  // file's bytes as a standalone, structured-clone-safe ArrayBuffer.
  return nodeBuffer.buffer.slice(
    nodeBuffer.byteOffset,
    nodeBuffer.byteOffset + nodeBuffer.byteLength
  )
}

// Sample import library: a flat JSON file under userData, main-process-owned (same
// persistence pattern already locked for presets, AD-6) -- no SQL needed for a list this
// small; sorting/filtering happens client-side in the renderer.
function importedFilesPath(): string {
  return join(app.getPath('userData'), 'imported-files.json')
}

async function readImportedFiles(): Promise<ImportedFile[]> {
  try {
    const raw = await fs.readFile(importedFilesPath(), 'utf-8')
    return JSON.parse(raw) as ImportedFile[]
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return []
    }
    throw error
  }
}

async function addImportedFiles(filePaths: string[]): Promise<ImportedFile[]> {
  const existing = await readImportedFiles()
  const existingPaths = new Set(existing.map((file) => file.path))
  const additions: ImportedFile[] = filePaths
    .filter((filePath) => !existingPaths.has(filePath))
    .map((filePath) => ({
      path: filePath,
      name: basename(filePath),
      importedAt: new Date().toISOString()
    }))

  const updated = [...existing, ...additions]
  await fs.mkdir(app.getPath('userData'), { recursive: true })
  await fs.writeFile(importedFilesPath(), JSON.stringify(updated, null, 2), 'utf-8')
  return updated
}

async function removeImportedFiles(filePaths: string[]): Promise<ImportedFile[]> {
  const existing = await readImportedFiles()
  const removalSet = new Set(filePaths)
  const updated = existing.filter((file) => !removalSet.has(file.path))
  await fs.mkdir(app.getPath('userData'), { recursive: true })
  await fs.writeFile(importedFilesPath(), JSON.stringify(updated, null, 2), 'utf-8')
  return updated
}

async function clearImportedFiles(): Promise<void> {
  await fs.mkdir(app.getPath('userData'), { recursive: true })
  await fs.writeFile(importedFilesPath(), JSON.stringify([], null, 2), 'utf-8')
}

async function showOpenAudioFileDialog(window: BrowserWindow): Promise<string[]> {
  const result = await dialog.showOpenDialog(window, {
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Audio', extensions: AUDIO_EXTENSIONS }]
  })
  return result.canceled ? [] : result.filePaths
}

// AD-7 (amended 2026-07-03): also grant 'midiSysex'. Empirically, this Electron/Chromium
// version gates ALL Web MIDI access -- not just sysex use -- behind the 'midiSysex' permission
// check: navigator.requestMIDIAccess() called with no options (sysex defaults to false) still
// only ever triggers a 'midiSysex' permission check, never a plain 'midi' one. Denying
// 'midiSysex' breaks basic MIDI I/O entirely. This hardware still never sends sysex bytes --
// granting the permission is a platform gate requirement, not a functional capability we use.
// Electron requires BOTH the request and check handlers registered for Web MIDI to work at all
// -- the request handler alone is not sufficient (verified 2026-07-03).
// AD-7 (amended 2026-10-19): also grant 'media', for getUserMedia on the mic-to-channel-B path
// (FR25). Level measurement does not need it: it captures natively, outside Chromium.
function isGrantedPermission(permission: string): boolean {
  return permission === 'midi' || permission === 'midiSysex' || permission === 'media'
}

function registerPermissionHandlers(): void {
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(isGrantedPermission(permission))
  })

  session.defaultSession.setPermissionCheckHandler((_webContents, permission) => {
    return isGrantedPermission(permission)
  })
}

let mainWindow: BrowserWindow | null = null
let voteDisplayWindow: BrowserWindow | null = null
let voteDisplayState: VoteDisplayState = { phase: 'ready', labels: [] }

// Put the audience display in a normal framed, movable and resizable window on another screen
// than the main window's display. Double-clicking its content toggles fullscreen (frameless);
// leaving fullscreen restores the framed window.
function createVoteDisplayWindow(): void {
  if (voteDisplayWindow && !voteDisplayWindow.isDestroyed()) {
    if (voteDisplayWindow.isMinimized()) voteDisplayWindow.restore()
    voteDisplayWindow.show()
    return
  }

  const displays = screen.getAllDisplays()
  const mainDisplay = mainWindow
    ? screen.getDisplayMatching(mainWindow.getBounds())
    : screen.getPrimaryDisplay()
  const otherDisplay = displays.find((display) => display.id !== mainDisplay.id)
  const targetDisplay = otherDisplay ?? mainDisplay
  const workArea = targetDisplay.workArea
  const width = Math.min(Math.round(workArea.width * 0.8), 1600)
  const height = Math.min(Math.round(workArea.height * 0.8), 900)

  const window = new BrowserWindow({
    x: Math.round(workArea.x + (workArea.width - width) / 2),
    y: Math.round(workArea.y + (workArea.height - height) / 2),
    width,
    height,
    frame: true,
    resizable: true,
    movable: true,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#000000',
    title: 'Vote display',
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  window.once('ready-to-show', () => {
    if (window.isDestroyed()) return
    window.show()
  })
  window.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'Escape') {
      event.preventDefault()
      window.close()
    }
  })
  window.on('closed', () => {
    if (voteDisplayWindow === window) voteDisplayWindow = null
  })
  window.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    const url = new URL(process.env['ELECTRON_RENDERER_URL'])
    url.searchParams.set('display', 'vote')
    window.loadURL(url.toString())
  } else {
    window.loadFile(join(__dirname, '../renderer/index.html'), { query: { display: 'vote' } })
  }

  voteDisplayWindow = window
}

function createWindow(): void {
  // Create the browser window.
  const window = new BrowserWindow({
    width: 1920,
    height: 1080,
    show: false,
    autoHideMenuBar: true,
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      // AD-1 requires contextIsolation + no nodeIntegration (verified by e2e/app.spec.ts).
      // sandbox is explicitly false: a sandboxed preload's require() can only resolve
      // Electron/Node builtins, not npm packages -- our preload requires the
      // @electron-toolkit/preload npm package, which fails to load under sandbox:true
      // ("module not found: @electron-toolkit/preload"), which in turn leaves window.electron
      // unset and crashes the renderer. Reproduced and root-caused 2026-07-03.
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  window.on('ready-to-show', () => {
    // Maximized, not `fullscreen: true` -- fills the screen while keeping the OS window
    // chrome (title bar/borders), unlike true fullscreen which hides them.
    window.maximize()
    window.show()
  })

  window.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  window.on('closed', () => {
    if (mainWindow === window) mainWindow = null
    // The audience display only makes sense alongside the operator window.
    if (voteDisplayWindow && !voteDisplayWindow.isDestroyed()) voteDisplayWindow.close()
  })

  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    window.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    window.loadFile(join(__dirname, '../renderer/index.html'))
  }

  mainWindow = window
}

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(() => {
  registerPermissionHandlers()

  // Set app user model id for windows
  electronApp.setAppUserModelId('com.electron')

  // Default open or close DevTools by F12 in development
  // and ignore CommandOrControl + R in production.
  // see https://github.com/alex8088/electron-toolkit/tree/master/packages/utils
  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  // IPC test
  ipcMain.on('ping', () => console.log('pong'))

  ipcMain.handle('app:getVersion', () => app.getVersion())
  ipcMain.handle('fs:getHomeDirectory', () => homedir())
  ipcMain.handle('fs:listDirectory', (_event, dirPath?: string) => listDirectory(dirPath))
  ipcMain.handle('fs:readFileBytes', (_event, filePath: string) => readFileBytes(filePath))
  ipcMain.handle('audio:getTrackDurations', (_event, filePaths: string[]) =>
    readTrackDurations(filePaths)
  )
  ipcMain.handle('library:getImportedFiles', () => readImportedFiles())
  ipcMain.handle('library:addImportedFiles', (_event, filePaths: string[]) =>
    addImportedFiles(filePaths)
  )
  ipcMain.handle('library:removeImportedFiles', (_event, filePaths: string[]) =>
    removeImportedFiles(filePaths)
  )
  ipcMain.handle('library:clearImportedFiles', () => clearImportedFiles())
  ipcMain.handle('dialog:showOpenAudioFileDialog', (event) => {
    const window = BrowserWindow.fromWebContents(event.sender) ?? mainWindow
    return window ? showOpenAudioFileDialog(window) : Promise.resolve([])
  })
  ipcMain.handle('preset:write', (_event, name: string, preset: Preset) =>
    writePreset(presetsDir(), name, preset)
  )
  ipcMain.handle('preset:read', (_event, name: string) => readPreset(presetsDir(), name))
  ipcMain.handle('preset:list', () => listPresets(presetsDir()))
  ipcMain.handle('preset:delete', (_event, name: string) => deletePreset(presetsDir(), name))
  ipcMain.handle('playlist:write', (_event, name: string, playlist: Playlist) =>
    writePlaylist(playlistsDir(), name, playlist)
  )
  ipcMain.handle('playlist:read', (_event, name: string) => readPlaylist(playlistsDir(), name))
  ipcMain.handle('playlist:list', () => listPlaylists(playlistsDir()))
  ipcMain.handle('playlist:delete', (_event, name: string) => deletePlaylist(playlistsDir(), name))
  ipcMain.handle('vote:list', () => listVotes(votesDir()))
  ipcMain.handle('vote:write', (_event, vote: Vote) => writeVote(votesDir(), vote))
  ipcMain.handle('soundcheck:getSettings', async () => {
    return soundcheckSettings ?? readSettings(soundcheckSettingsPath())
  })
  ipcMain.handle('soundcheck:setSettings', (_event, settings: unknown) =>
    updateSoundcheckSettings(settings)
  )
  ipcMain.handle('soundcheck:getStatus', () => meterService?.getStatus() ?? null)
  ipcMain.handle('soundcheck:startTake', () => {
    if (!meterService) throw new Error('the level meter is not running')
    meterService.startTake()
  })
  ipcMain.handle(
    'soundcheck:stopTake',
    () => meterService?.stopTake() ?? { maxDbfs: null, durationMs: 0, clipped: false, device: null }
  )
  ipcMain.handle('voteDisplay:open', () => createVoteDisplayWindow())
  ipcMain.handle('voteDisplay:close', () => {
    if (voteDisplayWindow && !voteDisplayWindow.isDestroyed()) voteDisplayWindow.close()
  })
  ipcMain.handle('voteDisplay:toggleFrameless', () => {
    const window = voteDisplayWindow
    if (!window || window.isDestroyed()) return
    if (window.isFullScreen()) {
      window.setFullScreen(false)
      window.setResizable(true)
      window.setMovable(true)
    } else {
      window.setFullScreen(true)
    }
  })
  ipcMain.handle('voteDisplay:update', (_event, state: VoteDisplayState) => {
    voteDisplayState = state
    if (voteDisplayWindow && !voteDisplayWindow.isDestroyed()) {
      voteDisplayWindow.webContents.send('voteDisplay:state', state)
    }
  })
  ipcMain.handle('voteDisplay:getState', () => voteDisplayState)

  createWindow()
  void startMeterService()

  app.on('activate', function () {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('will-quit', () => {
  meterService?.dispose()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and require them here.
