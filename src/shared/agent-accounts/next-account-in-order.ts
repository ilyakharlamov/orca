import type { ProviderRateLimits } from '../agent-usage/rate-limits/rate-limit-types'
import { spentLimitWindowsUntil } from '../agent-usage/rate-limits/rate-limit-spent-windows'
import { DEFAULT_ACCOUNT_COOLDOWN_MS } from '../settings/host-owned-settings'

/** Candidates after `currentId` in saved order, wrapping around to earlier accounts. */
export function accountsAfterInOrder<T extends { id: string }>(
  ordered: readonly T[],
  currentId: string | null | undefined
): T[] {
  const index = currentId ? ordered.findIndex((account) => account.id === currentId) : -1
  if (index < 0) {
    return ordered.filter((account) => account.id !== currentId)
  }
  return [...ordered.slice(index + 1), ...ordered.slice(0, index)]
}

/** `accountsAfterInOrder(...).length > 0` without building the list. */
export function hasAccountAfter(
  ordered: readonly { id: string }[],
  currentId: string | null | undefined
): boolean {
  const index = currentId ? ordered.findIndex((account) => account.id === currentId) : -1
  return index >= 0 ? ordered.length > 1 : ordered.some((account) => account.id !== currentId)
}

/** Undefined is unknown or room, null is known spent with no reset. Paid overage adds no room. */
export function subscriptionSpentUntil(
  reading: ProviderRateLimits | null,
  modelWindow: 'fableWeekly' | undefined,
  now: number
): number | null | undefined {
  if (reading?.status !== 'ok') {
    return undefined
  }
  return spentLimitWindowsUntil(
    [reading.session, reading.weekly, reading.monthly, modelWindow && reading[modelWindow]],
    Number.POSITIVE_INFINITY,
    now
  )
}

// Limit notices name the reset to the hour; a reading's own reset may fall just before it.
const COOLDOWN_RESET_SLACK_MS = 60 * 60 * 1000

/** A saved cooldown that outlasts every window of the account's own fresh reading, while that
 *  reading shows room, cannot be this account's limit: it was charged to the wrong account. Only a
 *  cooldown past any session limit or default cooldown counts, and only against a reading whose
 *  windows have not reset since it was taken. */
export function cooldownContradictedByReading(
  until: number,
  reading: ProviderRateLimits | null,
  now: number
): boolean {
  if (
    until <= now + DEFAULT_ACCOUNT_COOLDOWN_MS + COOLDOWN_RESET_SLACK_MS ||
    reading?.status !== 'ok' ||
    typeof reading.weekly?.resetsAt !== 'number' ||
    subscriptionSpentUntil(reading, 'fableWeekly', now) !== undefined
  ) {
    return false
  }
  let latestReset = 0
  for (const window of [reading.session, reading.weekly, reading.monthly, reading.fableWeekly]) {
    if (typeof window?.resetsAt === 'number' && Number.isFinite(window.resetsAt)) {
      if (window.resetsAt <= now) {
        return false
      }
      latestReset = Math.max(latestReset, window.resetsAt)
    }
  }
  return until > latestReset + COOLDOWN_RESET_SLACK_MS
}

/** Until when an account with this fresh reading stays out: its cooldown, unless the reading
 *  contradicts it, or later while the reading shows a window spent. Undefined is now. */
export function freshReadingBlockedUntil(
  cooldown: number | undefined,
  reading: ProviderRateLimits,
  now: number
): number | undefined {
  const until =
    cooldown !== undefined && cooldownContradictedByReading(cooldown, reading, now)
      ? undefined
      : cooldown
  const spent = subscriptionSpentUntil(reading, undefined, now)
  return typeof spent === 'number' && Number.isFinite(spent) && spent > now
    ? Math.max(until ?? spent, spent)
    : until
}
