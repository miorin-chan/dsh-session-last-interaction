import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TURN_ENDED_KEY, applyTurnEnded, isTurnEndedAt } from '../lib/turn-ended.js'
import * as host from '../index.js'

test('only the end of a turn moves the time', () => {
  const inside = ['turn/start', 'user/message', 'step/start', 'assistant/message', 'tool/call', 'tool/result', 'step/end', 'session/title']
  for (const type of inside) assert.equal(applyTurnEnded(100, { type, time: 200 }), 100, type)
  assert.equal(applyTurnEnded(100, { type: 'turn/end', time: 200 }), 200)
  assert.equal(applyTurnEnded(null, { type: 'turn/end', time: 200 }), 200)
})

test('stopped, failed and interrupted turns count as ended', () => {
  for (const kind of ['completed', 'aborted', 'error', 'max-tokens', 'interrupted']) {
    assert.equal(applyTurnEnded(null, { type: 'turn/end', time: 7, data: { turn: 1, reason: { kind } } }), 7, kind)
  }
})

test('accepts null and epoch times, and rejects anything else', () => {
  for (const value of [null, 0, 1_798_000_000_000]) assert.ok(isTurnEndedAt(value))
  for (const value of [undefined, -1, NaN, Infinity, '100', {}]) assert.ok(!isTurnEndedAt(value))
})

test('the Host registers one projection that list rows carry', async () => {
  const registered = []
  await host.apply({ sessionProjections: { register: async definition => { registered.push(definition) } } })
  assert.equal(registered.length, 1)
  const [definition] = registered
  assert.equal(definition.key, TURN_ENDED_KEY)
  assert.equal(definition.init(), null)
  assert.equal(definition.wire.view(5), 5)
  assert.notEqual(definition.wire.summary, false, 'an excluded key never reaches the sidebar')
  assert.equal(definition.stateSchema.parse(5), 5)
  assert.deepEqual(definition.stateSchema.safeParse(null), { success: true, data: null })
  assert.throws(() => definition.stateSchema.parse('5'), /turn end time/)
  assert.equal(definition.stateSchema.safeParse(-1).success, false)
})

test('a registration conflict reaches DSH instead of being swallowed', async () => {
  const conflict = new Error('incompatible stateVersion')
  await assert.rejects(host.apply({ sessionProjections: { register: () => Promise.reject(conflict) } }), conflict)
})
