import { appliedQuestions } from './applied-questions.js'
import { gradeAnswer, placeById } from './study.js'

export function appliedPool(topic) {
  const questions = [...appliedQuestions.values()]
  if (topic === 'mixed') return questions
  if (topic === 'multi-step') return questions.filter(({ solutions }) => solutions[0].length > 1)
  return questions.filter(question => question.topic === topic)
}

export function beginAppliedQuiz(topic, count, history, today, retryIds) {
  const allowed = retryIds && new Set(retryIds)
  const candidates = appliedPool(topic).filter(({ id }) => !allowed || allowed.has(id))
    .map(({ id }) => ({ id, tiebreak: Math.random(), review: history?.[id] }))
  const priority = review => !review ? 1 : review.due <= today ? 0 : 2
  candidates.sort((a, b) => priority(a.review) - priority(b.review) ||
    (a.review?.due ?? today) - (b.review?.due ?? today) || a.tiebreak - b.tiebreak)
  return { topic, ids: candidates.slice(0, count).map(({ id }) => id), index: 0, results: {} }
}

function answerParts(raw) {
  return raw.trim().split(/\s*(?:[,;\n/]|→|->)\s*/u)
}

export function gradeAppliedAnswer(question, raw) {
  const parts = answerParts(raw)
  const size = question.solutions[0].length
  if (parts.some(part => !part.trim())) return null
  if (parts.length !== size) return { correct: false }

  for (const solution of question.solutions) {
    const grades = solution.map((id, index) => gradeAnswer(parts[index], placeById.get(id)).grade)
    if (grades.every(grade => grade !== 'incorrect')) {
      return { correct: true, corrected: grades.includes('corrected'), solution }
    }
  }
  return { correct: false }
}

export function recordAppliedAnswer(round, history, raw, today, skipped = false) {
  const id = round.ids[round.index]
  if (!id || Object.hasOwn(round.results, id)) return null
  const result = skipped ? { correct: false, skipped: true } : gradeAppliedAnswer(appliedQuestions.get(id), raw)
  if (!result) return null

  const previous = history[id] ?? { attempts: 0, streak: 0, due: today }
  let { streak, due } = previous
  if (!result.correct) {
    streak = 0
    due = today + 1
  } else if (due <= today) {
    streak = Math.min(6, streak + 1)
    due = today + 2 ** (streak - 1)
  }
  history[id] = { attempts: previous.attempts + 1, streak, due }
  round.results[id] = !result.correct && !skipped ? { ...result, submitted: raw.trim() } : result
  return round.results[id]
}

export function appliedMisses(round) {
  return round?.ids.filter(id => round.results[id] && !round.results[id].correct) ?? []
}
