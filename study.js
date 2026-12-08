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

export function makePlan(state, region, days, today) {
  const ids = (countriesByRegion.get(region) ?? worldOrder)
    .filter(country => !state.cards[country.id])
    .map(country => country.id)
  return { days, ids, start: today }
}

export function planQuota(plan, day) {
  const { learningDays } = pace(plan.days)
  const elapsed = Math.min(learningDays, Math.max(0, day - plan.start + 1))
  return Math.ceil(plan.ids.length * elapsed / learningDays)
}

export function planNew(plan, cards, today) {
  const seen = plan.ids.filter(id => cards[id]).length
  const allowed = Math.max(0, planQuota(plan, today) - seen)
  return plan.ids.filter(id => !cards[id]).slice(0, allowed)
}

export function savePlan(state, region, plan, today) {
  state.plans[region] = plan
  const session = state.session
  if (!session?.steps.length || featureDeckById.has(session.scope)) return

  const queue = queueFor(state, session.scope, today)
  const available = new Set(queue.fresh)
  const removed = new Set()
  session.steps = session.steps.filter(step => {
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
  if (!session.steps.length && !Object.keys(session.recalled).length) state.session = null
}

export function progress(state, scope) {
  const deck = deckFor(scope)
  const cards = cardsFor(state, scope)
  const records = deck.map(place => cards[place.id]).filter(Boolean)
  return {
    total: deck.length,
    seen: records.length,
    retained: records.filter(record => record.stage >= 3).length,
  }
}

export function queueFor(state, scope, today, now = Date.now()) {
  const deck = deckFor(scope)
  const cards = cardsFor(state, scope)
  const regularDue = deck
    .filter(({ id }) => cards[id]?.due <= today)
    .sort((a, b) => reviewPriority(cards[b.id], today) - reviewPriority(cards[a.id], today) ||
      cards[a.id].due - cards[b.id].due)
    .map(({ id }) => id)
  const plans = featureDeckById.has(scope) ? [] :
    scope ? [state.plans[scope] ?? state.plans.world].filter(Boolean) : Object.values(state.plans)
  const scheduled = plans.map(plan => ({ plan, ids: planNew(plan, cards, today) }))
  const planned = new Set(scheduled.flatMap(({ ids }) => ids))
  const oneDayPlans = scheduled.filter(({ plan }) => plan.days === 1 && plan.start === today)
  const oneDay = new Set(oneDayPlans.flatMap(({ ids }) => ids))
  const sameDay = new Set(deck.filter(({ id }) => {
    const card = cards[id]
    return card?.due > today && card.sameDay?.day === today &&
      Number.isFinite(card.sameDay.readyAt) && card.sameDay.readyAt <= now
  }).map(({ id }) => id))
  const shortBlock = oneDayPlans.length > 0 || sameDay.size > 0 ||
    scheduled.some(({ plan, ids }) => plan.days === 1 && ids.length)
  const allDue = pairConfusions([...sameDay, ...regularDue], cards)
  const due = shortBlock ? allDue.slice(0, oneDayBlockSize) : allDue
  const hasUnfinishedPlan = plans.some(plan => plan.ids.some(id => !cards[id]))
  const introduced = deck.filter(({ id }) => (
    cards[id]?.introduced === today && !cards[id].planned
  )).length
  const available = Math.max(0, dailyNew - introduced - Math.floor(regularDue.length / 4))
  const plannedHere = deck.filter(({ id }) => planned.has(id)).map(({ id }) => id)
  const availableNew = hasUnfinishedPlan
    ? [...plannedHere.filter(id => oneDay.has(id)), ...plannedHere.filter(id => !oneDay.has(id))]
    : deck.filter(({ id }) => !cards[id]).slice(0, available).map(({ id }) => id)
  const fresh = shortBlock ? availableNew.slice(0, oneDayBlockSize) : availableNew
  return { due, fresh, planned, oneDay, sameDay, shortBlock }
}

export function nextSameDayReview(state, scope, today, now = Date.now()) {
  const cards = cardsFor(state, scope)
  const next = Math.min(...deckFor(scope).map(({ id }) => cards[id]?.sameDay)
    .filter(review => review?.day === today && review.readyAt > now)
    .map(review => review.readyAt))
  return Number.isFinite(next) ? next : null
}

export function nextReview(state, scope, today) {
  const cards = cardsFor(state, scope)
  const next = Math.min(...deckFor(scope).map(({ id }) => cards[id]?.due ?? Infinity)
    .filter(day => day > today))
  return Number.isFinite(next) ? next : null
}

export function beginSession(scope, queue) {
  const steps = queue.due.map(id => ({ id, kind: 'recall', sameDay: queue.sameDay?.has(id) }))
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

export function introduce(state, today) {
  const session = state.session
  const { id, planned, oneDay } = session.steps.shift()
  if (featureDeckById.has(session.scope)) state.featureCards ??= {}
  const cards = cardsFor(state, session.scope)
  if (cards[id]) return
  cards[id] = { introduced: today, due: today, stage: 0, planned }
  if (oneDay) cards[id].sameDay = { day: today, round: 0, readyAt: null }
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

export function recall(state, answer, today, now = Date.now()) {
  const session = state.session
  const { id, retry, sameDay } = session.steps[0]
  const card = cardsFor(state, session.scope)[id]
  const correct = answer.grade !== 'incorrect'
  const withinDay = sameDay && card.introduced === today
  const spaced = !withinDay && !retry && card.lastReviewDay !== today
  const interval = updateSpacing(card, today, correct, spaced)
  const guess = answer.countryId ?? answer.featureId
  if (!correct && guess) {
    card.confusions ??= {}
    card.confusions[guess] = (card.confusions[guess] ?? 0) + 1
  }
  const checkpoint = card.sameDay
  if (checkpoint && !retry) {
    const delay = withinDay ? secondSameDayGap : firstSameDayGap
    const readyAt = now + delay
    if (checkpoint.day !== today || checkpoint.round >= 1 || dayNumber(new Date(readyAt)) !== today) {
      delete card.sameDay
    } else {
      if (withinDay) checkpoint.round++
      checkpoint.readyAt = readyAt
    }
  }
  session.results[id] = correct
  if (!retry) session.recalled[id] = true
  const retryNumber = session.steps[0].retryNumber ?? Number(Boolean(retry))
  const retryScheduled = !correct && retryNumber < 2
  if (retryScheduled) {
    session.steps.splice(Math.min(4, session.steps.length), 0, {
      id, kind: 'recall', retry: true, retryNumber: retryNumber + 1, sameDay,
    })
    session.retries++
  }
  session.feedback = { correct, corrected: answer.grade === 'corrected', interval }
  if (!correct && guess) session.feedback.guess = guess
  if (retryScheduled) session.feedback.retryScheduled = true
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
