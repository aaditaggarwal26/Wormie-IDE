import type { AgentProvider, RecentWorkspace } from '../shared/contracts'

export type AppPreferences = {
  recentWorkspace?: string
  recentWorkspaces?: RecentWorkspace[]
  studentWorkspaces?: string[]
  windowBounds?: { width: number; height: number; x?: number; y?: number }
  learningPassingScore?: number
  agent?: {
    provider: AgentProvider
    model: string
    baseUrl: string
    encryptedApiKey?: string
  }
}

export const maxRecentWorkspaces = 10

export function pushRecentWorkspace(
  recents: RecentWorkspace[] | undefined,
  entry: RecentWorkspace
): RecentWorkspace[] {
  const others = (recents ?? []).filter((candidate) => candidate.path !== entry.path)
  return [entry, ...others].slice(0, maxRecentWorkspaces)
}
