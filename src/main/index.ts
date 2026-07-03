import { app, shell, BrowserWindow, ipcMain, session } from 'electron'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'

// AD-7 (amended 2026-07-03): also grant 'midiSysex'. Empirically, this Electron/Chromium
// version gates ALL Web MIDI access -- not just sysex use -- behind the 'midiSysex' permission
// check: navigator.requestMIDIAccess() called with no options (sysex defaults to false) still
// only ever triggers a 'midiSysex' permission check, never a plain 'midi' one. Denying
// 'midiSysex' breaks basic MIDI I/O entirely. This hardware still never sends sysex bytes --
// granting the permission is a platform gate requirement, not a functional capability we use.
// Electron requires BOTH the request and check handlers registered for Web MIDI to work at all
// -- the request handler alone is not sufficient (verified 2026-07-03).
function isGrantedMidiPermission(permission: string): boolean {
  return permission === 'midi' || permission === 'midiSysex'
}

function registerMidiPermissionHandlers(): void {
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(isGrantedMidiPermission(permission))
  })

  session.defaultSession.setPermissionCheckHandler((_webContents, permission) => {
    return isGrantedMidiPermission(permission)
  })
}

function createWindow(): void {
  // Create the browser window.
  const mainWindow = new BrowserWindow({
    width: 900,
    height: 670,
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

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(() => {
  registerMidiPermissionHandlers()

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

  createWindow()

  app.on('activate', function () {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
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
