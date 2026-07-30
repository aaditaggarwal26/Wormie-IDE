import { useMemo, useState } from 'react'
import { CaseSensitive, FileSearch, Regex, Replace, Search } from 'lucide-react'
import type { SearchResult, WorkspaceSnapshot } from '@shared/contracts'
import { reloadCleanDocumentsFromDisk } from '@/store/workbench'
import { fileGlyph } from './fileIcons'
import './SearchPanel.css'

type SearchPanelProps = {
  workspace: WorkspaceSnapshot | null
  busy: boolean
  results: SearchResult[]
  onSearch: (query: string) => void
  onOpenFile: (filePath: string, line: number) => void
}

type ResultGroup = {
  path: string
  relativePath: string
  matches: SearchResult[]
}

function groupResults(results: SearchResult[]): ResultGroup[] {
  const groups = new Map<string, ResultGroup>()
  for (const result of results) {
    const group = groups.get(result.path)
    if (group) group.matches.push(result)
    else groups.set(result.path, { path: result.path, relativePath: result.relativePath, matches: [result] })
  }
  return [...groups.values()]
}

export function SearchPanel({ workspace, busy, results, onSearch, onOpenFile }: SearchPanelProps): React.JSX.Element {
  const [query, setQuery] = useState('')
  const [replacement, setReplacement] = useState('')
  const [caseSensitive, setCaseSensitive] = useState(false)
  const [isRegex, setIsRegex] = useState(false)
  const [searched, setSearched] = useState(false)
  const [replacing, setReplacing] = useState(false)
  const [replaceSummary, setReplaceSummary] = useState<string | null>(null)
  const [replaceError, setReplaceError] = useState<string | null>(null)

  const groups = useMemo(() => groupResults(results), [results])

  const runSearch = () => {
    if (!query.trim()) return
    setSearched(true)
    setReplaceSummary(null)
    setReplaceError(null)
    onSearch(query)
  }

  const runReplace = async () => {
    if (!workspace || !query.trim() || replacing) return
    const confirmed = window.confirm(
      `Replace every ${isRegex ? 'regex ' : ''}match of "${query}" with "${replacement}" across ${workspace.name}? Files are rewritten on disk.`
    )
    if (!confirmed) return
    setReplacing(true)
    setReplaceSummary(null)
    setReplaceError(null)
    try {
      const result = await window.desktop.replaceInWorkspace({ query, replacement, caseSensitive, isRegex })
      await reloadCleanDocumentsFromDisk()
      setReplaceSummary(`Replaced ${result.replacedCount} in ${result.fileCount} ${result.fileCount === 1 ? 'file' : 'files'}`)
      setSearched(true)
      onSearch(query)
    } catch (error) {
      setReplaceError(error instanceof Error ? error.message : String(error))
    } finally {
      setReplacing(false)
    }
  }

  return (
    <aside className="side-panel search-panel">
      <div className="panel-heading"><span>Search</span><FileSearch size={15} /></div>
      <form
        className="search-form"
        onSubmit={(event) => {
          event.preventDefault()
          runSearch()
        }}
      >
        <Search size={14} />
        <input
          disabled={!workspace}
          onChange={(event) => {
            setQuery(event.target.value)
            setSearched(false)
          }}
          placeholder={workspace ? 'Search project files' : 'Open a workspace first'}
          value={query}
        />
        <kbd>Enter</kbd>
      </form>

      <div className="replace-row">
        <div className="replace-field">
          <Replace size={14} />
          <input
            disabled={!workspace}
            onChange={(event) => setReplacement(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                void runReplace()
              }
            }}
            placeholder="Replace with"
            value={replacement}
          />
        </div>
        <button
          aria-pressed={caseSensitive}
          className="replace-toggle"
          disabled={!workspace}
          onClick={() => setCaseSensitive((value) => !value)}
          title="Match case (applies to replace)"
          type="button"
        >
          <CaseSensitive size={14} />
        </button>
        <button
          aria-pressed={isRegex}
          className="replace-toggle"
          disabled={!workspace}
          onClick={() => setIsRegex((value) => !value)}
          title="Regular expression (applies to replace)"
          type="button"
        >
          <Regex size={13} />
        </button>
        <button
          className="replace-run"
          disabled={!workspace || !query.trim() || replacing}
          onClick={() => void runReplace()}
          type="button"
        >
          {replacing ? 'Replacing...' : 'Replace all'}
        </button>
      </div>

      {replaceSummary && <p className="replace-summary" role="status">{replaceSummary}</p>}
      {replaceError && <p className="replace-summary replace-summary-error" role="alert">{replaceError}</p>}

      <div className="search-results">
        {(busy || replacing) && <div className="panel-message">{replacing ? 'Replacing...' : 'Searching...'}</div>}
        {!busy && !replacing && !searched && (
          <div className="panel-message">Search file names and text across the workspace.</div>
        )}
        {!busy && !replacing && searched && results.length === 0 && (
          <div className="panel-message">No matches found.</div>
        )}
        {!busy && !replacing && groups.map((group) => {
          const { icon: Glyph, color } = fileGlyph(group.relativePath.split(/[\\/]/).pop() ?? group.relativePath)
          return (
            <section className="result-group" key={group.path}>
              <header className="result-group-head">
                <Glyph size={13} style={color ? { color } : undefined} />
                <span className="result-group-path">{group.relativePath}</span>
                <span className="result-group-count">{group.matches.length}</span>
              </header>
              {group.matches.map((match, index) => (
                <button
                  className="result-match"
                  key={`${match.line}-${match.column}-${index}`}
                  onClick={() => onOpenFile(match.path, match.line)}
                  type="button"
                >
                  <span className="result-match-line">{match.line}</span>
                  <span className="result-match-preview">{match.preview || 'Whitespace match'}</span>
                </button>
              ))}
            </section>
          )
        })}
      </div>
    </aside>
  )
}
