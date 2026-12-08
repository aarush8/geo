import assert from 'node:assert/strict'
import test from 'node:test'
import {
  beginQuiz, beginSession, countriesByRegion, countryById, dayNumber, featuresByDeck, gradeAnswer,
  makePlan, newState, placeById, planDeferral, progress, queueFor, quizRecall, savePlan,
} from '../study.js'

const now = new Date(2026, 5, 10, 9).getTime()
const today = dayNumber(new Date(now))
const correct = { grade: 'correct' }

test('full quizzes cover the selected deck once and short quizzes start with due places', () => {
  const state = newState()
  const world = beginQuiz(state, 'world', 195, today, now)
  assert.equal(world.questionCount, 195)
  assert.deepEqual(new Set(world.steps.map(({ id }) => id)), new Set(countryById.keys()))
  for (const [scope, places] of [...countriesByRegion, ...featuresByDeck]) {
    const quiz = beginQuiz(state, scope, places.length, today, now)
    assert.deepEqual(new Set(quiz.steps.map(({ id }) => id)), new Set(places.map(({ id }) => id)))
  }
  state.cards.AUS = { introduced: today - 20, stage: 3, due: today - 1, difficulty: 1 }
  const short = beginQuiz(state, 'world', 10, today, now)
  assert.equal(short.steps.length, 10)
  assert.equal(short.steps[0].id, 'AUS')
})

test('a missed-places round asks only the previous misses in its deck', () => {
  const state = newState()
  state.cards.AUS = { stage: 3, due: today }
  const quiz = beginQuiz(state, 'oceania', 3, today, now, ['NZL', 'FJI', 'USA', 'NZL'])
  assert.equal(quiz.questionCount, 2)
  assert.deepEqual(new Set(quiz.steps.map(({ id }) => id)), new Set(['NZL', 'FJI']))
})

test('a due quiz answer advances shared retention and a miss brings the place back sooner', () => {
  const state = newState()
  for (const { id } of countriesByRegion.get('oceania')) {
    if (id !== 'NZL') state.cards[id] = { introduced: today - 10, stage: 3, due: today + 4 }
  }
  state.cards.AUS = { introduced: today - 10, stage: 2, due: today, lastReviewDay: today - 4 }
  const plan = makePlan(state, 'oceania', 1, today, ['NZL'])
  savePlan(state, 'oceania', plan, today)
  assert.equal(planDeferral(state, 'oceania'), 1)
  state.session = beginSession('oceania', queueFor(state, 'oceania', today, now))
  state.quiz = beginQuiz(state, 'oceania', 1, today, now)
  quizRecall(state, gradeAnswer('Austrailia', placeById.get('AUS')), today, now)
  assert.equal(state.quiz.feedback.corrected, true)
  assert.deepEqual(state.quiz.results, { AUS: true })
  assert.equal(state.cards.AUS.stage, 3)
  assert.equal(plan.deferredUnlocked, true)
  assert.equal(state.session, null)
  assert.deepEqual(queueFor(state, 'oceania', today, now).fresh, ['NZL'])

  const record = structuredClone(state.cards.AUS)
  const earlyQuiz = { scope: 'world', steps: [{ id: 'AUS' }], results: {} }
  state.quiz = structuredClone(earlyQuiz)
  quizRecall(state, correct, today + 1, now)
  quizRecall(state, { grade: 'incorrect' }, today + 1, now)
  assert.deepEqual(state.cards.AUS, record)
  assert.deepEqual(state.quiz.results, { AUS: true })

  state.quiz = structuredClone(earlyQuiz)
  quizRecall(state, gradeAnswer('New Zealand', placeById.get('AUS')), today + 1, now)
  assert.deepEqual(state.quiz.results, { AUS: false })
  assert.equal(state.quiz.steps.length, 1)
  assert.equal(state.cards.AUS.stage, 0)
  assert.equal(state.cards.AUS.due, today + 2)
  assert.equal(state.cards.AUS.confusions.NZL, 1)
})

test('new quiz places update the applicable decks and clear duplicate introductions', () => {
  const state = newState()
  savePlan(state, 'oceania', makePlan(state, 'oceania', 1, today), today)
  const queue = queueFor(state, 'oceania', today, now)
  state.session = beginSession('oceania', queue)
  const id = queue.fresh[0]
  state.quiz = { scope: 'world', steps: [{ id }], results: {} }
  quizRecall(state, { grade: 'incorrect' }, today, now)
  assert.equal(progress(state, 'oceania').seen, 1)
  assert.equal(state.cards[id].planned, true)
  assert.equal(state.cards[id].sameDay.readyAt, now + 20 * 60_000)
  assert.ok(!queueFor(state, 'oceania', today, now).fresh.includes(id))
  assert.ok(state.session.steps.every(step => step.id !== id))
  assert.equal(state.session.newCount, queue.fresh.length - 1)

  state.quiz = beginQuiz(state, 'oceans', 5, today, now)
  const ocean = state.quiz.steps[0].id
  quizRecall(state, correct, today, now)
  assert.equal(progress(state, 'oceans').seen, 1)
  assert.equal(state.featureCards[ocean].stage, 1)
  assert.equal(state.cards[ocean], undefined)
  assert.ok(queueFor(state, 'oceans', today + 1, now).due.includes(ocean))
})
