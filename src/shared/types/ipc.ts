import type { ImportedFile } from './importedFile'
import type { Preset } from './preset'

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
  showOpenAudioFileDialog(): Promise<string[]>
  getImportedFiles(): Promise<ImportedFile[]>
  addImportedFiles(filePaths: string[]): Promise<ImportedFile[]>
  writePreset(name: string, preset: Preset): Promise<void>
  readPreset(name: string): Promise<Preset | null>
  listPresets(): Promise<string[]>
  deletePreset(name: string): Promise<void>
}
