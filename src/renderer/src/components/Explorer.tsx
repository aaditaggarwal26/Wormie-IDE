import { useEffect, useRef, useState } from 'react'
import {
  ChevronRight,
  Copy,
  File,
  FilePlus2,
  Folder,
  FolderOpen,
  FolderPlus,
  Pencil,
  RefreshCw,
  Trash2
} from 'lucide-react'
import type { FileTreeNode, WorkspaceSnapshot } from '@shared/contracts'
import { fileGlyph } from './fileIcons'
import './Explorer.css'

type SelectedEntry = Pick<FileTreeNode, 'name' | 'path' | 'type'>
type PendingAction = { kind: 'file' | 'directory' | 'rename'; parentPath?: string }
type MenuState = { x: number; y: number; entry: SelectedEntry }

// ponytail: cheap paging cap, swap for real list virtualization if huge trees need smooth scroll
const TREE_PAGE = 200

type ExplorerProps = {
  activePath?: string | null
  workspace: WorkspaceSnapshot | null
  busy: boolean
  onOpenWorkspace: () => void
  onOpenFile: (filePath: string) => void
  onCreate: (parentPath: string, name: string, type: 'file' | 'directory') => void
  onRename: (entryPath: string, name: string) => void
  onDelete: (entryPath: string) => void
  onRefresh: () => void
}

type RowEvents = {
  onSelect: (entry: SelectedEntry) => void
  onOpenFile: (path: string) => void
  onMenu: (entry: SelectedEntry, x: number, y: number) => void
}

function rowMenuKeyHandler(
  entry: SelectedEntry,
  events: RowEvents
): (event: React.KeyboardEvent<HTMLButtonElement>) => void {
  return (event) => {
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      event.preventDefault()
      const rect = event.currentTarget.getBoundingClientRect()
      events.onSelect(entry)
      events.onMenu(entry, rect.left + 24, rect.bottom - 2)
    }
  }
}

type TreeNodeProps = RowEvents & {
  node: FileTreeNode
  depth: number
  selectedPath: string | null
  revealPath: string | null
}

function TreeNode({ node, depth, selectedPath, revealPath, ...events }: TreeNodeProps) {
  const [expanded, setExpanded] = useState(depth === 0)

  useEffect(() => {
    if (!revealPath) return
    const normalizedNode = node.path.toLocaleLowerCase()
    const normalizedReveal = revealPath.toLocaleLowerCase()
    if (normalizedReveal === normalizedNode || normalizedReveal.startsWith(`${normalizedNode}/`) || normalizedReveal.startsWith(`${normalizedNode}\\`)) {
      setExpanded(true)
    }
  }, [node.path, revealPath])

  if (node.type === 'directory') {
    return (
      <li>
        <button
          className="tree-row"
          data-selected={selectedPath === node.path}
          onClick={() => {
            events.onSelect(node)
            setExpanded((value) => !value)
          }}
          onContextMenu={(event) => {
            event.preventDefault()
            events.onSelect(node)
            events.onMenu(node, event.clientX, event.clientY)
          }}
          onKeyDown={rowMenuKeyHandler(node, events)}
          style={{ paddingLeft: 10 + depth * 13 }}
          type="button"
        >
          <ChevronRight className="tree-chevron" data-expanded={expanded} size={13} />
          {expanded ? <FolderOpen className="folder-icon" size={15} /> : <Folder className="folder-icon" size={15} />}
          <span>{node.name}</span>
        </button>
        {expanded && node.children && (
          <ul>
            <TreeChildren depth={depth + 1} nodes={node.children} revealPath={revealPath} selectedPath={selectedPath} {...events} />
          </ul>
        )}
      </li>
    )
  }

  const { icon: Glyph, color } = fileGlyph(node.name)
  return (
    <li>
      <button
        className="tree-row file-row"
        data-entry-path={node.path}
        data-selected={selectedPath === node.path}
        onClick={() => {
          events.onSelect(node)
          events.onOpenFile(node.path)
        }}
        onContextMenu={(event) => {
          event.preventDefault()
          events.onSelect(node)
          events.onMenu(node, event.clientX, event.clientY)
        }}
        onKeyDown={rowMenuKeyHandler(node, events)}
        style={{ paddingLeft: 25 + depth * 13 }}
        type="button"
      >
        <Glyph className="file-icon" size={14} style={color ? { color } : undefined} />
        <span>{node.name}</span>
      </button>
    </li>
  )
}

type TreeChildrenProps = RowEvents & {
  nodes: FileTreeNode[]
  depth: number
  selectedPath: string | null
  revealPath: string | null
}

function TreeChildren({ nodes, depth, selectedPath, revealPath, ...events }: TreeChildrenProps) {
  const [limit, setLimit] = useState(TREE_PAGE)
  const hidden = nodes.length - limit
  const visible = hidden > 0 ? nodes.slice(0, limit) : nodes

  return (
    <>
      {visible.map((child) => (
        <TreeNode depth={depth} key={child.path} node={child} revealPath={revealPath} selectedPath={selectedPath} {...events} />
      ))}
      {hidden > 0 && (
        <li>
          <button
            className="tree-row tree-more"
            onClick={() => setLimit((value) => value + TREE_PAGE)}
            style={{ paddingLeft: 25 + depth * 13 }}
            type="button"
          >
            <span>
              Show {Math.min(TREE_PAGE, hidden)} more
              {hidden > TREE_PAGE ? ` (${hidden.toLocaleString()} hidden)` : ''}
            </span>
          </button>
        </li>
      )}
    </>
  )
}

type MenuItem = {
  label: string
  icon: React.JSX.Element
  disabled?: boolean
  action: () => void
}

type ContextMenuProps = {
  menu: MenuState
  items: MenuItem[]
  onClose: () => void
}

function ExplorerContextMenu({ menu, items, onClose }: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    menuRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
  }, [menu])

  const moveFocus = (delta: 1 | -1 | 'first' | 'last') => {
    const buttons = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])]
    if (buttons.length === 0) return
    if (delta === 'first' || delta === 'last') {
      buttons[delta === 'first' ? 0 : buttons.length - 1].focus()
      return
    }
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement)
    buttons[(current + delta + buttons.length) % buttons.length].focus()
  }

  const left = Math.max(4, Math.min(menu.x, window.innerWidth - 190))
  const top = Math.max(4, Math.min(menu.y, window.innerHeight - items.length * 30 - 16))

  return (
    <div
      aria-label={`Actions for ${menu.entry.name}`}
      className="explorer-menu"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) onClose()
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          onClose()
        } else if (event.key === 'ArrowDown') {
          event.preventDefault()
          moveFocus(1)
        } else if (event.key === 'ArrowUp') {
          event.preventDefault()
          moveFocus(-1)
        } else if (event.key === 'Home' || event.key === 'End') {
          event.preventDefault()
          moveFocus(event.key === 'Home' ? 'first' : 'last')
        }
      }}
      ref={menuRef}
      role="menu"
      style={{ left, top }}
    >
      {items.map((item) => (
        <button
          disabled={item.disabled}
          key={item.label}
          onClick={item.action}
          role="menuitem"
          type="button"
        >
          {item.icon}
          <span>{item.label}</span>
        </button>
      ))}
    </div>
  )
}

export function Explorer({
  activePath = null,
  workspace,
  busy,
  onOpenWorkspace,
  onOpenFile,
  onCreate,
  onRename,
  onDelete,
  onRefresh
}: ExplorerProps): React.JSX.Element {
  const [selected, setSelected] = useState<SelectedEntry | null>(null)
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null)
  const [name, setName] = useState('')
  const [menu, setMenu] = useState<MenuState | null>(null)
  const menuTriggerRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    setSelected(null)
    setPendingAction(null)
    setMenu(null)
  }, [workspace?.rootPath])

  useEffect(() => {
    if (!activePath || !workspace) return
    const findFile = (nodes: FileTreeNode[]): FileTreeNode | null => {
      for (const node of nodes) {
        if (node.path === activePath) return node
        if (node.children) {
          const match = findFile(node.children)
          if (match) return match
        }
      }
      return null
    }
    const file = findFile(workspace.entries)
    if (!file) return
    setSelected(file)
    requestAnimationFrame(() => {
      const rows = document.querySelectorAll<HTMLElement>('[data-entry-path]')
      ;[...rows].find((row) => row.dataset.entryPath === activePath)?.scrollIntoView({ block: 'nearest' })
    })
  }, [activePath, workspace])

  const openMenu = (entry: SelectedEntry, x: number, y: number) => {
    menuTriggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setMenu({ x, y, entry })
  }

  const closeMenu = (restoreFocus: boolean) => {
    setMenu(null)
    if (restoreFocus && menuTriggerRef.current?.isConnected) menuTriggerRef.current.focus()
    menuTriggerRef.current = null
  }

  const beginCreate = (kind: 'file' | 'directory', entry: SelectedEntry | null = selected) => {
    if (!workspace) return
    const parentPath = entry?.type === 'directory'
      ? entry.path
      : entry
        ? entry.path.replace(/[\\/][^\\/]+$/, '')
        : workspace.rootPath
    setName('')
    setPendingAction({ kind, parentPath })
  }

  const beginRename = (entry: SelectedEntry | null = selected) => {
    if (!entry || entry.path === workspace?.rootPath) return
    setSelected(entry)
    setName(entry.name)
    setPendingAction({ kind: 'rename' })
  }

  const submitAction = () => {
    if (!pendingAction || !name.trim()) return
    if (pendingAction.kind === 'rename' && selected) onRename(selected.path, name)
    if (pendingAction.kind !== 'rename' && pendingAction.parentPath) {
      onCreate(pendingAction.parentPath, name, pendingAction.kind)
    }
    setPendingAction(null)
    setName('')
  }

  const menuItems = (entry: SelectedEntry): MenuItem[] => {
    const isRoot = entry.path === workspace?.rootPath
    return [
      {
        label: 'New file',
        icon: <FilePlus2 size={13} />,
        disabled: busy,
        action: () => {
          closeMenu(false)
          beginCreate('file', entry)
        }
      },
      {
        label: 'New folder',
        icon: <FolderPlus size={13} />,
        disabled: busy,
        action: () => {
          closeMenu(false)
          beginCreate('directory', entry)
        }
      },
      {
        label: 'Rename',
        icon: <Pencil size={13} />,
        disabled: busy || isRoot,
        action: () => {
          closeMenu(false)
          beginRename(entry)
        }
      },
      {
        label: 'Delete',
        icon: <Trash2 size={13} />,
        disabled: busy || isRoot,
        action: () => {
          closeMenu(true)
          onDelete(entry.path)
        }
      },
      {
        label: 'Copy path',
        icon: <Copy size={13} />,
        action: () => {
          void navigator.clipboard.writeText(entry.path)
          closeMenu(true)
        }
      }
    ]
  }

  return (
    <aside className="side-panel" data-workbench-focus="explorer" tabIndex={-1}>
      <div className="panel-heading explorer-heading">
        <span>Explorer</span>
        <div className="panel-actions">
          <button disabled={!workspace || busy} onClick={() => beginCreate('file')} title="New file" type="button"><FilePlus2 size={14} /></button>
          <button disabled={!workspace || busy} onClick={() => beginCreate('directory')} title="New folder" type="button"><FolderPlus size={14} /></button>
          <button disabled={!selected || selected.path === workspace?.rootPath || busy} onClick={() => beginRename()} title="Rename" type="button"><Pencil size={13} /></button>
          <button disabled={!selected || selected.path === workspace?.rootPath || busy} onClick={() => selected && onDelete(selected.path)} title="Delete" type="button"><Trash2 size={13} /></button>
          <button disabled={!workspace || busy} onClick={onRefresh} title="Refresh" type="button"><RefreshCw size={13} /></button>
        </div>
      </div>

      {workspace ? (
        <div className="tree-wrap">
          <button
            className="workspace-label"
            data-selected={selected?.path === workspace.rootPath}
            onClick={() => setSelected({ name: workspace.name, path: workspace.rootPath, type: 'directory' })}
            onContextMenu={(event) => {
              event.preventDefault()
              const entry: SelectedEntry = { name: workspace.name, path: workspace.rootPath, type: 'directory' }
              setSelected(entry)
              openMenu(entry, event.clientX, event.clientY)
            }}
            onKeyDown={rowMenuKeyHandler(
              { name: workspace.name, path: workspace.rootPath, type: 'directory' },
              { onSelect: setSelected, onOpenFile, onMenu: openMenu }
            )}
            type="button"
          >
            <ChevronRight size={13} className="workspace-chevron" />
            <span>{workspace.name}</span>
          </button>

          {pendingAction && (
            <form
              className="entry-form"
              onSubmit={(event) => {
                event.preventDefault()
                submitAction()
              }}
            >
              {pendingAction.kind === 'directory' ? <Folder size={14} /> : <File size={14} />}
              <input
                autoFocus
                onChange={(event) => setName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') setPendingAction(null)
                }}
                placeholder={pendingAction.kind === 'rename' ? 'New name' : `${pendingAction.kind} name`}
                value={name}
              />
            </form>
          )}

          <ul className="file-tree">
            <TreeChildren
              depth={0}
              nodes={workspace.entries}
              onMenu={openMenu}
              onOpenFile={onOpenFile}
              onSelect={setSelected}
              revealPath={activePath}
              selectedPath={selected?.path ?? null}
            />
          </ul>
          {workspace.truncated && <p className="tree-notice">Showing the first 5,000 entries.</p>}
          {/* Outline section intentionally disabled. */}
        </div>
      ) : (
        <div className="panel-empty">
          <div className="empty-glyph"><FolderOpen size={20} /></div>
          <p>Bring a codebase into the workbench.</p>
          <button className="primary-button" disabled={busy} onClick={onOpenWorkspace} type="button">
            {busy ? 'Opening...' : 'Open folder'}
          </button>
        </div>
      )}

      {menu && <ExplorerContextMenu items={menuItems(menu.entry)} menu={menu} onClose={() => closeMenu(true)} />}
    </aside>
  )
}
