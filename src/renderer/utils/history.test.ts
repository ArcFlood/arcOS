import { describe, expect, it } from 'vitest'
import { trimHistory } from './history'

const message = (role: string, chars: number) => ({ role, content: 'x'.repeat(chars) })

describe('trimHistory', () => {
  it('keeps the whole history when it fits', () => {
    const history = [message('user', 40), message('assistant', 40)]
    expect(trimHistory(history, 100)).toEqual(history)
  })

  it('drops the oldest messages first', () => {
    const history = [message('user', 4000), message('assistant', 40), message('user', 40), message('assistant', 44)]
    expect(trimHistory(history, 100)).toEqual(history.slice(2))
  })

  it('never starts a trimmed history with an assistant message', () => {
    const history = [message('user', 4000), message('assistant', 40), message('user', 40)]
    expect(trimHistory(history, 100)).toEqual(history.slice(2))
  })

  it('returns nothing when there is no room', () => {
    expect(trimHistory([message('user', 40)], -5)).toEqual([])
  })
})
