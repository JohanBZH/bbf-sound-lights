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
}
