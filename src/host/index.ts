/**
 * Host half of `dsh-session-last-interaction`.
 *
 * DSH derives a Session's list time from the latest user message alone. This module records
 * when the latest turn ended, as a session projection: DSH folds it over the event log,
 * checkpoints it at every `turn/end`, and sends it to clients with each list row.
 */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-session-projection'
import { defineZodLikeSchema } from '@miorin/dsh-plugin-knobs-ui/host'
import type { ZodType } from 'zod'
import { TURN_ENDED_KEY, applyTurnEnded, isTurnEndedAt, type TurnEndedAt } from '../lib/turn-ended.js'

export const inject = ['sessionProjections'] satisfies (keyof Context)[]
type PluginContext = Pick<Context, (typeof inject)[number]>

/** The registry only calls `parse` and `safeParse`, so the Host needs no bundled zod. */
const schema = defineZodLikeSchema<TurnEndedAt, ZodType<TurnEndedAt>>({
  parse(value: unknown): TurnEndedAt {
    if (!isTurnEndedAt(value)) throw new TypeError('Expected a turn end time in epoch milliseconds, or null')
    return value
  },
  guard: isTurnEndedAt,
  message: 'Expected a turn end time in epoch milliseconds, or null',
})

/** The registration belongs to this plugin's fiber, so disabling the plugin releases it. */
export async function apply(ctx: PluginContext): Promise<void> {
  await ctx.sessionProjections.register<typeof TURN_ENDED_KEY, TurnEndedAt>({
    key: TURN_ENDED_KEY,
    stateSchema: schema,
    stateVersion: 1,
    init: () => null,
    apply: applyTurnEnded,
    wire: { viewSchema: schema, view: state => state },
  })
}
