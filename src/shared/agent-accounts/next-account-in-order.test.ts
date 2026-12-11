import { expect, it } from 'vitest'
import type { ProviderRateLimits } from '../agent-usage/rate-limits/rate-limit-types'
import {
  accountsAfterInOrder,
  cooldownContradictedByReading,
  hasAccountAfter
} from './next-account-in-order'

it('answers whether an account follows the current one exactly as the ordered list does', () => {
  const rosters = [[], ['a'], ['b'], ['a', 'b'], ['b', 'a'], ['a', 'a'], ['a', 'b', 'a']]
  for (const ids of rosters) {
    const roster = ids.map((id) => ({ id }))
    for (const current of [null, undefined, '', 'a', 'c']) {
      expect(hasAccountAfter(roster, current)).toBe(
        accountsAfterInOrder(roster, current).length > 0
      )
    }
  }
})

it("drops a cooldown only when the account's own fresh reading shows room past it", () => {
  const now = 1_800_000_000_000
  const hour = 60 * 60_000
  const window = (usedPercent: number, hours: number, windowMinutes: number) => ({
    usedPercent,
    resetsAt: now + hours * hour,
    windowMinutes,
    resetDescription: null
  })
  const reading = (weeklyUsed: number): ProviderRateLimits => ({
    provider: 'claude',
    updatedAt: now,
    status: 'ok',
    error: null,
    session: window(5, 2, 300),
    weekly: window(weeklyUsed, 72, 10_080)
  })
  // Another account's reset, two days past this account's own weekly reset.
  expect(cooldownContradictedByReading(now + 120 * hour, reading(13), now)).toBe(true)
  // Its own reset, named to the hour.
  expect(cooldownContradictedByReading(now + 72.5 * hour, reading(13), now)).toBe(false)
  expect(cooldownContradictedByReading(now + 120 * hour, reading(100), now)).toBe(false)
  expect(
    cooldownContradictedByReading(now + 120 * hour, { ...reading(13), weekly: null }, now)
  ).toBe(false)
  expect(cooldownContradictedByReading(now + 120 * hour, null, now)).toBe(false)
  // A window that reset after the reading was taken: the reading no longer speaks for now.
  expect(
    cooldownContradictedByReading(
      now + 120 * hour,
      { ...reading(13), session: window(5, -0.1, 300) },
      now
    )
  ).toBe(false)
  // A default five-hour cooldown for a limit with no reset stays, even past every window.
  const soon = { ...reading(13), session: window(99, 0.5, 300), weekly: window(13, 1, 10_080) }
  expect(cooldownContradictedByReading(now + 5 * hour, soon, now)).toBe(false)
})
