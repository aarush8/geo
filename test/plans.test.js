import assert from 'node:assert/strict'
import test from 'node:test'
import {
  beginSession, countriesByRegion, countryById, dayNumber, introduce, makePlan, newState,
  nextSameDayReview, oneDayBlockSize, queueFor, recall, savePlan,
} from '../study.js'

const morning = new Date(2026, 5, 1, 9).getTime()
const today = dayNumber(new Date(morning))
const minute = 60_000

function finishBlock(state, now) {
  while (state.session.steps.length) {
    if (state.session.steps[0].kind === 'learn') introduce(state, today)
    else {
      recall(state, { grade: 'correct' }, today, now)
      state.session.steps.shift()
    }
  }
}

test('an all-continents plan covers the world in small one-day blocks', () => {
  const state = newState()
  const plan = makePlan(state, 'world', 1, today)
  savePlan(state, 'world', plan, today)
  assert.equal(plan.ids.length, 195)
  assert.equal(new Set(plan.ids.map(id => countryById.get(id).region)).size, 6)

  let queue = queueFor(state, 'world', today, morning)
  const initial = queue.fresh
  assert.equal(initial.length, oneDayBlockSize)
  assert.equal(new Set(initial.map(id => countryById.get(id).region)).size, 6)
  assert.ok(queueFor(state, 'africa', today, morning).fresh.every(id => countryById.get(id).region === 'africa'))
  while (queue.fresh.length) {
    state.session = beginSession('world', queue)
    finishBlock(state, morning)
    queue = queueFor(state, 'world', today, morning)
  }
  assert.equal(Object.keys(state.cards).length, 195)
})

test('world and continent plans share progress and do not duplicate a queue', () => {
  const state = newState()
  const world = makePlan(state, 'world', 14, today)
  savePlan(state, 'world', world, today)
  savePlan(state, 'africa', makePlan(state, 'africa', 14, today), today)
  const queue = queueFor(state, undefined, today, morning)
  assert.equal(queue.fresh.length, new Set(queue.fresh).size)
  assert.ok(queue.fresh.length > queueFor(state, 'world', today, morning).fresh.length)
  state.session = beginSession(null, queue)
  finishBlock(state, morning)
  assert.ok(world.ids.some(id => state.cards[id]))
  assert.ok(state.plans.africa.ids.some(id => state.cards[id]))
})

test('same-day checkpoints become due after their gaps and preserve tomorrow’s review', () => {
  const state = newState()
  for (const { id } of countriesByRegion.get('oceania')) {
    if (id !== 'AUS') state.cards[id] = { introduced: today - 1, due: today + 3, stage: 2 }
  }
  savePlan(state, 'oceania', makePlan(state, 'oceania', 1, today), today)
  state.session = beginSession('oceania', queueFor(state, 'oceania', today, morning))
  finishBlock(state, morning)

  const firstReview = morning + 20 * minute
  assert.equal(nextSameDayReview(state, 'oceania', today, morning), firstReview)
  assert.deepEqual(queueFor(state, 'oceania', today, firstReview - 1).due, [])
  state.session = beginSession('oceania', queueFor(state, 'oceania', today, firstReview))
  assert.deepEqual(state.session.steps.map(({ id }) => id), ['AUS'])
  finishBlock(state, firstReview)
  assert.equal(state.cards.AUS.stage, 1)

  const secondReview = firstReview + 120 * minute
  assert.equal(nextSameDayReview(state, 'oceania', today, firstReview), secondReview)
  state.session = beginSession('oceania', queueFor(state, 'oceania', today, secondReview))
  finishBlock(state, secondReview)
  assert.equal(state.cards.AUS.sameDay, undefined)
  assert.equal(state.cards.AUS.due, today + 1)
  assert.equal(state.cards.AUS.stage, 1)
})

test('a late-night block falls through to the ordinary next-day review', () => {
  const state = newState()
  const late = new Date(2026, 5, 1, 23, 55).getTime()
  state.plans.oceania = { days: 1, start: today, ids: ['AUS'] }
  state.session = beginSession('oceania', queueFor(state, 'oceania', today, late))
  finishBlock(state, late)
  assert.equal(nextSameDayReview(state, 'oceania', today, late), null)
  assert.deepEqual(queueFor(state, 'oceania', today + 1, late + 20 * minute).due, ['AUS'])
})
