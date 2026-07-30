import { useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { Search } from 'lucide-react'
import { matchesSubsequence } from './commandPaletteModel'
import './CommandPalette.css'

export type PaletteCommand = {
  id: string
  label: string
  detail?: string
  hint?: string
  disabledReason?: string | null
  run: () => void
}

type CommandPaletteProps = {
  commands: PaletteCommand[]
  onClose: () => void
}

export function CommandPalette({ commands, onClose }: CommandPaletteProps): React.JSX.Element {
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)
  const returnFocus = useRef<HTMLElement | null>(null)

  const filtered = useMemo(
    () => commands.filter((command) => matchesSubsequence(query, `${command.label} ${command.detail ?? ''}`)),
    [commands, query]
  )
  const boundedIndex = Math.min(activeIndex, Math.max(0, filtered.length - 1))
  const activeCommand = filtered[boundedIndex] ?? null

  useEffect(() => {
    returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    inputRef.current?.focus()
    return () => returnFocus.current?.focus()
  }, [])

  useEffect(() => {
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [boundedIndex, filtered])

  const runCommand = (command: PaletteCommand) => {
    if (command.disabledReason) return
    // Do not restore focus after running a command: commands like "Focus terminal" move
    // focus themselves, and the unmount cleanup would otherwise yank it back.
    returnFocus.current = null
    onClose()
    command.run()
  }

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onClose()
      return
    }
    if (event.key === 'Tab') {
      event.preventDefault()
      return
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!filtered.length) return
      const step = event.key === 'ArrowDown' ? 1 : -1
      setActiveIndex((boundedIndex + step + filtered.length) % filtered.length)
      return
    }
    if (event.key === 'Enter' && activeCommand) {
      event.preventDefault()
      runCommand(activeCommand)
    }
  }

  return (
    <motion.div
      animate={{ opacity: 1 }}
      className="palette-backdrop"
      exit={{ opacity: 0 }}
      initial={{ opacity: 0 }}
      onMouseDown={onClose}
    >
      <motion.div
        animate={{ opacity: 1, scale: 1, y: 0 }}
        aria-label="Command palette"
        aria-modal="true"
        className="palette"
        exit={{ opacity: 0, scale: 0.98, y: -8 }}
        initial={{ opacity: 0, scale: 0.98, y: -8 }}
        onKeyDown={handleKeyDown}
        onMouseDown={(event) => event.stopPropagation()}
        role="dialog"
      >
        <div className="palette-input">
          <Search aria-hidden size={15} />
          <input
            aria-activedescendant={activeCommand ? `palette-option-${activeCommand.id}` : undefined}
            aria-autocomplete="list"
            aria-controls="palette-listbox"
            aria-expanded="true"
            aria-label="Search commands"
            onChange={(event) => {
              setQuery(event.target.value)
              setActiveIndex(0)
            }}
            placeholder="Type a command…"
            ref={inputRef}
            role="combobox"
            spellCheck={false}
            type="text"
            value={query}
          />
        </div>
        <div aria-label="Commands" className="palette-list" id="palette-listbox" ref={listRef} role="listbox">
          {filtered.map((command, index) => (
            <div
              aria-disabled={command.disabledReason ? true : undefined}
              aria-selected={index === boundedIndex}
              className="palette-option"
              data-active={index === boundedIndex}
              id={`palette-option-${command.id}`}
              key={command.id}
              onClick={() => runCommand(command)}
              onMouseMove={() => setActiveIndex(index)}
              role="option"
            >
              <span className="palette-option-label">
                <span>{command.label}</span>
                {command.detail && <small>{command.detail}</small>}
              </span>
              {command.disabledReason
                ? <span className="palette-reason">{command.disabledReason}</span>
                : command.hint && <kbd>{command.hint}</kbd>}
            </div>
          ))}
          {!filtered.length && <div className="palette-empty" role="status">No commands match “{query}”.</div>}
        </div>
      </motion.div>
    </motion.div>
  )
}
