import { useMemo, useState } from 'react'
import { formatKeybinding } from '@/commands/commandRegistry'
import { workbenchCommandRegistry, type WorkbenchCommandContext } from '@/commands/workbenchCommands'
import { matchesSubsequence } from './commandPaletteModel'
import { WorkbenchPicker, type WorkbenchPickerItem } from './WorkbenchPicker'
import './CommandPalette.css'

export type PaletteCommand = {
  id: string
  label: string
  detail?: string
  hint?: string
  disabledReason?: string | null
  run: () => void
}

type Props = {
  commands?: PaletteCommand[]
  context?: WorkbenchCommandContext
  onClose: () => void
  onRecentCommand?: (commandId: string) => void
  platform?: string
  recentCommands?: string[]
}

export function CommandPalette({
  commands = [],
  context,
  onClose,
  onRecentCommand,
  platform = 'darwin',
  recentCommands = []
}: Props): React.JSX.Element {
  const [query, setQuery] = useState('')
  const results = useMemo(
    () => (context ? workbenchCommandRegistry.search(query, context, recentCommands) : []),
    [context, query, recentCommands]
  )
  const registryItems: WorkbenchPickerItem[] = results.map(({ command, enabled }) => ({
    id: command.id,
    label: command.title,
    description: command.category,
    shortcut: command.shortcut ? formatKeybinding(command.shortcut, platform) : undefined,
    disabled: !enabled
  }))
  const extraCommands = useMemo(
    () => commands.filter((command) => matchesSubsequence(query, `${command.label} ${command.detail ?? ''}`)),
    [commands, query]
  )
  const items: WorkbenchPickerItem[] = [
    ...registryItems,
    ...extraCommands.map((command) => ({
      id: command.id,
      label: command.label,
      description: command.disabledReason ?? command.detail,
      shortcut: command.hint,
      disabled: Boolean(command.disabledReason)
    }))
  ]

  return (
    <WorkbenchPicker
      ariaLabel="Command Palette"
      emptyMessage="No matching commands."
      footer={`${items.length} commands`}
      items={items}
      onClose={onClose}
      onQueryChange={setQuery}
      onSelect={(item) => {
        const extra = commands.find((command) => command.id === item.id)
        if (extra) {
          onClose()
          extra.run()
          return
        }
        if (!context) return
        void workbenchCommandRegistry.invoke(item.id, context).then((invoked) => {
          if (invoked) onRecentCommand?.(item.id)
        })
        onClose()
      }}
      placeholder="Type a command"
      query={query}
    />
  )
}
