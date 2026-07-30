import { describe, expect, it } from 'vitest'
import { Braces, Database, File, FileCode2, FileCog, FileImage, FileText } from 'lucide-react'
import { fileGlyph } from './fileIcons'

describe('fileGlyph', () => {
  it('maps code extensions to the code icon with a language color', () => {
    expect(fileGlyph('App.tsx')).toEqual({ icon: FileCode2, color: '#6ea8c9' })
    expect(fileGlyph('index.js')).toEqual({ icon: FileCode2, color: '#d9c66b' })
    expect(fileGlyph('styles.css').icon).toBe(FileCode2)
    expect(fileGlyph('main.rs').color).toBe('#c78f6f')
    expect(fileGlyph('server.go').color).toBe('#77b5c9')
    expect(fileGlyph('script.py').color).toBe('#7bb388')
    expect(fileGlyph('page.html').color).toBe('#d98c6b')
  })

  it('maps structured and document formats to dedicated icons', () => {
    expect(fileGlyph('package.json').icon).toBe(Braces)
    expect(fileGlyph('README.md').icon).toBe(FileText)
    expect(fileGlyph('schema.sql').icon).toBe(Database)
    expect(fileGlyph('logo.png').icon).toBe(FileImage)
    expect(fileGlyph('photo.JPEG').icon).toBe(FileImage)
  })

  it('maps dotfiles and config formats to the config icon', () => {
    expect(fileGlyph('.gitignore').icon).toBe(FileCog)
    expect(fileGlyph('.env').icon).toBe(FileCog)
    expect(fileGlyph('ci.yaml').icon).toBe(FileCog)
    expect(fileGlyph('Cargo.toml').icon).toBe(FileCog)
  })

  it('is case-insensitive on extensions', () => {
    expect(fileGlyph('MODULE.TS').icon).toBe(FileCode2)
  })

  it('falls back to the plain file icon without a color', () => {
    expect(fileGlyph('binary.bin')).toEqual({ icon: File })
    expect(fileGlyph('LICENSE')).toEqual({ icon: File })
  })
})
