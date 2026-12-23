/**
 * Host half of `dsh-session-last-interaction`.
 *
 * DSH derives a Session's list time from the latest user message alone. This module records
 * when the latest turn ended, as a session projection: DSH folds it over the event log,
 * checkpoints it at every `turn/end`, and sends it to clients with each list row.
 */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-session-projection'
import type { ZodType } from 'zod'
import { TURN_ENDED_KEY, applyTurnEnded, isTurnEndedAt, type TurnEndedAt } from '../lib/turn-ended.js'

export const inject = ['sessionProjections'] as const

/** The registry only calls `parse` and `safeParse`, so the Host needs no bundled zod. */
const schema = {
  parse(value: unknown): TurnEndedAt {
    if (!isTurnEndedAt(value)) throw new TypeError('Expected a turn end time in epoch milliseconds, or null')
    return value
  },
  safeParse(value: unknown) {
    return isTurnEndedAt(value)
      ? { success: true as const, data: value }
      : { success: false as const, error: new TypeError('Expected a turn end time in epoch milliseconds, or null') }
  },
} as unknown as ZodType<TurnEndedAt>

/** The registration belongs to this plugin's fiber, so disabling the plugin releases it. */
export async function apply(ctx: Context): Promise<void> {
  await ctx.sessionProjections.register<typeof TURN_ENDED_KEY, TurnEndedAt>({
    key: TURN_ENDED_KEY,
    stateSchema: schema,
    stateVersion: 1,
    init: () => null,
    apply: applyTurnEnded,
    wire: { viewSchema: schema, view: state => state },
  })
}
