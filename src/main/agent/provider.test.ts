import { describe, expect, it } from 'vitest'
import { isLoopbackUrl, isRetryableModelError, isStructuredOutputRejection, retryWithJitter, schemaSummary, validateBaseUrl } from './provider'

function statusError(message: string, statusCode: number, responseBody?: string): Error {
  return Object.assign(new Error(message), { statusCode, responseBody })
}

describe('validateBaseUrl', () => {
  it('accepts HTTPS providers and strips the trailing slash', () => {
    expect(validateBaseUrl('https://api.example.com/v1/')).toBe('https://api.example.com/v1')
  })

  it('allows HTTP only for a loopback model server', () => {
    expect(validateBaseUrl('http://127.0.0.1:1234/v1')).toBe('http://127.0.0.1:1234/v1')
    expect(isLoopbackUrl('http://localhost:1234/v1')).toBe(true)
    expect(() => validateBaseUrl('http://api.example.com/v1')).toThrow(/HTTPS/)
  })

  it('rejects embedded credentials and query parameters', () => {
    expect(() => validateBaseUrl('https://user:pass@api.example.com/v1')).toThrow(/credentials/)
    expect(() => validateBaseUrl('https://api.example.com/v1?key=secret')).toThrow(/query/)
  })
})

describe('isRetryableModelError', () => {
  it('retries only rate limits and transient server failures', () => {
    expect(isRetryableModelError(statusError('rate limited', 429))).toBe(true)
    expect(isRetryableModelError(statusError('bad gateway', 502))).toBe(true)
    expect(isRetryableModelError(statusError('invalid key', 401))).toBe(false)
    expect(isRetryableModelError(statusError('invalid request', 400))).toBe(false)
    expect(isRetryableModelError(new DOMException('cancelled', 'AbortError'))).toBe(false)
    expect(isRetryableModelError(new Error('network noise'))).toBe(false)
  })
})

describe('isStructuredOutputRejection', () => {
  it('detects endpoints that reject response_format json_schema', () => {
    expect(isStructuredOutputRejection(statusError('Unknown parameter response_format', 400))).toBe(true)
    expect(isStructuredOutputRejection(statusError('Bad request', 400, '{"error":"json_schema is not supported"}'))).toBe(true)
    expect(isStructuredOutputRejection(statusError('Unknown parameter response_format', 500))).toBe(false)
    expect(isStructuredOutputRejection(statusError('missing model', 400))).toBe(false)
  })
})

describe('retryWithJitter', () => {
  const immediately = () => 0

  it('retries a transient failure and returns the eventual result', async () => {
    let attempts = 0
    const result = await retryWithJitter(async () => {
      attempts += 1
      if (attempts < 3) throw statusError('overloaded', 503)
      return 'ok'
    }, new AbortController().signal, 2, immediately)

    expect(result).toBe('ok')
    expect(attempts).toBe(3)
  })

  it('gives up after the retry budget', async () => {
    let attempts = 0
    await expect(retryWithJitter(async () => {
      attempts += 1
      throw statusError('rate limited', 429)
    }, new AbortController().signal, 2, immediately)).rejects.toThrow('rate limited')
    expect(attempts).toBe(3)
  })

  it('never retries auth or validation failures', async () => {
    let attempts = 0
    await expect(retryWithJitter(async () => {
      attempts += 1
      throw statusError('invalid key', 401)
    }, new AbortController().signal, 2, immediately)).rejects.toThrow('invalid key')
    expect(attempts).toBe(1)
  })

  it('stops retrying once the request is aborted', async () => {
    const controller = new AbortController()
    let attempts = 0
    await expect(retryWithJitter(async () => {
      attempts += 1
      controller.abort()
      throw statusError('overloaded', 503)
    }, controller.signal, 2, immediately)).rejects.toThrow('overloaded')
    expect(attempts).toBe(1)
  })
})

describe('proposal output contract', () => {
  it('tells OpenAI-compatible models to use edits only for updates', () => {
    const summary = schemaSummary('proposal')
    expect(summary).toContain('"edits"?: [{ "oldText": string, "newText": string }]')
    expect(summary).toContain('For action "create", content is required and edits must be omitted.')
    expect(summary).toContain('For action "update", edits are required and content must be omitted.')
  })
})
