import { Braces, Database, File, FileCode2, FileCog, FileImage, FileText } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

export type FileGlyph = { icon: LucideIcon; color?: string }

const CODE_COLORS: Record<string, string> = {
  ts: '#6ea8c9',
  tsx: '#6ea8c9',
  mts: '#6ea8c9',
  cts: '#6ea8c9',
  js: '#d9c66b',
  jsx: '#d9c66b',
  mjs: '#d9c66b',
  cjs: '#d9c66b',
  css: '#b48ec5',
  scss: '#b48ec5',
  less: '#b48ec5',
  html: '#d98c6b',
  py: '#7bb388',
  rs: '#c78f6f',
  go: '#77b5c9'
}

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'ico', 'bmp', 'avif'])
const CONFIG_EXTENSIONS = new Set(['yml', 'yaml', 'toml', 'ini', 'conf'])

export function fileGlyph(name: string): FileGlyph {
  const extension = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : ''
  const codeColor = CODE_COLORS[extension]
  if (codeColor) return { icon: FileCode2, color: codeColor }
  if (extension === 'json') return { icon: Braces, color: '#c2a15f' }
  if (extension === 'md' || extension === 'mdx') return { icon: FileText, color: '#8aa4ad' }
  if (extension === 'sql') return { icon: Database, color: '#a08fc9' }
  if (IMAGE_EXTENSIONS.has(extension)) return { icon: FileImage, color: '#9aa76f' }
  if (name.startsWith('.') || CONFIG_EXTENSIONS.has(extension)) return { icon: FileCog, color: '#8b9196' }
  return { icon: File }
}
