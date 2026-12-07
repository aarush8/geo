import assert from 'node:assert/strict'
import test from 'node:test'
import { beginSession, countryById, gradeAnswer, newState, recall } from '../study.js'

test('minor typos count as correct when they identify one country', () => {
  const australia = countryById.get('AUS')
  for (const typo of ['austrailia', 'australai', 'australa', 'austrelia']) {
    assert.deepEqual(gradeAnswer(typo, australia), { grade: 'corrected' }, typo)
  }
  assert.equal(gradeAnswer('the Côte d’Ivoire', countryById.get('CIV')).grade, 'correct')
  assert.equal(gradeAnswer('U.A.E.', countryById.get('ARE')).grade, 'correct')
})

test('another country or a typo that could name multiple countries is wrong', () => {
  const iran = countryById.get('IRN')
  assert.deepEqual(gradeAnswer('Iraq', iran), { grade: 'incorrect', countryId: 'IRQ' })
  assert.deepEqual(gradeAnswer('Irap', iran), { grade: 'incorrect' })
  assert.deepEqual(gradeAnswer('Irap', countryById.get('IRQ')), { grade: 'incorrect' })
  assert.deepEqual(gradeAnswer('Austria', countryById.get('AUS')), { grade: 'incorrect', countryId: 'AUT' })
  assert.deepEqual(gradeAnswer('Itaaly', countryById.get('AUS')), { grade: 'incorrect', countryId: 'ITA' })
})

test('corrected answers advance the review interval without a retry', () => {
  const state = newState()
  const today = 20_000
  state.cards.AUS = { introduced: today - 1, due: today, stage: 1 }
  state.session = beginSession('oceania', { due: ['AUS'], fresh: [] })
  recall(state, gradeAnswer('austrailia', countryById.get('AUS')), today)
  assert.equal(state.session.results.AUS, true)
  assert.equal(state.session.retries, 0)
  assert.deepEqual(state.session.feedback, { correct: true, corrected: true, interval: 3 })
  assert.equal(state.cards.AUS.due, today + 3)
})

test('incorrect feedback saves an identifiable guess for the map', () => {
  const state = newState()
  const today = 20_000
  state.cards.AUS = { introduced: today - 1, due: today, stage: 1 }
  state.session = beginSession('oceania', { due: ['AUS'], fresh: [] })
  recall(state, gradeAnswer('France', countryById.get('AUS')), today)
  assert.equal(state.session.feedback.guess, 'FRA')
  assert.equal(state.session.retries, 1)
  assert.equal(state.cards.AUS.due, today + 1)
})
