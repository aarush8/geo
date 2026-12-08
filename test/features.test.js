import assert from 'node:assert/strict'
import test from 'node:test'
import {
  beginSession, dayNumber, featureDecks, featuresByDeck, gradeAnswer, introduce, makePlan,
  newState, placeById, progress, queueFor, recall, savePlan,
} from '../study.js'

const today = dayNumber(new Date(2026, 5, 10, 9))
const correct = { grade: 'correct' }

test('feature decks, reviews, and geography plans stay separate', () => {
  const state = newState()
  assert.deepEqual(featureDecks.map(deck => featuresByDeck.get(deck.id).length), [50, 5, 33, 24])
  savePlan(state, 'world', makePlan(state, 'world', 14, today), today)
  const queue = queueFor(state, 'oceans', today)
  assert.equal(queue.fresh.length, 5)
  state.session = beginSession('oceans', queue)
  for (let i = 0; i < 4; i++) introduce(state, today)
  recall(state, correct, today)
  const ocean = queue.fresh[0]
  assert.equal(state.featureCards[ocean].stage, 1)
  assert.equal(state.cards[ocean], undefined)
  assert.equal(progress(state, 'oceans').seen, 4)
  assert.equal(progress(state).seen, 0)
  assert.ok(!state.plans.world.ids.includes(ocean))
  assert.ok(queueFor(state, 'oceans', today + 1).due.includes(ocean))
  assert.ok(!queueFor(state, null, today + 1).due.includes(ocean))
  assert.deepEqual(gradeAnswer('Indian', placeById.get(ocean)), {
    grade: 'incorrect', featureId: 'oceans-indian-ocean',
  })
})

test('long successful gaps earn additional spacing and difficult cards return sooner', () => {
  const baseline = { introduced: today - 30, due: today - 10, stage: 2, intervalDays: 5, lastReviewDay: today - 15 }
  function review(overrides, result = correct) {
    const state = newState()
    state.cards.AUS = { ...baseline, ...overrides }
    state.session = beginSession('oceania', queueFor(state, 'oceania', today))
    recall(state, result, today)
    return state.cards.AUS
  }
  const longRecall = review({})
  const onTimeRecall = review({ due: today, lastReviewDay: today - 5 })
  const difficult = review({ difficulty: 0.8 })
  assert.ok(longRecall.due > onTimeRecall.due)
  assert.ok(difficult.due < longRecall.due)
  assert.equal(review({}, { grade: 'incorrect' }).due, today + 1)
})

test('due priorities use recent errors, then put confusable places together', () => {
  const state = newState()
  state.cards = {
    AUS: { stage: 2, due: today, difficulty: 0.8, confusions: { FJI: 2 } },
    NZL: { stage: 2, due: today, difficulty: 0.4 },
    FJI: { stage: 2, due: today },
  }
  assert.deepEqual(queueFor(state, 'oceania', today).due, ['AUS', 'FJI', 'NZL'])
  state.cards.FJI.due++
  assert.deepEqual(queueFor(state, 'oceania', today).due, ['AUS', 'NZL'])
})

test('two unsuccessful retries leave a next-day review and no extra trials', () => {
  const state = newState()
  state.cards.AUS = { stage: 2, due: today, introduced: today - 5 }
  state.session = beginSession('oceania', { due: ['AUS'], fresh: [] })
  const answer = gradeAnswer('New Zealand', placeById.get('AUS'))
  for (let attempt = 0; attempt < 3; attempt++) {
    recall(state, answer, today)
    state.session.steps.shift()
  }
  assert.deepEqual(state.session.steps, [])
  assert.equal(state.session.retries, 2)
  assert.equal(state.cards.AUS.confusions.NZL, 3)
  assert.equal(state.cards.AUS.due, today + 1)
})
