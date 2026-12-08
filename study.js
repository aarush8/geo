import { countries } from './catalog.js'
import { features } from './feature-catalog.js'

export const regions = [
  { id: 'africa', name: 'Africa' },
  { id: 'asia', name: 'Asia' },
  { id: 'europe', name: 'Europe' },
  { id: 'north-america', name: 'North America' },
  { id: 'south-america', name: 'South America' },
  { id: 'oceania', name: 'Oceania' },
]

export const regionById = new Map(regions.map(region => [region.id, region]))
export const countryById = new Map(countries.map(country => [country.id, country]))
export const placeById = new Map([...countries, ...features].map(place => [place.id, place]))
export const featureDecks = [
  { id: 'states', name: 'U.S. states', unit: 'state', plural: 'states' },
  { id: 'oceans', name: 'Oceans', unit: 'ocean', plural: 'oceans' },
  { id: 'seas', name: 'Seas & gulfs', unit: 'body of water', plural: 'bodies of water' },
  { id: 'lakes', name: 'Major lakes', unit: 'lake', plural: 'lakes' },
]
export const featureDeckById = new Map(featureDecks.map(deck => [deck.id, deck]))
export const featuresByDeck = new Map(featureDecks.map(({ id }) => [
  id, features.filter(feature => feature.category === id),
]))
export const countriesByRegion = new Map(regions.map(({ id }) => [
  id, countries.filter(country => country.region === id),
]))

const worldOrder = []
for (let index = 0; index < countries.length; index++) {
  for (const deck of countriesByRegion.values()) {
    if (deck[index]) worldOrder.push(deck[index])
  }
}

const intervals = [1, 3, 7, 14, 30, 60]
const dailyNew = 8
const retainedStage = 3
export const oneDayBlockSize = 12
const firstSameDayGap = 20 * 60_000
const secondSameDayGap = 120 * 60_000

function deckFor(scope) {
  return featuresByDeck.get(scope) ?? countriesByRegion.get(scope) ?? worldOrder
}

export function cardsFor(state, scope) {
  return featureDeckById.has(scope) ? (state.featureCards ?? {}) : state.cards
}

function reviewPriority(card, today) {
  const interval = card.intervalDays ?? intervals[Math.max(0, card.stage - 1)]
  return (today - card.due) / interval + (card.difficulty ?? 0)
}

function pairConfusions(ids, cards) {
  const remaining = new Set(ids)
  const ordered = []
  for (const id of ids) {
    if (!remaining.delete(id)) continue
    ordered.push(id)
    let partner
    let strongest = 0
    for (const candidate of remaining) {
      const confusion = (cards[id].confusions?.[candidate] ?? 0) + (cards[candidate].confusions?.[id] ?? 0)
      if (confusion > strongest) {
        partner = candidate
        strongest = confusion
      }
    }
    if (partner) {
      ordered.push(partner)
      remaining.delete(partner)
    }
  }
  return ordered
}

export function dayNumber(date = new Date()) {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000
}

export function formatDay(day, options = { month: 'short', day: 'numeric' }) {
  return new Intl.DateTimeFormat(undefined, { ...options, timeZone: 'UTC' })
    .format(new Date(day * 86_400_000))
}

export function newState() {
  return { version: 1, cards: {}, featureCards: {}, plans: {}, session: null }
}

export function pace(days) {
  const reviewDays = Math.min(3, Math.floor(days / 5))
  return { learningDays: days - reviewDays, reviewDays }
}

export function makePlan(state, region, days, today, defer = []) {
  const deck = deckFor(region)
  const existing = state.plans[region]
  const keepSchedule = existing?.days === days
  const ids = keepSchedule ? existing.ids : deck.filter(({ id }) => !state.cards[id]).map(({ id }) => id)
  const requested = new Set(defer)
  const deferredIds = deck.filter(({ id }) => requested.has(id)).map(({ id }) => id)
  return { days, ids, start: keepSchedule ? existing.start : today, ...(deferredIds.length ? { deferredIds } : {}) }
}

export function planDeferral(state, scope) {
  const plan = state.plans[scope]
  if (!plan?.deferredIds?.length || plan.deferredUnlocked) return 0
  const deferred = new Set(plan.deferredIds)
  return deckFor(scope).filter(({ id }) => !deferred.has(id) && !isRetained(state.cards[id])).length
}

function isRetained(card) {
  return (card?.stage ?? 0) >= retainedStage
}

function plansFor(state, scope) {
  if (featureDeckById.has(scope)) return []
  if (!scope) return Object.entries(state.plans)
  const planScope = state.plans[scope] ? scope : 'world'
  const plan = state.plans[planScope]
  return plan ? [[planScope, plan]] : []
}

function deferredFor(state, plans) {
  return new Set(plans.flatMap(([scope, plan]) => planDeferral(state, scope) ? plan.deferredIds : []))
}

export function priorityPlanIds(plan) {
  const deferred = new Set(plan.deferredIds)
  return plan.ids.filter(id => !deferred.has(id))
}

export function planQuota(plan, day) {
  const { learningDays } = pace(plan.days)
  const elapsed = Math.min(learningDays, Math.max(0, day - plan.start + 1))
  return Math.ceil(priorityPlanIds(plan).length * elapsed / learningDays)
}

export function planNew(plan, cards, today, deferred = new Set()) {
  const priority = priorityPlanIds(plan)
  const seen = priority.filter(id => cards[id]).length
  const allowed = Math.max(0, planQuota(plan, today) - seen)
  return [
    ...priority.filter(id => !cards[id] && !deferred.has(id)).slice(0, allowed),
    ...plan.ids.filter(id => plan.deferredIds?.includes(id) && !cards[id] && !deferred.has(id)),
  ]
}

export function savePlan(state, region, plan, today) {
  const previous = state.plans[region]
  state.plans[region] = plan
  if (plan.deferredIds?.length && (!planDeferral(state, region) ||
    (previous?.deferredUnlocked && previous.deferredIds.join() === plan.deferredIds.join()))) {
    plan.deferredUnlocked = true
  }
  const session = state.session
  if (!session?.steps.length || featureDeckById.has(session.scope)) return

  const queue = queueFor(state, session.scope, today)
  const available = new Set(queue.fresh)
  const removed = new Set()
  const first = session.steps[0]
  session.steps = session.steps.filter(step => {
    if (queue.deferred.has(step.id)) {
      if (!state.cards[step.id]) removed.add(step.id)
      else if (step.sameDay !== undefined && !step.retry && !session.recalled[step.id]) session.reviewCount--
      return false
    }
    if (state.cards[step.id] || (region !== 'world' && countryById.get(step.id).region !== region)) return true
    if (available.has(step.id)) {
      if (step.kind === 'learn') {
        step.planned = queue.planned.has(step.id)
        step.oneDay = queue.oneDay.has(step.id)
      }
      return true
    }
    removed.add(step.id)
    return false
  })
  session.newCount -= removed.size
  if (session.steps[0] !== first) session.feedback = null
  if (!session.steps.length && !Object.keys(session.recalled).length) state.session = null
}

export function progress(state, scope) {
  const deck = deckFor(scope)
  const cards = cardsFor(state, scope)
  const records = deck.map(place => cards[place.id]).filter(Boolean)
  return {
    total: deck.length,
    seen: records.length,
    retained: records.filter(isRetained).length,
  }
}

export function queueFor(state, scope, today, now = Date.now()) {
  const deck = deckFor(scope)
  const cards = cardsFor(state, scope)
  const plans = plansFor(state, scope)
  const deferred = deferredFor(state, plans)
  const regularDue = deck
    .filter(({ id }) => !deferred.has(id) && cards[id]?.due <= today)
    .sort((a, b) => reviewPriority(cards[b.id], today) - reviewPriority(cards[a.id], today) ||
      cards[a.id].due - cards[b.id].due)
    .map(({ id }) => id)
  const scheduled = plans.map(([, plan]) => ({ plan, ids: planNew(plan, cards, today, deferred) }))
  const planned = new Set(scheduled.flatMap(({ ids }) => ids))
  const oneDayPlans = scheduled.filter(({ plan }) => plan.days === 1 && plan.start === today)
  const oneDay = new Set(oneDayPlans.flatMap(({ ids }) => ids))
  const sameDay = new Set(deck.filter(({ id }) => {
    return !deferred.has(id) && sameDayReviewDue(cards[id], today, now)
  }).map(({ id }) => id))
  const shortBlock = oneDayPlans.length > 0 || sameDay.size > 0 ||
    scheduled.some(({ plan, ids }) => plan.days === 1 && ids.length)
  const allDue = pairConfusions([...sameDay, ...regularDue], cards)
  const due = shortBlock ? allDue.slice(0, oneDayBlockSize) : allDue
  const hasUnfinishedPlan = plans.some(([, plan]) => plan.ids.some(id => !cards[id]))
  const introduced = deck.filter(({ id }) => (
    cards[id]?.introduced === today && !cards[id].planned
  )).length
  const available = Math.max(0, dailyNew - introduced - Math.floor(regularDue.length / 4))
  const plannedHere = deck.filter(({ id }) => planned.has(id)).map(({ id }) => id)
  const availableNew = hasUnfinishedPlan
    ? [...plannedHere.filter(id => oneDay.has(id)), ...plannedHere.filter(id => !oneDay.has(id))]
    : deck.filter(({ id }) => !cards[id] && !deferred.has(id)).slice(0, available).map(({ id }) => id)
  const fresh = shortBlock ? availableNew.slice(0, oneDayBlockSize) : availableNew
  return { due, fresh, planned, oneDay, sameDay, shortBlock, deferred }
}

export function nextSameDayReview(state, scope, today, now = Date.now()) {
  const cards = cardsFor(state, scope)
  const deferred = deferredFor(state, plansFor(state, scope))
  const next = Math.min(...deckFor(scope).filter(({ id }) => !deferred.has(id)).map(({ id }) => cards[id]?.sameDay)
    .filter(review => review?.day === today && review.readyAt > now)
    .map(review => review.readyAt))
  return Number.isFinite(next) ? next : null
}

export function nextReview(state, scope, today) {
  const cards = cardsFor(state, scope)
  const deferred = deferredFor(state, plansFor(state, scope))
  const next = Math.min(...deckFor(scope).filter(({ id }) => !deferred.has(id)).map(({ id }) => cards[id]?.due ?? Infinity)
    .filter(day => day > today))
  return Number.isFinite(next) ? next : null
}

export function beginSession(scope, queue) {
  const steps = queue.due.map(id => ({ id, kind: 'recall', sameDay: Boolean(queue.sameDay?.has(id)) }))
  const groupSize = 4
  for (let start = 0; start < queue.fresh.length; start += groupSize) {
    const group = queue.fresh.slice(start, start + groupSize)
    steps.push(...group.map(id => ({
      id, kind: 'learn', planned: queue.planned.has(id), oneDay: queue.oneDay?.has(id),
    })))
    steps.push(...group.map(id => ({ id, kind: 'recall' })))
  }
  return {
    scope, steps, newCount: queue.fresh.length, reviewCount: queue.due.length, shortBlock: queue.shortBlock,
    feedback: null, results: {}, recalled: {}, retries: 0,
  }
}

export function beginQuiz(state, scope, count, today, now = Date.now(), missedIds) {
  const cards = cardsFor(state, scope)
  const allowed = missedIds && new Set(missedIds)
  const ids = deckFor(scope).filter(({ id }) => !allowed || allowed.has(id)).map(({ id }) => id)
  for (let index = ids.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1))
    const id = ids[index]
    ids[index] = ids[other]
    ids[other] = id
  }
  if (count < ids.length) {
    const due = id => cards[id]?.due <= today || sameDayReviewDue(cards[id], today, now)
    ids.sort((a, b) => due(a) && due(b)
      ? reviewPriority(cards[b], today) - reviewPriority(cards[a], today)
      : Number(due(b)) - Number(due(a)))
  }
  const steps = ids.slice(0, count).map(id => ({ id, kind: 'recall' }))
  return {
    mode: 'quiz', scope, steps, questionCount: steps.length,
    feedback: null, results: {},
  }
}

function addCard(state, scope, id, today, planned, oneDay) {
  if (featureDeckById.has(scope)) state.featureCards ??= {}
  const cards = cardsFor(state, scope)
  if (cards[id]) return
  cards[id] = { introduced: today, due: today, stage: 0, planned }
  if (oneDay) cards[id].sameDay = { day: today, round: 0, readyAt: null }
}

export function introduce(state, today) {
  const { scope, steps } = state.session
  const { id, planned, oneDay } = steps.shift()
  addCard(state, scope, id, today, planned, oneDay)
}

function updateSpacing(card, today, correct, spaced) {
  const previousInterval = card.intervalDays ?? intervals[Math.max(0, card.stage - 1)]
  const previousDifficulty = card.difficulty ?? 0
  let interval = previousInterval
  if (!correct) {
    card.stage = 0
    card.difficulty = Math.min(1, previousDifficulty + 0.55)
    interval = 1
  } else if (spaced) {
    card.stage = Math.min(card.stage + 1, intervals.length)
    card.difficulty = previousDifficulty * 0.75
    const standard = intervals[card.stage - 1]
    const elapsed = today - (card.lastReviewDay ?? today)
    const longerGap = Math.round(Math.min(elapsed, previousInterval * 2) * 1.4)
    const adjustedGap = Math.round(Math.max(standard, longerGap) * (1 - 0.65 * card.difficulty))
    interval = card.stage === 1 ? 1 : Math.min(180, Math.max(1, adjustedGap))
  } else if (card.stage === 0) {
    card.stage = 1
    interval = 1
  }

  card.intervalDays = interval
  if (spaced) card.lastReviewDay = today
  if (!correct || spaced || card.due <= today) card.due = today + interval
  return card.due - today
}

function sameDayReviewDue(card, today, now) {
  return card?.due > today && card.sameDay?.day === today &&
    Number.isFinite(card.sameDay.readyAt) && card.sameDay.readyAt <= now
}

function recordRecall(state, scope, step, answer, today, now, early = false) {
  const { id, retry, sameDay } = step
  const card = cardsFor(state, scope)[id]
  const correct = answer.grade !== 'incorrect'
  const withinDay = sameDay && card.introduced === today
  const spaced = !withinDay && !retry && card.lastReviewDay !== today
  const wasRetained = isRetained(card)
  const interval = early && correct ? card.due - today : updateSpacing(card, today, correct, spaced)
  if (!wasRetained && isRetained(card) && !featureDeckById.has(scope)) {
    for (const [scope, plan] of Object.entries(state.plans)) {
      if (plan.deferredIds?.length && !plan.deferredUnlocked && !planDeferral(state, scope)) plan.deferredUnlocked = true
    }
  }
  const guess = answer.countryId ?? answer.featureId
  if (!correct && guess) {
    card.confusions ??= {}
    card.confusions[guess] = (card.confusions[guess] ?? 0) + 1
  }
  const checkpoint = card.sameDay
  if (checkpoint && !retry && !early) {
    const delay = withinDay ? secondSameDayGap : firstSameDayGap
    const readyAt = now + delay
    if (checkpoint.day !== today || checkpoint.round >= 1 || dayNumber(new Date(readyAt)) !== today) {
      delete card.sameDay
    } else {
      if (withinDay) checkpoint.round++
      checkpoint.readyAt = readyAt
    }
  }
  const feedback = { correct, corrected: answer.grade === 'corrected', interval }
  if (!correct && guess) feedback.guess = guess
  return feedback
}

export function recall(state, answer, today, now = Date.now()) {
  const session = state.session
  const step = session.steps[0]
  const { id, retry, sameDay } = step
  const feedback = recordRecall(state, session.scope, step, answer, today, now)
  session.results[id] = feedback.correct
  if (!retry) session.recalled[id] = true
  const retryNumber = step.retryNumber ?? Number(Boolean(retry))
  if (!feedback.correct && retryNumber < 2) {
    session.steps.splice(Math.min(4, session.steps.length), 0, {
      id, kind: 'recall', retry: true, retryNumber: retryNumber + 1, sameDay,
    })
    session.retries++
    feedback.retryScheduled = true
  }
  session.feedback = feedback
}

export function quizRecall(state, answer, today, now = Date.now()) {
  const quiz = state.quiz
  const step = quiz.steps[0]
  if (!step || Object.hasOwn(quiz.results, step.id)) return
  const { id } = step
  const { scope } = quiz
  const feature = featureDeckById.has(scope)
  if (!cardsFor(state, scope)[id]) {
    const plans = feature ? [] : Object.entries(state.plans).filter(([region, plan]) =>
      plan.ids.includes(id) && !(plan.deferredIds?.includes(id) && planDeferral(state, region)))
    addCard(state, scope, id, today, plans.length > 0,
      plans.some(([, plan]) => plan.days === 1 && plan.start === today))
  }
  const card = cardsFor(state, scope)[id]
  const sameDay = sameDayReviewDue(card, today, now)
  const early = card.due > today && !sameDay
  quiz.feedback = recordRecall(state, scope, { id, sameDay }, answer, today, now, early)
  quiz.results[id] = quiz.feedback.correct

  const practice = state.session
  if (!practice?.steps.length || feature !== featureDeckById.has(practice.scope) || practice.recalled[id]) return
  const matching = practice.steps.filter(item => item.id === id)
  if (!matching.length) return
  if (matching.some(item => item.sameDay !== undefined) || !practice.newCount) practice.reviewCount--
  else practice.newCount--
  practice.steps = practice.steps.filter(item => item.id !== id)
  if (!practice.steps.length && !Object.keys(practice.recalled).length) state.session = null
}

function normalize(text) {
  return text.toLowerCase().normalize('NFD')
    .replace(/\p{M}/gu, '').replace(/&/g, 'and').replace(/[^a-z]/g, '')
}

const answerNames = new Map([['countries', countries], ...featuresByDeck].map(([category, places]) => [
  category, new Map(places.map(({ id, name, aliases }) => [id, [name, ...aliases].map(normalize)])),
]))

function oneEditAway(first, second) {
  if (Math.abs(first.length - second.length) > 1) return false
  const [short, long] = first.length <= second.length ? [first, second] : [second, first]
  let index = 0
  while (index < short.length && short[index] === long[index]) index++

  if (short.length !== long.length) return short.slice(index) === long.slice(index + 1)
  if (index === short.length) return false
  if (short.slice(index + 1) === long.slice(index + 1)) return true
  return short[index] === long[index + 1] && short[index + 1] === long[index] &&
    short.slice(index + 2) === long.slice(index + 2)
}

export function gradeAnswer(guess, place) {
  const namesById = answerNames.get(place.category ?? 'countries')
  const idField = place.category ? 'featureId' : 'countryId'
  const normalized = normalize(guess)
  const candidates = normalized.startsWith('the') ? [normalized, normalized.slice(3)] : [normalized]
  if (candidates.some(answer => namesById.get(place.id).includes(answer))) {
    return { grade: 'correct' }
  }

  for (const [id, names] of namesById) {
    if (candidates.some(answer => names.includes(answer))) return { grade: 'incorrect', [idField]: id }
  }

  let correction
  for (const [id, names] of namesById) {
    if (!candidates.some(answer => answer.length >= 3 &&
        names.some(name => name.length >= 4 && oneEditAway(answer, name)))) continue
    if (correction) return { grade: 'incorrect' }
    correction = id
  }
  if (correction === place.id) return { grade: 'corrected' }
  if (correction) return { grade: 'incorrect', [idField]: correction }
  return { grade: 'incorrect' }
}
