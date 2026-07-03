import { ElectronAPI } from '@electron-toolkit/preload'
import type { AppApi } from '../shared/types/ipc'

declare global {
  interface Window {
    electron: ElectronAPI
    api: AppApi
  }
}
