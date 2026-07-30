export type ProblemSeverity = 'error' | 'warning' | 'info'

export type WorkbenchProblem = {
  path: string
  line: number
  column: number
  message: string
  severity: ProblemSeverity
}

export type ProblemGroup = {
  path: string
  name: string
  problems: WorkbenchProblem[]
}

export type MarkerLike = {
  path: string
  message: string
  severity: number
  startLineNumber: number
  startColumn: number
}

// Monaco MarkerSeverity values: Hint = 1, Info = 2, Warning = 4, Error = 8.
export function problemSeverity(markerSeverity: number): ProblemSeverity | null {
  if (markerSeverity === 8) return 'error'
  if (markerSeverity === 4) return 'warning'
  if (markerSeverity === 2) return 'info'
  return null
}

export function markersToProblems(markers: MarkerLike[], openPaths: ReadonlySet<string>): WorkbenchProblem[] {
  return markers
    .flatMap((marker) => {
      const severity = problemSeverity(marker.severity)
      return severity && openPaths.has(marker.path)
        ? [{
            path: marker.path,
            line: marker.startLineNumber,
            column: marker.startColumn,
            message: marker.message,
            severity
          }]
        : []
    })
    .sort((first, second) =>
      first.path.localeCompare(second.path) || first.line - second.line || first.column - second.column
    )
}

export function groupProblems(problems: WorkbenchProblem[]): ProblemGroup[] {
  const groups: ProblemGroup[] = []
  for (const problem of problems) {
    const group = groups.find((candidate) => candidate.path === problem.path)
    if (group) group.problems.push(problem)
    else groups.push({
      path: problem.path,
      name: problem.path.split(/[\\/]/).at(-1) ?? problem.path,
      problems: [problem]
    })
  }
  return groups
}

export function nextTabIndex(key: string, currentIndex: number, count: number): number | null {
  if (count <= 0) return null
  const current = Math.max(0, currentIndex)
  if (key === 'ArrowLeft') return (current - 1 + count) % count
  if (key === 'ArrowRight') return (current + 1) % count
  if (key === 'Home') return 0
  if (key === 'End') return count - 1
  return null
}

export function relativeTime(iso: string, now: number = Date.now()): string {
  const timestamp = Date.parse(iso)
  if (Number.isNaN(timestamp)) return ''
  const seconds = Math.max(0, Math.floor((now - timestamp) / 1000))
  if (seconds < 60) return 'just now'
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days < 30) return `${days}d ago`
  return new Date(timestamp).toLocaleDateString()
}
