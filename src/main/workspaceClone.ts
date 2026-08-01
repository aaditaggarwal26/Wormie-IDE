import { validateEntryName } from './pathSafety'

export type CloneRemote = {
  remoteUrl: string
  folderName: string
}

export function parseCloneRemote(value: unknown): CloneRemote {
  if (typeof value !== 'string') throw new Error('Enter a valid Git repository URL.')
  const remoteUrl = value.trim()
  if (!remoteUrl || remoteUrl.length > 2_048) throw new Error('Enter a valid Git repository URL.')

  let repositoryPath: string
  const scpStyle = remoteUrl.match(/^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+:(.+)$/)
  if (scpStyle) {
    repositoryPath = scpStyle[1]
  } else {
    let parsed: URL
    try {
      parsed = new URL(remoteUrl)
    } catch {
      throw new Error('Use an HTTPS or SSH Git repository URL.')
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'ssh:') {
      throw new Error('Use an HTTPS or SSH Git repository URL.')
    }
    if (!parsed.hostname || parsed.password || (parsed.protocol === 'https:' && parsed.username)) {
      throw new Error('Repository URLs must not contain credentials.')
    }
    repositoryPath = parsed.pathname
  }

  const lastSegment = repositoryPath.replace(/\/+$/, '').split('/').at(-1)?.replace(/\.git$/i, '') ?? ''
  return { remoteUrl, folderName: validateEntryName(lastSegment) }
}
