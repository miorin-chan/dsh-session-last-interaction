/**
 * Keeps the sidebar's relative times moving while nothing else happens.
 *
 * DSH words “now” and “5min” when it draws the list and has no timer of its own, so the words freeze
 * once the list goes quiet, usually right after a reply ends. This module checks once a minute and asks
 * for a redraw only when some row would read differently.
 */
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'

/** The part of `ctx.sessions.list` the clock reads. */
interface SessionList {
  getSnapshot(): SessionListState
  subscribe(listener: () => void): () => void
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/**
 * When the label of `time`, drawn at `drawnAt`, next reads differently. DSH counts whole minutes, then hours,
 * then days, all from `time` itself. Its months and years also turn on whole days, so one step covers them.
 */
function labelChangesAt(time: number, drawnAt: number): number {
  const age = Math.max(0, drawnAt - time)
  const step = age < HOUR ? MINUTE : age < DAY ? HOUR : DAY
  return time + (Math.floor(age / step) + 1) * step
}

/**
 * Watch the list until the returned function is called.
 * @param redraw - Publishes the list again; it receives a row and the time that row already has.
 */
export function startLabelClock(list: SessionList, redraw: (id: SessionId, updatedAt: number) => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  let drawnAt = Date.now()

  /** A blank row shows no time. */
  const dated = () => {
    const { ids, byId } = list.getSnapshot()
    return ids.map(id => byId[id]).filter(row => row?.blank === false)
  }
  /** Wake as the newest row turns a minute older, so its label is exact and others lag by less than a minute. */
  const schedule = () => {
    clearTimeout(timer)
    timer = undefined
    if (document.visibilityState === 'hidden') return
    const newest = dated().reduce((latest, row) => Math.max(latest, row.updatedAt), -Infinity)
    if (newest === -Infinity) return
    timer = setTimeout(check, MINUTE - Math.max(0, Date.now() - newest) % MINUTE)
  }
  const check = () => {
    const now = Date.now()
    const stale = dated().find(row => labelChangesAt(row.updatedAt, drawnAt) <= now)
    // A redraw publishes the list, which schedules the next check. A host that ignores it is not asked again.
    if (stale === undefined) schedule()
    else redraw(stale.id, stale.updatedAt)
  }
  const drawn = () => {
    drawnAt = Date.now()
    schedule()
  }
  const visibility = () => {
    if (document.visibilityState === 'hidden') schedule()
    else check()
  }

  const unsubscribe = list.subscribe(drawn)
  document.addEventListener('visibilitychange', visibility)
  schedule()
  return () => {
    unsubscribe()
    document.removeEventListener('visibilitychange', visibility)
    clearTimeout(timer)
  }
}
