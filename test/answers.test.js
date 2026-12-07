import assert from 'node:assert/strict'
import test from 'node:test'
import { beginSession, countryById, gradeAnswer, newState, recall } from '../study.js'

test('minor typos count as correct when they identify one country', () => {
  const australia = countryById.get('AUS')
  for (const typo of ['austrailia', 'australai', 'australa', 'austrelia']) {
    assert.equal(gradeAnswer(typo, australia), 'corrected', typo)
  }
  assert.equal(gradeAnswer('the Côte d’Ivoire', countryById.get('CIV')), 'correct')
  assert.equal(gradeAnswer('U.A.E.', countryById.get('ARE')), 'correct')
})

test('another country or a typo that could name multiple countries is wrong', () => {
  const iran = countryById.get('IRN')
  assert.equal(gradeAnswer('Iraq', iran), 'incorrect')
  assert.equal(gradeAnswer('Irap', iran), 'incorrect')
  assert.equal(gradeAnswer('Irap', countryById.get('IRQ')), 'incorrect')
  assert.equal(gradeAnswer('Austria', countryById.get('AUS')), 'incorrect')
})

test('corrected answers advance the review interval without a retry', () => {
  const state = newState()
  const today = 20_000
  state.cards.AUS = { introduced: today - 1, due: today, stage: 1 }
  state.session = beginSession('oceania', { due: ['AUS'], fresh: [] })
  const grade = gradeAnswer('austrailia', countryById.get('AUS'))
  recall(state, grade !== 'incorrect', today, grade === 'corrected')
  assert.equal(state.session.results.AUS, true)
  assert.equal(state.session.retries, 0)
  assert.deepEqual(state.session.feedback, { correct: true, corrected: true, interval: 3 })
  assert.equal(state.cards.AUS.due, today + 3)
})
