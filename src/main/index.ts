import {
  app,
  shell,
  BrowserWindow,
  ipcMain,
  session,
  dialog,
  screen,
  protocol,
  safeStorage,
  type IpcMainInvokeEvent
} from 'electron'
import { join } from 'path'
import { promises as fs } from 'fs'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import type { Preset } from '../shared/types/preset'
import { readPreset, writePreset, listPresets, deletePreset, renamePreset } from './presetStore'
import type { Playlist } from '../shared/types/playlist'
import {
  readPlaylist,
  writePlaylist,
  listPlaylists,
  deletePlaylist,
  renamePlaylist,
  setPlaylistTrackNote,
  setPlaylistTrackPlayed,
  clearPlaylistPlayed
} from './playlistStore'
import { fileWorkSettled, hasPendingFileWork } from './jsonFile'
import { findMissingFiles, readTrackDurations } from './trackMetadata'
import type { SoundcheckSettings, Vote } from '../shared/types/soundcheck'
import type { AudienceDisplayState } from '../shared/types/audience'
import { readTargetSettings, writeTargetSettings } from './targetSettings'
import { readAmbientSettings, writeAmbientSettings } from './ambientSettings'
import { listVotes, writeVote } from './voteStore'
import { normalizeSettings, readSettings, writeSettings } from './soundcheckSettings'
import { MeterService, type NativeMeter } from './meterService'
import { LightsService } from './lightsService'
import { WebVoteService } from './webVote/webVoteService'
import { createSessionVault } from './webVote/sessionVault'
import type { WebVoteSignIn } from '../shared/types/webVote'
import { AUDIO_EXTENSIONS } from '../shared/audioFormats'
import { VISUAL_EXTENSIONS } from '../shared/visualFormats'
import { MEDIA_SCHEME } from '../shared/mediaUrl'
import { handleMediaRequest } from './mediaProtocol'

// The scheme decks play their tracks from, and the audience screen its backgrounds (see
// mediaProtocol.ts), needs two privileges, and a scheme's privileges are fixed when the app
// starts: this has to run before the ready event.
// Only what is needed is granted; each was checked by removing it (Electron 39):
// - corsEnabled: a deck's <audio> element fetches its file with CORS, which is the condition
//   for its sound to enter the Web Audio mixer. Without the privilege such a fetch is refused.
// - supportFetchAPI: the page asks the protocol why a file failed, with fetch().
protocol.registerSchemesAsPrivileged([
  { scheme: MEDIA_SCHEME, privileges: { corsEnabled: true, supportFetchAPI: true } }
])

// Everything the app saves (presets, playlists, votes, settings) lives under userData. This
// lets a run use another folder: the end-to-end tests point it at a temporary directory so
// they never read or write the real data (see e2e/app.spec.ts). It has to happen before
// anything asks for the path, hence at module load and not in whenReady.
const userDataOverride = process.env.BBF_USER_DATA_DIR
if (userDataOverride) {
  app.setPath('userData', userDataOverride)
}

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

function targetSettingsPath(): string {
  return join(app.getPath('userData'), 'target-settings.json')
}

function ambientSettingsPath(): string {
  return join(app.getPath('userData'), 'ambient-settings.json')
}

// The web vote: its settings in one file, its session in another, encrypted by the system's
// keychain (see webVote/sessionVault.ts). Made on first use, like the lights.
let webVoteService: WebVoteService | null = null
function webVote(): WebVoteService {
  webVoteService ??= new WebVoteService({
    settingsPath: join(app.getPath('userData'), 'web-vote-settings.json'),
    vault: createSessionVault(join(app.getPath('userData'), 'web-vote-session.bin'), safeStorage),
    notify: (snapshot) => sendToMainWindow('webVote:snapshot', snapshot)
  })
  return webVoteService
}

/**
 * Whether a request comes from the operator window's own page. The audience window runs the
 * same code and has no business with the admin's session, and a page shown in a frame (the
 * lights) is somebody else's: neither is answered.
 */
function fromOperatorWindow(event: IpcMainInvokeEvent): boolean {
  return (
    mainWindow !== null &&
    !mainWindow.isDestroyed() &&
    event.sender === mainWindow.webContents &&
    event.senderFrame === event.sender.mainFrame
  )
}

function lightsSettingsPath(): string {
  return join(app.getPath('userData'), 'lights-settings.json')
}

// Made on first use: the path under userData is only final once the app is ready.
let lightsService: LightsService | null = null
function lights(): LightsService {
  lightsService ??= new LightsService(lightsSettingsPath())
  return lightsService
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
      level: (report) => sendToMainWindow('soundcheck:level', report),
      fastLevel: (dbfs) => sendToMainWindow('soundcheck:fastLevel', dbfs),
      status: (status) => sendToMainWindow('soundcheck:status', status)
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
// inaccessible path) are allowed to reject the IPC call cleanly: the renderer reports them to
// the user. No sandboxing beyond that, per this app's single-user desktop threat model.
//
// This reads a whole file into memory and copies it to the page: right for a pad's sample,
// which is short and decoded whole anyway. A deck's track is not read this way: it is
// streamed, see mediaProtocol.ts.
async function readFileBytes(filePath: string): Promise<ArrayBuffer> {
  const nodeBuffer = await fs.readFile(filePath)
  // Buffer may be a view into a larger pooled ArrayBuffer -- slice to get exactly this
  // file's bytes as a standalone, structured-clone-safe ArrayBuffer.
  return nodeBuffer.buffer.slice(
    nodeBuffer.byteOffset,
    nodeBuffer.byteOffset + nodeBuffer.byteLength
  )
}

async function showOpenAudioFileDialog(window: BrowserWindow): Promise<string[]> {
  const result = await dialog.showOpenDialog(window, {
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Audio', extensions: AUDIO_EXTENSIONS }]
  })
  return result.canceled ? [] : result.filePaths
}

async function showOpenVisualFileDialog(window: BrowserWindow): Promise<string[]> {
  const result = await dialog.showOpenDialog(window, {
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Pictures and videos', extensions: VISUAL_EXTENSIONS }]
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

// The meter keeps reporting from its own thread while the window is being torn down. Sending
// to a destroyed webContents throws, and an exception in the main process is not something a
// level readout should be able to cause.
function sendToMainWindow(channel: string, payload: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
    mainWindow.webContents.send(channel, payload)
  }
}
let voteDisplayState: AudienceDisplayState = { phase: 'ready', labels: [] }

const isVoteDisplayOpen = (): boolean =>
  voteDisplayWindow !== null && !voteDisplayWindow.isDestroyed()

// The operator window shows whether the audience window is there (its header button). Only
// this process knows: the window can be closed from its own title bar or with Escape.
function tellVoteDisplayOpen(): void {
  sendToMainWindow('voteDisplay:openChanged', isVoteDisplayOpen())
}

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
    title: 'Audience screen',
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
    if (voteDisplayWindow === window) {
      voteDisplayWindow = null
      tellVoteDisplayOpen()
    }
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
  tellVoteDisplayOpen()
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
  protocol.handle(MEDIA_SCHEME, handleMediaRequest)

  // Set app user model id for windows (same id as electron-builder.yml's appId)
  electronApp.setAppUserModelId('com.johanbzh.bbfsoundlights')

  // Default open or close DevTools by F12 in development
  // and ignore CommandOrControl + R in production.
  // see https://github.com/alex8088/electron-toolkit/tree/master/packages/utils
  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  ipcMain.handle('app:getVersion', () => app.getVersion())
  ipcMain.handle('fs:readFileBytes', (_event, filePath: string) => readFileBytes(filePath))
  ipcMain.handle('fs:findMissingFiles', (_event, filePaths: string[]) =>
    findMissingFiles(filePaths)
  )
  ipcMain.handle('audio:getTrackDurations', (_event, filePaths: string[]) =>
    readTrackDurations(filePaths)
  )
  ipcMain.handle('dialog:showOpenAudioFileDialog', (event) => {
    const window = BrowserWindow.fromWebContents(event.sender) ?? mainWindow
    return window ? showOpenAudioFileDialog(window) : Promise.resolve([])
  })
  ipcMain.handle('dialog:showOpenVisualFileDialog', (event) => {
    const window = BrowserWindow.fromWebContents(event.sender) ?? mainWindow
    return window ? showOpenVisualFileDialog(window) : Promise.resolve([])
  })
  ipcMain.handle('preset:write', (_event, name: string, preset: Preset) =>
    writePreset(presetsDir(), name, preset)
  )
  ipcMain.handle('preset:read', (_event, name: string) => readPreset(presetsDir(), name))
  ipcMain.handle('preset:list', () => listPresets(presetsDir()))
  ipcMain.handle('preset:delete', (_event, name: string) => deletePreset(presetsDir(), name))
  ipcMain.handle('preset:rename', (_event, from: string, to: string, overwrite?: boolean) =>
    renamePreset(presetsDir(), from, to, overwrite)
  )
  ipcMain.handle('playlist:write', (_event, name: string, playlist: Playlist) =>
    writePlaylist(playlistsDir(), name, playlist)
  )
  ipcMain.handle('playlist:read', (_event, name: string) => readPlaylist(playlistsDir(), name))
  ipcMain.handle('playlist:list', () => listPlaylists(playlistsDir()))
  ipcMain.handle('playlist:delete', (_event, name: string) => deletePlaylist(playlistsDir(), name))
  ipcMain.handle('playlist:rename', (_event, from: string, to: string, overwrite?: boolean) =>
    renamePlaylist(playlistsDir(), from, to, overwrite)
  )
  ipcMain.handle('playlist:setTrackNote', (_event, name: string, trackId: string, note: string) =>
    setPlaylistTrackNote(playlistsDir(), name, trackId, note)
  )
  ipcMain.handle(
    'playlist:setTrackPlayed',
    (_event, name: string, trackId: string, played: boolean) =>
      setPlaylistTrackPlayed(playlistsDir(), name, trackId, played === true)
  )
  ipcMain.handle('playlist:clearPlayed', (_event, name: string) =>
    clearPlaylistPlayed(playlistsDir(), name)
  )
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
  ipcMain.handle('voteDisplay:isOpen', () => isVoteDisplayOpen())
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
  ipcMain.handle('target:getSettings', () => readTargetSettings(targetSettingsPath()))
  ipcMain.handle('target:setSettings', (_event, settings: unknown) =>
    writeTargetSettings(targetSettingsPath(), settings)
  )
  ipcMain.handle('ambient:getSettings', () => readAmbientSettings(ambientSettingsPath()))
  ipcMain.handle('ambient:setSettings', (_event, settings: unknown) =>
    writeAmbientSettings(ambientSettingsPath(), settings)
  )
  ipcMain.handle('voteDisplay:update', (_event, state: AudienceDisplayState) => {
    voteDisplayState = state
    if (voteDisplayWindow && !voteDisplayWindow.isDestroyed()) {
      voteDisplayWindow.webContents.send('voteDisplay:state', state)
    }
  })
  ipcMain.handle('voteDisplay:getState', () => voteDisplayState)
  ipcMain.handle('lights:getSettings', () => lights().getSettings())
  ipcMain.handle('lights:setSettings', (_event, changes: unknown) => lights().setSettings(changes))
  ipcMain.handle('lights:getStatus', () => lights().status())

  // The web vote. Behind these is the admin's session: they answer the operator window and
  // nothing else (see fromOperatorWindow).
  const forOperator =
    <Args extends unknown[], Result>(handler: (...args: Args) => Result) =>
    (event: IpcMainInvokeEvent, ...args: Args): Result => {
      if (!fromOperatorWindow(event)) throw new Error('Not allowed from this window')
      return handler(...args)
    }
  ipcMain.handle(
    'webVote:getSnapshot',
    forOperator(() => webVote().getSnapshot())
  )
  ipcMain.handle(
    'webVote:keychain',
    forOperator(() => webVote().keychain())
  )
  ipcMain.handle(
    'webVote:signIn',
    forOperator((input: WebVoteSignIn) => webVote().signIn(input))
  )
  ipcMain.handle(
    'webVote:signOut',
    forOperator(() => webVote().signOut())
  )
  ipcMain.handle(
    'webVote:request',
    forOperator((method: unknown, path: unknown, body: unknown) =>
      webVote().request(method, path, body)
    )
  )
  ipcMain.handle(
    'webVote:roomQr',
    forOperator(() => webVote().roomQr())
  )
  ipcMain.handle(
    'webVote:refresh',
    forOperator(() => webVote().refresh())
  )
  ipcMain.handle(
    'webVote:setHeight',
    forOperator((height: unknown) => webVote().setHeight(height))
  )

  createWindow()
  void startMeterService()

  app.on('activate', function () {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

// will-quit fires once every window is closed. A note typed just before closing is sent to
// this process while the window goes away, so its write can still be queued or half done at
// this point. Exiting now would drop it (the write itself is atomic, so the file would keep
// its previous content, but the edit would be lost). So the first will-quit is cancelled,
// the pending file work is awaited, and quit is requested again.
let quitAfterFileWork = false
app.on('will-quit', (event) => {
  meterService?.dispose()
  lightsService?.dispose()
  webVoteService?.dispose()
  if (quitAfterFileWork || !hasPendingFileWork()) return
  event.preventDefault()
  quitAfterFileWork = true
  void fileWorkSettled().finally(() => app.quit())
})

// An exception nobody caught must not take the show down with it, and Electron's default for
// the main process is a blocking error dialog. Log it and keep running: every IPC handler
// already reports its own failure to the renderer through its rejected promise.
process.on('uncaughtException', (error) => {
  console.error('uncaught exception in the main process:', error)
})
process.on('unhandledRejection', (reason) => {
  console.error('unhandled rejection in the main process:', reason)
})

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and require them here.
