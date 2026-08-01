import type { ModelOperation } from './provider'

export function operationTimeoutMs(operation: ModelOperation): number {
  if (operation === 'proposal') return 480_000
  if (operation === 'learning') return 240_000
  return 120_000
}

export function timeoutErrorMessage(operation: ModelOperation): string {
  return `The AI request timed out after ${operationTimeoutMs(operation) / 60_000} minutes. Try again or use a faster model.`
}

export function createSerialQueue(): <T>(task: () => Promise<T>) => Promise<T> {
  let tail: Promise<void> = Promise.resolve()
  return (task) => {
    const result = tail.then(() => task())
    tail = result.then(() => undefined, () => undefined)
    return result
  }
}
