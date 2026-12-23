import assert from 'node:assert/strict'
import { afterEach, beforeEach, mock, test } from 'node:test'
import { TURN_ENDED_KEY } from '../lib/turn-ended.js'

/** Capture the module registration the browser module loader would receive. */
let registration
globalThis.window = { __ModuleLoader__: { load(entry) { registration = entry } } }
await import('../client.js')

assert.equal(registration.id, '@miorin/dsh-session-last-interaction')
const plugin = registration.factory()

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR

/** The page the label clock runs in: a shown or hidden document, and time that only moves when a test says so. */
let page
beforeEach(() => {
  page = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  globalThis.document = page
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 })
})
afterEach(() => { mock.timers.reset() })

/** Node's mock clock jumps to the end of a tick before running timers, so a repeating timer needs small steps. */
function advance(ms) {
  for (let left = ms; left > 0; left -= 1000) mock.timers.tick(Math.min(left, 1000))
}

function show(visibilityState) {
  page.visibilityState = visibilityState
  page.dispatchEvent(new Event('visibilitychange'))
}

/**
 * The parts of DSH's session service this plugin touches: times move forward only, and a refresh
 * replaces each row with the Host's own time.
 */
function fakeSessions(input, { phase = 'ready', ignore = false } = {}) {
  const rows = Object.fromEntries(Object.entries(input).map(([id, row]) => [id, { id, ...row }]))
  const listeners = new Set()
  const native = structuredClone(rows)
  const calls = []
  let refreshes = 0
  let state
  const publish = (next) => {
    state = { phase, ids: Object.keys(next).filter(id => !next[id].child), byId: next }
    for (const listener of [...listeners]) listener()
  }
  publish(rows)
  return {
    calls,
    listeners,
    get refreshes() { return refreshes },
    time: id => state.byId[id].updatedAt,
    set(id, patch) { publish({ ...state.byId, [id]: { ...state.byId[id], ...patch } }) },
    service: {
      list: {
        getSnapshot: () => state,
        subscribe(listener) {
          listeners.add(listener)
          return () => listeners.delete(listener)
        },
      },
      handleSessionActivity(id, updatedAt) {
        calls.push([id, updatedAt])
        const row = state.byId[id]
        publish({ ...state.byId, [id]: ignore || updatedAt <= row.updatedAt ? { ...row } : { ...row, updatedAt } })
      },
      async refresh() {
        refreshes++
        publish(Object.fromEntries(Object.entries(state.byId)
          .map(([id, row]) => [id, { ...row, updatedAt: native[id].updatedAt }])))
      },
    },
  }
}

function start(sessions) {
  const disposers = []
  plugin.apply({ sessions, effect(install) { disposers.push(install()) } })
  return () => { for (const dispose of disposers) dispose() }
}

const row = (updatedAt, endedAt, extra = {}) => ({ updatedAt, projectionValues: { [TURN_ENDED_KEY]: endedAt }, ...extra })

test('needs only the session service', () => {
  assert.deepEqual([...plugin.inject], ['sessions'])
})

test('a finished reply moves its row, and a newer message is left alone', () => {
  const sessions = fakeSessions({ done: row(100, 500), replying: row(900, 500), fresh: row(100, null), old: { updatedAt: 100 } })
  start(sessions.service)
  assert.equal(sessions.time('done'), 500)
  assert.equal(sessions.time('replying'), 900)
  assert.equal(sessions.time('fresh'), 100)
  assert.equal(sessions.time('old'), 100)
})

test('the time moves again when the next turn ends', () => {
  const sessions = fakeSessions({ a: row(100, 200) })
  start(sessions.service)
  sessions.set('a', { updatedAt: 300 })
  assert.equal(sessions.time('a'), 300)
  sessions.set('a', { projectionValues: { [TURN_ENDED_KEY]: 400 } })
  assert.equal(sessions.time('a'), 400)
})

test('a list refresh does not lose the time', async () => {
  const sessions = fakeSessions({ a: row(100, 500) })
  start(sessions.service)
  await sessions.service.refresh()
  assert.equal(sessions.time('a'), 500)
})

test('invalid projection values are ignored', () => {
  const sessions = fakeSessions({ a: row(100, '500'), b: row(100, Infinity) })
  start(sessions.service)
  assert.deepEqual(sessions.calls, [])
})

test('subagents outside the list are never sent', () => {
  const sessions = fakeSessions({ child: row(0, 500, { child: true }) })
  start(sessions.service)
  assert.deepEqual(sessions.calls, [])
})

test('a host that ignores the update is asked once, not forever', () => {
  const sessions = fakeSessions({ a: row(100, 500) }, { ignore: true, phase: 'pending' })
  start(sessions.service)
  sessions.set('a', {})
  assert.deepEqual(sessions.calls, [['a', 500]])
})

test('enabling mid-session fetches the projection; startup waits for the first list', () => {
  const live = fakeSessions({ a: row(100, 500) })
  start(live.service)
  assert.equal(live.refreshes, 1)
  const booting = fakeSessions({}, { phase: 'pending' })
  start(booting.service)
  assert.equal(booting.refreshes, 0)
})

test('disabling restores the times DSH reports', () => {
  const sessions = fakeSessions({ a: row(100, 500) })
  const stop = start(sessions.service)
  assert.equal(sessions.time('a'), 500)
  stop()
  assert.equal(sessions.listeners.size, 0)
  assert.equal(sessions.time('a'), 100)
})

test('without the activity entry point, DSH keeps its own times and one warning is logged', (t) => {
  const warn = t.mock.method(console, 'warn', () => {})
  const sessions = fakeSessions({ a: row(100, 500) })
  const { list, refresh } = sessions.service
  start({ list, refresh })
  assert.equal(sessions.time('a'), 100)
  assert.equal(sessions.listeners.size, 0)
  assert.equal(warn.mock.callCount(), 1)
})

const dated = (updatedAt, extra = {}) => ({ updatedAt, blank: false, ...extra })

test('an idle list is redrawn every minute without changing any time', () => {
  const sessions = fakeSessions({ a: dated(0) }, { phase: 'pending' })
  start(sessions.service)
  advance(MINUTE - 1)
  assert.deepEqual(sessions.calls, [])
  advance(1)
  assert.deepEqual(sessions.calls, [['a', 0]])
  advance(2 * MINUTE)
  assert.equal(sessions.calls.length, 3)
  assert.equal(sessions.time('a'), 0)
})

test('many recent sessions share one redraw a minute, on the newest one\'s minute', () => {
  mock.timers.setTime(10 * MINUTE)
  const rows = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`s${i}`, dated(8 * MINUTE + i * 1000)]))
  const sessions = fakeSessions(rows, { phase: 'pending' })
  start(sessions.service)
  advance(28_999)
  assert.equal(sessions.calls.length, 0)
  advance(1)
  assert.equal(sessions.calls.length, 1)
  advance(5 * MINUTE)
  assert.equal(sessions.calls.length, 6)
})

test('older labels are redrawn only when their hour or day changes', () => {
  mock.timers.setTime(10 * DAY)
  const hours = fakeSessions({ a: dated(10 * DAY - 2 * HOUR) }, { phase: 'pending' })
  const days = fakeSessions({ a: dated(7 * DAY) }, { phase: 'pending' })
  start(hours.service)
  start(days.service)
  advance(HOUR - 1)
  assert.equal(hours.calls.length, 0)
  advance(1)
  assert.equal(hours.calls.length, 1)
  advance(DAY - HOUR - 1)
  assert.equal(days.calls.length, 0)
  advance(1)
  assert.equal(days.calls.length, 1)
})

test('a list drawn after an hour changed is not drawn again for it', () => {
  mock.timers.setTime(DAY)
  const rows = { newest: dated(DAY - 3 * HOUR), older: dated(DAY - 5 * HOUR + 30_000) }
  const quiet = fakeSessions(rows, { phase: 'pending' }), busy = fakeSessions(rows, { phase: 'pending' })
  start(quiet.service)
  start(busy.service)
  advance(40_000)
  busy.set('newest', {})
  advance(20_000)
  assert.deepEqual(quiet.calls, [['older', rows.older.updatedAt]])
  assert.deepEqual(busy.calls, [])
})

test('a hidden page is left alone and caught up once when shown', () => {
  const sessions = fakeSessions({ a: dated(0) }, { phase: 'pending' })
  start(sessions.service)
  show('hidden')
  sessions.set('a', {})
  advance(5 * MINUTE)
  assert.deepEqual(sessions.calls, [])
  show('visible')
  assert.deepEqual(sessions.calls, [['a', 0]])
  show('hidden')
  show('visible')
  assert.equal(sessions.calls.length, 1)
})

test('blank sessions and an empty list start no timer', () => {
  const sessions = fakeSessions({ draft: dated(0, { blank: true }) }, { phase: 'pending' })
  start(sessions.service)
  advance(HOUR)
  assert.deepEqual(sessions.calls, [])
})

test('disabling stops the clock', () => {
  const sessions = fakeSessions({ a: dated(0) }, { phase: 'pending' })
  const stop = start(sessions.service)
  stop()
  advance(HOUR)
  show('visible')
  assert.deepEqual(sessions.calls, [])
})
