import { describe, test, expect, afterEach, vi } from 'vitest'
import { getDayScoreRange } from '../../functions/api/_helpers.js'

afterEach(() => {
  vi.useRealTimers()
})

function rangeAt(time, timezone) {
  vi.useFakeTimers({ now: new Date(time) })
  return getDayScoreRange(timezone)
}

describe('the score day runs from local midnight to local midnight', () => {
  test.each([
    // US Central. Clocks go forward on March 14, 2027, and back on November 7, 2027.
    ['the day before spring, late evening', 'America/Chicago', '2027-03-14T05:30:00Z', '2027-03-13 06:00:00', '2027-03-14 06:00:00'],
    ['spring, before the change', 'America/Chicago', '2027-03-14T07:30:00Z', '2027-03-14 06:00:00', '2027-03-15 05:00:00'],
    ['spring, after the change', 'America/Chicago', '2027-03-14T20:00:00Z', '2027-03-14 06:00:00', '2027-03-15 05:00:00'],
    ['the day after spring', 'America/Chicago', '2027-03-15T20:00:00Z', '2027-03-15 05:00:00', '2027-03-16 05:00:00'],
    ['the day before fall', 'America/Chicago', '2027-11-06T20:00:00Z', '2027-11-06 05:00:00', '2027-11-07 05:00:00'],
    ['fall, just after midnight', 'America/Chicago', '2027-11-07T05:30:00Z', '2027-11-07 05:00:00', '2027-11-08 06:00:00'],
    ['fall, late evening', 'America/Chicago', '2027-11-08T05:30:00Z', '2027-11-07 05:00:00', '2027-11-08 06:00:00'],
    ['the day after fall', 'America/Chicago', '2027-11-08T20:00:00Z', '2027-11-08 06:00:00', '2027-11-09 06:00:00'],
    ['an ordinary day at the end of a month', 'America/Chicago', '2027-07-31T20:00:00Z', '2027-07-31 05:00:00', '2027-08-01 05:00:00'],
    // East of UTC, so local midnight falls on the UTC day before.
    ['east of UTC, spring', 'Europe/Berlin', '2027-03-28T10:00:00Z', '2027-03-27 23:00:00', '2027-03-28 22:00:00'],
    ['far east of UTC, fall', 'Pacific/Auckland', '2027-04-04T00:00:00Z', '2027-04-03 11:00:00', '2027-04-04 12:00:00'],
    ['a zone that never changes its clocks', 'America/Phoenix', '2027-03-14T20:00:00Z', '2027-03-14 07:00:00', '2027-03-15 07:00:00'],
    ['a zone with a half hour', 'Asia/Kolkata', '2027-03-14T12:00:00Z', '2027-03-13 18:30:00', '2027-03-14 18:30:00'],
  ])('%s', (name, timezone, now, start, end) => {
    expect(rangeAt(now, timezone)).toEqual([start, end])
  })

  // Some zones change their clocks at midnight, so a day can start at 1 AM, or have two midnights.
  test('a day whose midnight is skipped starts when the clocks change', () => {
    expect(rangeAt('2027-09-05T15:00:00Z', 'America/Santiago')).toEqual(['2027-09-05 04:00:00', '2027-09-06 03:00:00'])
  })

  test('a day with two midnights starts at the first one', () => {
    expect(rangeAt('2027-11-07T15:00:00Z', 'America/Havana')).toEqual(['2027-11-07 04:00:00', '2027-11-08 05:00:00'])
  })

  test.each([
    ['spring', Date.UTC(2027, 2, 13)],
    ['fall', Date.UTC(2027, 10, 6)],
  ])('every half hour around the %s change is inside its own day', (season, from) => {
    for (let halfHour = 0; halfHour < 3 * 48; halfHour++) {
      const time = from + halfHour * 30 * 60 * 1000
      const now = new Date(time).toISOString().slice(0, 19).replace('T', ' ')
      const [start, end] = rangeAt(time, 'America/Chicago')
      expect(start <= now && now < end, now).toBe(true)
    }
  })
})
