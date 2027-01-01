import assert from 'node:assert/strict'
import test from 'node:test'
import { Turn } from '../src/engine/turn.js'

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const make = (more = {}) => { const heard = []; const t = new Turn({ hold: async () => { heard.push('[notice]'); await wait(5) }, say: async (x) => { heard.push(x); await wait(5) }, ...more }); return { t, heard } }

test('the notice comes before any word, and once per turn', async () => {
  const { t, heard } = make(); t.signing(); t.words('a', [{ start: 0, text: 'I already ordered.', status: 'final' }]); t.signing(); await wait(30)
  assert.deepEqual(heard, ['[notice]', 'I already ordered.'])
})
test('only phrases that will not change are spoken, each one once, and never cut in half', async () => {
  const { t, heard } = make(); t.signing()
  t.words('a', [{ start: 0, text: 'I already', status: 'final' }, { start: 2, text: 'order', status: 'tentative' }])
  t.words('a', [{ start: 0, text: 'I already', status: 'final' }, { start: 2, text: 'ordered pizza', status: 'final' }])
  t.words('a', [{ start: 0, text: 'I already', status: 'final' }, { start: 2, text: 'ordered pizza', status: 'final' }], true); await wait(40)
  assert.deepEqual(heard, ['[notice]', 'I already ordered pizza'])
})
test('the floor is kept until hands are down, text has arrived and all was said', async () => {
  const { t } = make(); t.signing(); await wait(15); assert.equal(t.open, true)
  t.idle(); await wait(5); assert.equal(t.open, true, 'the text is still on its way')
  t.words('a', [{ start: 0, text: 'Hi' }], true); assert.equal(t.open, true, 'still speaking'); await wait(20); assert.equal(t.open, false)
})
test('with "check first" nothing is said until it is approved, and it can be corrected', async () => {
  const { t, heard } = make({ check: true }); t.signing(); t.words('a', [{ start: 0, text: 'Half pinapple' }], true); t.idle(); await wait(20)
  assert.deepEqual(heard, ['[notice]']); assert.equal(t.open, true); t.approve('Half pineapple.'); await wait(20); assert.deepEqual(heard, ['[notice]', 'Half pineapple.']); assert.equal(t.open, false)
})
test('a voice that fails does not block the next phrase', async () => {
  const heard = []; const t = new Turn({ hold: async () => {}, say: async (x) => { if (x === 'one') throw new Error('no'); heard.push(x) } }); t.signing()
  t.words('a', [{ start: 0, text: 'one' }], true); await wait(5); t.words('b', [{ start: 0, text: 'two' }], true); t.idle(); await wait(20); assert.deepEqual(heard, ['two']); assert.equal(t.open, false)
})
