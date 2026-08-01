import type { ConceptAreaId } from '../../shared/contracts'
import { CONCEPT_AREAS } from '../../shared/contracts'

const areaNames = new Map<string, string>(CONCEPT_AREAS.map((area) => [area.id, area.name]))

export function isConceptAreaId(value: string): value is ConceptAreaId {
  return areaNames.has(value)
}

export function conceptAreaName(area: ConceptAreaId): string {
  return areaNames.get(area) ?? area
}

// Ordered so specific vocabularies win over broader ones; the first matching rule decides the area.
const areaKeywords: Array<[ConceptAreaId, string[]]> = [
  ['ipc', ['ipc', 'ipcmain', 'ipcrenderer', 'contextbridge', 'preload bridge', 'message channel', 'inter process communication']],
  ['electron-apis', ['safestorage', 'browserwindow', 'webcontents', 'nativeimage', 'electron api', 'electron apis']],
  ['electron', ['electron', 'preload', 'renderer process', 'main process']],
  ['nextjs', ['nextjs', 'next.js', 'app router', 'server component', 'server components']],
  ['react', ['react', 'jsx', 'hook', 'hooks', 'component', 'components', 'usestate', 'useeffect', 'props', 'rerender', 'rendering']],
  ['authentication', ['auth', 'authentication', 'authorization', 'session', 'sessions', 'cookie', 'cookies', 'token', 'tokens', 'jwt', 'oauth', 'login', 'password', 'passwords', 'permission', 'permissions', 'credential', 'credentials']],
  ['security', ['security', 'xss', 'csrf', 'injection', 'sanitize', 'sanitization', 'sanitizing', 'encrypt', 'encryption', 'secret', 'secrets', 'vulnerability', 'trust boundary']],
  ['testing', ['test', 'tests', 'testing', 'vitest', 'jest', 'mock', 'mocks', 'mocking', 'assertion', 'assertions', 'coverage', 'regression']],
  ['git', ['git', 'commit', 'commits', 'branch', 'branches', 'merge', 'rebase', 'staged', 'staging area', 'diff', 'diffs']],
  ['docker', ['docker', 'dockerfile', 'container', 'containers', 'kubernetes']],
  ['nosql', ['nosql', 'mongo', 'mongodb', 'redis', 'dynamodb', 'firestore', 'document store']],
  ['typescript', ['typescript', 'tsconfig', 'generic', 'generics', 'type guard', 'type narrowing', 'discriminated union', 'zod']],
  ['sql', ['sql', 'postgres', 'postgresql', 'mysql', 'sqlite', 'migration', 'migrations', 'database', 'databases', 'schema', 'query', 'queries']],
  ['express', ['express', 'route handler', 'endpoint', 'endpoints', 'rest api']],
  ['networking', ['network', 'networking', 'http', 'https', 'fetch', 'request', 'requests', 'response', 'websocket', 'websockets', 'tcp', 'dns', 'cors']],
  ['concurrency', ['concurrency', 'concurrent', 'async', 'await', 'asynchronous', 'promise', 'promises', 'race condition', 'race conditions', 'parallel', 'thread', 'threads', 'mutex', 'deadlock', 'event loop']],
  ['memory-management', ['memory', 'leak', 'leaks', 'garbage collection', 'allocation', 'gc']],
  ['data-structures', ['data structure', 'data structures', 'tree', 'trees', 'graph', 'graphs', 'queue', 'queues', 'stack', 'heap', 'linked list', 'hash map', 'hash table']],
  ['algorithms', ['algorithm', 'algorithms', 'sorting', 'searching', 'complexity', 'big o', 'recursion', 'binary search']],
  ['filesystems', ['filesystem', 'filesystems', 'file system', 'fs', 'readfile', 'writefile', 'directory', 'directories', 'path traversal', 'file path', 'file paths']],
  ['node', ['node', 'nodejs', 'npm', 'stream', 'streams', 'buffer', 'buffers', 'child process', 'child processes']],
  ['javascript', ['javascript', 'closure', 'closures', 'prototype', 'prototypes', 'ecmascript', 'destructuring', 'scope', 'scoping', 'hoisting']],
  ['system-design', ['architecture', 'system design', 'scalability', 'state management', 'data flow', 'module boundary', 'module boundaries', 'ownership']]
]

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const areaMatchers: Array<[ConceptAreaId, RegExp]> = areaKeywords.map(([area, keywords]) => [
  area,
  new RegExp(`\\b(?:${keywords.map(escapeRegExp).join('|')})\\b`)
])

// ponytail: keyword table, embedding-based matching if free-form concepts outgrow it
export function normalizeConceptToArea(conceptId: string, conceptName: string): ConceptAreaId {
  const id = conceptId.trim().toLowerCase()
  if (isConceptAreaId(id)) return id
  const text = `${conceptId} ${conceptName}`.toLowerCase().replace(/[^a-z0-9.]+/g, ' ')
  for (const [area, matcher] of areaMatchers) {
    if (matcher.test(text)) return area
  }
  return 'system-design'
}
