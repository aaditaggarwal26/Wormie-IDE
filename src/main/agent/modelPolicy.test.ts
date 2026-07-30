import { describe, expect, it } from 'vitest'
import { createSerialQueue, operationTimeoutMs, timeoutErrorMessage } from './modelPolicy'

describe('operationTimeoutMs', () => {
  it('gives long-running operations more time than quick ones', () => {
    expect(operationTimeoutMs('proposal')).toBe(480_000)
    expect(operationTimeoutMs('learning')).toBe(240_000)
    expect(operationTimeoutMs('semantic-grade')).toBe(120_000)
    expect(operationTimeoutMs('understanding-quiz')).toBe(120_000)
  })
})

describe('timeoutErrorMessage', () => {
  it('says the request timed out instead of claiming a cancellation', () => {
    expect(timeoutErrorMessage('proposal')).toBe('The AI request timed out after 8 minutes. Try again or use a faster model.')
    expect(timeoutErrorMessage('remediation')).toContain('timed out after 2 minutes')
    expect(timeoutErrorMessage('remediation')).not.toContain('cancelled')
  })
})

describe('createSerialQueue', () => {
  it('runs queued tasks one at a time in FIFO order', async () => {
    const enqueue = createSerialQueue()
    const order: string[] = []
    let releaseFirst!: () => void
    const firstGate = new Promise<void>((resolve) => { releaseFirst = resolve })

    const first = enqueue(async () => {
      order.push('first-start')
      await firstGate
      order.push('first-end')
      return 'first'
    })
    const second = enqueue(async () => {
      order.push('second-start')
      return 'second'
    })

    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(order).toEqual(['first-start'])
    releaseFirst()
    await expect(first).resolves.toBe('first')
    await expect(second).resolves.toBe('second')
    expect(order).toEqual(['first-start', 'first-end', 'second-start'])
  })

  it('keeps accepting tasks after a queued task fails', async () => {
    const enqueue = createSerialQueue()
    const failing = enqueue(() => Promise.reject(new Error('rate limited')))
    const following = enqueue(async () => 'recovered')

    await expect(failing).rejects.toThrow('rate limited')
    await expect(following).resolves.toBe('recovered')
  })
})
