import { describe, test, expect } from 'vitest'
import { describePlay } from './DetailedReplayPage.jsx'

const players = [{ userId: '1', username: 'sam' }]

describe('describePlay: blitz', () => {
  const blitz = (payload) => ({ type: 'blitz', user_id: 1, payload_json: payload ? JSON.stringify(payload) : null })

  test('names the declared blitz', () => {
    expect(describePlay(blitz({ type: 'black' }), players)).toBe('sam Black Blitzed')
    expect(describePlay(blitz({ type: 'red' }), players)).toBe('sam Red Blitzed')
    expect(describePlay(blitz({ type: 'johnny' }), players)).toBe('sam Johnny Blitzed')
  })

  test('a null payload gives a plain blitz', () => {
    expect(describePlay(blitz(null), players)).toBe('sam blitzed')
  })

  test('an unknown blitz type gives a plain blitz', () => {
    expect(describePlay(blitz({ type: 'purple' }), players)).toBe('sam blitzed')
  })
})
