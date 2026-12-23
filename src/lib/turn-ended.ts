import type { SessionEvent } from '@deepseek-ai/dsh-session/types'

/** Projection key shared by the Host unit and the Client reader. */
export const TURN_ENDED_KEY = 'dshSessionLastInteraction.turnEndedAt' as const

/** Epoch milliseconds when the latest turn ended, or `null` before the first turn ends. */
export type TurnEndedAt = number | null

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionMap {
    'dshSessionLastInteraction.turnEndedAt': TurnEndedAt
  }
}

export function isTurnEndedAt(value: unknown): value is TurnEndedAt {
  return value === null || (typeof value === 'number' && Number.isFinite(value) && value >= 0)
}

/**
 * Keep only the end of a turn. Every end reason counts, including a stop or an error.
 * User messages stay with DSH's own `lastPromptAt`; events inside a turn never move the time.
 */
export function applyTurnEnded(state: TurnEndedAt, event: Pick<SessionEvent, 'type' | 'time'>): TurnEndedAt {
  return event.type === 'turn/end' ? event.time : state
}
