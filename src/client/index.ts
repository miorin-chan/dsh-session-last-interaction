/**
 * Browser half of `dsh-session-last-interaction`.
 *
 * Every list row already carries the Host projection. This module moves the row's `updatedAt`
 * forward to that turn end, so the sidebar label, the hover card and the recent order all agree.
 *
 * `ISessions` offers no way to change a row's time. The concrete service behind `ctx.sessions` has
 * `handleSessionActivity`, the entry point for DSH's own `api-session/activity` event, which only
 * ever moves a time forward. When it is missing, DSH's own times stay and one warning is logged.
 * Sending the time a row already has changes nothing but still publishes the list, which redraws the
 * sidebar; `label-clock.ts` uses that to keep “now” and “5min” current.
 * See docs/IMPLEMENTATION.md.
 */
import type { Context } from '@deepseek-ai/cordis'
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { TURN_ENDED_KEY, isTurnEndedAt } from '../lib/turn-ended.js'
import { startLabelClock } from './label-clock'

interface ActivitySink {
  handleSessionActivity(sessionId: SessionId, updatedAt: number): void
}

function hasActivitySink(sessions: ISessions): sessions is ISessions & ActivitySink {
  return typeof (sessions as Partial<ActivitySink>).handleSessionActivity === 'function'
}

export const inject = ['sessions'] satisfies (keyof Context)[]
type PluginContext = Pick<Context, (typeof inject)[number] | 'effect'>

export function apply(ctx: PluginContext): void {
  const { sessions } = ctx
  if (!hasActivitySink(sessions)) {
    console.warn('[dsh-session-last-interaction] this DSH version has no session activity entry point; times are unchanged')
    return
  }

  ctx.effect(() => {
    /** Times sent but not yet visible. Without it, a row that ignored an update would be retried forever. */
    const sent = new Map<SessionId, number>()
    const sync = () => {
      const { ids, byId } = sessions.list.getSnapshot()
      for (const id of ids) {
        const row = byId[id]
        const endedAt = row?.projectionValues?.[TURN_ENDED_KEY]
        if (row === undefined || !isTurnEndedAt(endedAt) || endedAt === null || endedAt <= row.updatedAt) {
          sent.delete(id)
        } else if (sent.get(id) !== endedAt) {
          sent.set(id, endedAt)
          sessions.handleSessionActivity(id, endedAt)
        }
      }
    }

    const unsubscribe = sessions.list.subscribe(sync)
    // Rows loaded before the plugin was enabled lack the projection.
    if (sessions.list.getSnapshot().phase === 'ready') void sessions.refresh()
    sync()
    const stopClock = startLabelClock(sessions.list, (id, updatedAt) => { sessions.handleSessionActivity(id, updatedAt) })
    return () => {
      stopClock()
      unsubscribe()
      // A fresh list brings DSH's own times back.
      void sessions.refresh()
    }
  }, 'dsh-session-last-interaction: list times')
}
