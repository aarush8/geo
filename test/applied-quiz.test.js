import assert from 'node:assert/strict'
import test from 'node:test'
import { appliedQuestions, appliedTopics } from '../applied-questions.js'
import { appliedPool, beginAppliedQuiz, gradeAppliedAnswer, recordAppliedAnswer, appliedMisses } from '../applied-quiz.js'
import { dayNumber, placeById } from '../study.js'

const day = dayNumber(new Date(2026, 5, 10))

const germany = appliedQuestions.get('route-around-germany')
const suez = appliedQuestions.get('suez-southbound')

test('scenarios have gradable answers in their selected topics', () => {
  assert.ok(appliedPool('mixed').length > 30)
  const multiStep = appliedPool('multi-step')
  assert.ok(multiStep.some(({ id }) => id === germany.id))
  assert.ok(multiStep.every(({ solutions }) => solutions[0].length > 1))
  for (const [id, question] of appliedQuestions) {
    assert.equal(question.id, id)
    assert.ok(appliedTopics.has(question.topic))
    for (const route of question.solutions) {
      const names = route.map(placeId => placeById.get(placeId).name)
      assert.equal(route.length, question.solutions[0].length)
      assert.equal(gradeAppliedAnswer(question, names.join(', ')).correct, true)
    }
  }
})

test('route scoring accepts alternate shortest routes and checks order', () => {
  assert.deepEqual(gradeAppliedAnswer(germany, 'Switzerland, Austrai, Slovakia'), {
    correct: true, corrected: true, solution: ['CHE', 'AUT', 'SVK'],
  })
  assert.equal(gradeAppliedAnswer(germany, 'Italy → Austria → Czech Republic').correct, true)
  assert.equal(gradeAppliedAnswer(germany, 'Austria, Switzerland, Slovakia').correct, false)
  assert.equal(gradeAppliedAnswer(germany, 'Switzerland, Slovakia').correct, false)
  assert.equal(gradeAppliedAnswer(germany, 'Switzerland, , Slovakia'), null)
  assert.equal(gradeAppliedAnswer(suez, 'Red Sea, Mediterranean').correct, false)
  assert.equal(gradeAppliedAnswer(suez, 'Mediterranean, Red Sea').correct, true)
})

test('answer history survives a saved round and controls due and missed-only selection', () => {
  const history = {}
  const round = { topic: 'mixed', ids: [suez.id, germany.id], index: 0, results: {} }
  assert.equal(recordAppliedAnswer(round, history, 'Red Sea, Mediterranean', day).correct, false)
  assert.equal(recordAppliedAnswer(round, history, 'Mediterranean, Red Sea', day), null)
  assert.deepEqual(history[suez.id], { attempts: 1, streak: 0, due: day + 1 })
  round.index++
  assert.equal(recordAppliedAnswer(round, history, 'Italy, Austria, Slovakia', day).correct, true)
  const reopened = JSON.parse(JSON.stringify(round))
  assert.equal(reopened.results[suez.id].submitted, 'Red Sea, Mediterranean')
  assert.deepEqual(appliedMisses(reopened), [suez.id])
  const next = beginAppliedQuiz('shipping', 5, history, day + 1)
  assert.equal(next.ids[0], suez.id)
  assert.ok(next.ids.every(id => appliedQuestions.get(id).topic === 'shipping'))
  assert.deepEqual(beginAppliedQuiz('mixed', 5, history, day, appliedMisses(reopened)).ids, [suez.id])
})
