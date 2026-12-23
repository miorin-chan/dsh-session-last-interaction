import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TURN_ENDED_KEY } from '../lib/turn-ended.js'

/** Capture the module registration the browser module loader would receive. */
let registration
globalThis.window = { __ModuleLoader__: { load(entry) { registration = entry } } }
await import('../client.js')

assert.equal(registration.id, '@miorin/dsh-session-last-interaction')
const plugin = registration.factory()

/**
 * The parts of DSH's session service this plugin touches: times move forward only, and a refresh
 * replaces each row with the Host's own time.
 */
function fakeSessions(rows, { phase = 'ready', ignore = false } = {}) {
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
