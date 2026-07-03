import { useEffect, useState } from 'react'
import Versions from './components/Versions'
import electronLogo from './assets/electron.svg'
import { initMidiConnection } from './midi/connection'
import { useAppStore } from './store/appStore'

function App(): React.JSX.Element {
  const ipcHandle = (): void => window.electron.ipcRenderer.send('ping')
  const [appVersion, setAppVersion] = useState<string | null>(null)
  const midiConnection = useAppStore((state) => state.midiConnection)

  useEffect(() => {
    window.api.getVersion().then(setAppVersion)
    initMidiConnection()
  }, [])

  return (
    <>
      <img alt="logo" className="logo" src={electronLogo} />
      <div className="creator">Powered by electron-vite</div>
      <div className="text">
        Build an Electron app with <span className="react">React</span>
        &nbsp;and <span className="ts">TypeScript</span>
      </div>
      <p className="tip">
        Please try pressing <code>F12</code> to open the devTool
      </p>
      <div className="actions">
        <div className="action">
          <a href="https://electron-vite.org/" target="_blank" rel="noreferrer">
            Documentation
          </a>
        </div>
        <div className="action">
          <a target="_blank" rel="noreferrer" onClick={ipcHandle}>
            Send IPC
          </a>
        </div>
      </div>
      <Versions></Versions>
      <p className="app-version" data-testid="app-version">
        Sampler v{appVersion ?? '…'}
      </p>
      <p className="midi-status" data-testid="midi-status">
        {midiConnection.status === 'connected'
          ? `Connected: ${midiConnection.deviceName}`
          : 'Not Connected'}
      </p>
    </>
  )
}

export default App
