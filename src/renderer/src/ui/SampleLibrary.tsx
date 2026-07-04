import { useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, FolderOpen, Search } from 'lucide-react'
import type { ImportedFile } from '../../../shared/types/importedFile'
import { Button } from '../components/ui/button'
import { cn } from '../lib/utils'

type SortKey = 'name' | 'importedAt'
type SortDirection = 'asc' | 'desc'

interface SampleLibraryProps {
  onFileClick: (filePath: string) => void
}

export default function SampleLibrary({ onFileClick }: SampleLibraryProps): React.JSX.Element {
  const [files, setFiles] = useState<ImportedFile[]>([])
  const [search, setSearch] = useState('')
  const [sortKey, setSortKey] = useState<SortKey>('importedAt')
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc')

  useEffect(() => {
    window.api.getImportedFiles().then(setFiles)
  }, [])

  const handleImport = async (): Promise<void> => {
    const selected = await window.api.showOpenAudioFileDialog()
    if (selected.length === 0) {
      return
    }
    const updated = await window.api.addImportedFiles(selected)
    setFiles(updated)
  }

  const toggleSort = (key: SortKey): void => {
    if (key === sortKey) {
      setSortDirection((direction) => (direction === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortKey(key)
      setSortDirection('asc')
    }
  }

  const visibleFiles = useMemo(() => {
    const query = search.trim().toLowerCase()
    const filtered = query
      ? files.filter(
          (file) =>
            file.name.toLowerCase().includes(query) || file.path.toLowerCase().includes(query)
        )
      : files

    const sorted = [...filtered].sort((a, b) => {
      const comparison = a[sortKey].localeCompare(b[sortKey])
      return sortDirection === 'asc' ? comparison : -comparison
    })
    return sorted
  }, [files, search, sortKey, sortDirection])

  const sortIcon = (key: SortKey): React.JSX.Element | null => {
    if (sortKey !== key) return null
    return sortDirection === 'asc' ? (
      <ArrowUp className="inline size-3" />
    ) : (
      <ArrowDown className="inline size-3" />
    )
  }

  return (
    <div className="sample-library w-full rounded-lg border border-white/10 bg-background-soft p-3 text-text">
      <div className="mb-2 flex items-center gap-2">
        <Button type="button" onClick={() => void handleImport()}>
          <FolderOpen />
          Import
        </Button>
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-text-muted" />
          <input
            type="text"
            role="textbox"
            aria-label="Search imported files"
            placeholder="Search imported files…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="w-full rounded-md border border-white/15 bg-transparent py-1.5 pr-2 pl-8 text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
          />
        </div>
      </div>

      <table className="w-full text-left text-sm">
        <thead>
          <tr className="text-xs text-text-muted">
            <th
              role="columnheader"
              aria-label="Name"
              className="cursor-pointer px-2 py-1 select-none"
              onClick={() => toggleSort('name')}
            >
              Name {sortIcon('name')}
            </th>
            <th
              role="columnheader"
              aria-label="Imported"
              className="cursor-pointer px-2 py-1 select-none"
              onClick={() => toggleSort('importedAt')}
            >
              Imported {sortIcon('importedAt')}
            </th>
          </tr>
        </thead>
        <tbody>
          {visibleFiles.map((file) => (
            <tr
              key={file.path}
              data-testid={`imported-file-row-${file.path}`}
              draggable
              onDragStart={(event) => event.dataTransfer.setData('text/plain', file.path)}
              onClick={() => onFileClick(file.path)}
              className={cn('cursor-pointer rounded-md hover:bg-white/10')}
            >
              <td className="px-2 py-1.5">{file.name}</td>
              <td className="px-2 py-1.5 text-text-muted">
                {new Date(file.importedAt).toLocaleString()}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
