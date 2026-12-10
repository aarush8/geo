import {
  regions, regionById, countryById, countriesByRegion, dayNumber, formatDay,
  newState, pace, makePlan, planQuota, savePlan, progress, queueFor, nextReview, beginSession,
  planDeferral, priorityPlanIds,
  introduce, recall, beginQuiz, quizRecall, gradeAnswer, oneDayBlockSize, nextSameDayReview,
  cardsFor, featureDecks, featureDeckById, featuresByDeck, placeById,
} from './study.js'
import { getGeography, paintMap } from './map.js'
import { compactMaps, setupMapFocus, setupPopup, typeIntoMapInput } from './map-layout.js'
import { mountExplore } from './explore.js'
import { appliedQuestions, appliedTopics } from './applied-questions.js'
import { appliedPool, beginAppliedQuiz, recordAppliedAnswer, appliedMisses } from './applied-quiz.js'
import {
  countActivity, logActivity, logPromptActivity, noteAnswerEdit, noteMapReady, readActivity, showPrompt,
} from './activity.js'

const storageKey = 'meridian-study-v1'
const main = document.querySelector('main')
const todayTemplate = main.innerHTML
const dialog = document.querySelector('#plan-dialog')
const planForm = document.querySelector('#plan-form')
const planDeferralPicker = document.querySelector('#plan-deferral')
const planCountryFilter = document.querySelector('#plan-country-filter')
const planCountryOptions = document.querySelector('#plan-country-options')
const dateLabel = document.querySelector('#today-date')
const mobileNavigation = document.querySelector('#mobile-navigation')
const mobileMenu = document.querySelector('.mobile-menu')
mobileNavigation.append(document.querySelector('.navigation').cloneNode(true))
setupPopup(mobileNavigation, mobileMenu)
mobileNavigation.addEventListener('click', event => {
  if (event.target.closest('[data-nav]')) mobileNavigation.close()
})
const mapFocus = setupMapFocus(main, enabled => {
  logActivity('map_focus_changed', { enabled, route: main.dataset.page })
})
let state = readState()
let today = dayNumber()
let focusReturn
let practiceView = {}
let quizView = {}
let reviewTimer
let advanceTimer
let lastRoute
let explorer

const icon = (name, className = '') => `<svg class="icon ${className}" aria-hidden="true"><use href="#i-${name}"/></svg>`
const silhouette = id => `<svg class="silhouette" aria-hidden="true"><use href="assets/continents.svg#${id}"/></svg>`
const plural = (number, word) => `${number} ${number === 1 ? word : word + 's'}`
const countryCount = number => `${number} ${number === 1 ? 'country' : 'countries'}`
const heading = (title, copy = '') => `<div class="page-heading"><h1>${title}</h1>${copy ? `<p>${copy}</p>` : ''}</div>`
const back = (href, label) => `<a class="back-link" href="${href}">${icon('back')}${label}</a>`
const reviewLabel = day => day === today ? 'Due today' : day < today ? 'Review overdue' : `Review ${formatDay(day)}`
const planName = id => id === 'world' ? 'All continents' : regionById.get(id)?.name
const scopeName = id => featureDeckById.get(id)?.name ?? planName(id) ?? 'World'
const placeCount = (scope, number) => {
  const deck = featureDeckById.get(scope)
  return deck ? `${number} ${number === 1 ? deck.unit : deck.plural}` : countryCount(number)
}
const formatTime = time => new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(time)

function readState() {
  try {
    const raw = localStorage.getItem(storageKey)
    if (!raw) return newState()
    const saved = JSON.parse(raw)
    if (saved?.version === 1 && saved.cards && saved.plans) return saved
  } catch {
    markStorageUnavailable()
  }
  return newState()
}

function markStorageUnavailable() {
  const status = document.querySelector('#storage-status')
  status.classList.add('storage-error')
  status.innerHTML = '<span></span>Local save unavailable'
  status.setAttribute('role', 'status')
}

function save() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state))
  } catch {
    markStorageUnavailable()
  }
}

function readRoute() {
  const [route, id] = (location.hash.slice(1) || 'today').split('/')
  if (route === 'features') return [route, featureDeckById.has(id) ? id : undefined]
  if (route === 'quiz') return [route, ['play', 'applied', 'applied-play'].includes(id) ? id : undefined]
  return ['today', 'continents', 'plans', 'method', 'practice', 'data', 'explore'].includes(route)
    ? [route, regionById.has(id) || (route === 'plans' && id === 'world') ? id : undefined] : ['today']
}

function go(route) {
  if (location.hash === '#' + route) render(true)
  else location.hash = route
}

function activeSession() {
  return state.session?.steps.length ? state.session : null
}

function currentExercise() {
  return main.dataset.page === 'quiz' ? state.quiz : state.session
}

function canResume(session, scope) {
  return session && (scope ? session.scope === scope : !featureDeckById.has(session.scope))
}

function identifySession(session, startedAtMs = null) {
  if (session.id) return
  Object.assign(session, { id: crypto.randomUUID(), stepIndex: 0, startedAtMs })
}

function sessionActivity(session) {
  const counts = session.mode === 'quiz' ? {
    mode: 'quiz', questionCount: session.questionCount, reviewedCount: Object.keys(session.results).length,
  } : {
    newCount: session.newCount, reviewCount: session.reviewCount,
    reviewedCount: Object.keys(session.recalled).length, retryCount: session.retries,
  }
  return {
    sessionId: session.id,
    scope: session.scope ?? 'world',
    stepIndex: session.stepIndex,
    ...counts,
    remainingSteps: session.steps.length,
    startedAtMs: session.startedAtMs,
  }
}

function startButton(scope, queue) {
  const session = activeSession()
  const resume = canResume(session, scope)
  if (!(resume || queue.due.length || queue.fresh.length)) return ''
  return `<button class="button button-primary" type="button" data-action="start" data-region="${scope || ''}">
    ${resume ? 'Resume practice' : 'Start practice'} ${icon('arrow')}</button>`
}

function emptyQueueCopy(scope) {
  const sameDay = nextSameDayReview(state, scope, today)
  if (sameDay !== null) return `Next review today at ${formatTime(sameDay)}.`
  const next = nextReview(state, scope, today)
  if (next !== null) return `Next review ${next === today + 1 ? 'tomorrow' : formatDay(next)}.`
  return 'Check back tomorrow for your next session.'
}

function regionRows() {
  return regions.map(({ id, name }) => {
    const { seen, total } = progress(state, id)
    const fill = Math.round(seen / total * 100)
    return `<a class="continent-row" href="#continents/${id}">
      ${silhouette(id)}<span><strong>${name}</strong><small>${countryCount(total)}</small></span>
      <span class="region-progress"><span class="mini-meter" aria-hidden="true"><span style="width:${fill}%"></span></span>
      <span class="region-count" aria-label="${seen} of ${total} countries introduced">${seen} / ${total}</span></span>
      ${icon('chevron', 'row-arrow')}</a>`
  }).join('')
}

function renderToday() {
  main.innerHTML = todayTemplate
  const queue = queueFor(state, undefined, today)
  const current = activeSession()
  const session = canResume(current) ? current : null
  const intro = main.querySelector('.practice-intro')
  if (session) {
    const area = scopeName(session.scope)
    const seen = Object.keys(session.recalled).length
    intro.querySelector('p').textContent =
      `${area} session in progress. ${seen} of ${session.newCount + session.reviewCount} countries practiced.`
    intro.querySelector('dt').textContent = 'Scheduled reviews'
  }
  const [due, fresh] = intro.querySelectorAll('dd')
  due.textContent = session ? session.reviewCount : queue.due.length
  fresh.textContent = session ? session.newCount : queue.fresh.length
  const button = startButton(undefined, queue)
  intro.querySelector('button').outerHTML = button ||
    `<div class="queue-status">${icon('check')}<div><strong>All caught up</strong><p>${emptyQueueCopy()}</p></div></div>`
  main.querySelector('.continent-list').innerHTML = regionRows()
  const plans = Object.entries(state.plans)
  if (plans.length) {
    main.insertAdjacentHTML('beforeend', `<section class="active-plans-section" aria-labelledby="active-title">
      <div class="section-heading heading-with-link"><h2 id="active-title">Study plans</h2><a class="text-link" href="#plans">View plans ${icon('arrow')}</a></div>
      <div class="plain-list">${plans.map(([id, plan]) => {
        const seen = plan.ids.filter(code => state.cards[code]).length
        return `<a href="#plans/${id}" class="plan-summary-row"><strong>${planName(id)}</strong>
          <span>${seen} of ${plan.ids.length} introduced</span>${icon('chevron')}</a>`
      }).join('')}</div></section>`)
  }
}

function renderContinents(id) {
  if (!id) {
    main.innerHTML = heading('Continents', 'Study one continent at a time and see what you’ve covered.') +
      `<div class="continent-list">${regionRows()}</div>`
    return
  }

  const region = regionById.get(id)
  const stats = progress(state, id)
  const queue = queueFor(state, id, today)
  const planScope = state.plans[id] ? id : state.plans.world ? 'world' : null
  const list = [...countriesByRegion.get(id)].sort((a, b) => a.name.localeCompare(b.name))
  main.innerHTML = `${back('#continents', 'All continents')}
    ${heading(region.name, countryCount(stats.total))}
    <section class="region-panel">
      <div class="region-study">
        <h2>Practice ${region.name}</h2>
        <p>${plural(queue.due.length, 'review')} due · ${countryCount(queue.fresh.length)} to learn</p>
        <div class="button-row">
          ${startButton(id, queue) || `<span class="muted">${emptyQueueCopy(id)}</span>`}
          ${planScope ? `<a class="button button-outline" href="#plans/${planScope}">View plan</a>` :
            `<button class="button button-outline" type="button" data-action="new-plan" data-region="${id}">New plan</button>`}
        </div>
      </div>
      <div class="region-art">${silhouette(id)}</div>
    </section>
    <section class="country-section">
      <div class="section-heading"><h2>Countries</h2>
        <p>${stats.seen} introduced · ${stats.retained} recalled three times in a row</p></div>
      <ul class="country-list">${list.map(country => {
        const card = state.cards[country.id]
        return `<li><span>${country.name}</span><span>${card ? reviewLabel(card.due) : 'New'}</span></li>`
      }).join('')}</ul>
    </section>`
}

function renderFeatures(id) {
  if (!id) {
    main.innerHTML = heading('Geographic features', 'Practice a feature deck. Each deck keeps its own reviews.') +
      `<div class="plain-list">${featureDecks.map(deck => {
        const { seen, total } = progress(state, deck.id)
        return `<a href="#features/${deck.id}" class="plan-summary-row"><strong>${deck.name}</strong>
          <span>${seen} of ${total} introduced</span>${icon('chevron')}</a>`
      }).join('')}</div>`
    return
  }

  const deck = featureDeckById.get(id)
  const stats = progress(state, id)
  const queue = queueFor(state, id, today)
  const cards = cardsFor(state, id)
  const list = [...featuresByDeck.get(id)].sort((a, b) => a.name.localeCompare(b.name))
  main.innerHTML = `${back('#features', 'All features')}${heading(deck.name, placeCount(id, stats.total))}
    <section class="plan-panel">
      <h2>Practice</h2>
      <p>${plural(queue.due.length, 'review')} due · ${placeCount(id, queue.fresh.length)} to learn</p>
      <div class="button-row">${startButton(id, queue) || `<span class="muted">${emptyQueueCopy(id)}</span>`}</div>
    </section>
    <section class="country-section">
      <div class="section-heading"><h2>Deck contents</h2><p>${stats.seen} introduced · ${stats.retained} recalled three times in a row</p></div>
      <ul class="country-list">${list.map(place => {
        const card = cards[place.id]
        return `<li><span>${place.name}</span><span>${card ? reviewLabel(card.due) : 'New'}</span></li>`
      }).join('')}</ul>
    </section>`
}

function planSteps(plan) {
  if (plan.days === 1) {
    return `<li><span>Learn</span><span>In blocks</span><span>Study and recall up to ${oneDayBlockSize} new countries per block</span></li>
      <li><span>Review</span><span>+20 min</span><span>Recall each country again about 20 minutes after its first attempt</span></li>
      <li><span>Review again</span><span>+2 hours</span><span>Try again about two hours after the first review, if time allows today</span></li>
      <li><span>Continue</span><span>Tomorrow</span><span>Pick up your regular spaced reviews</span></li>`
  }
  return Array.from({ length: plan.days }, (_, index) => {
    const day = plan.start + index
    const count = planQuota(plan, day) - planQuota(plan, day - 1)
    const label = day === today ? 'Today' : formatDay(day)
    return `<li${day === today ? ' class="current-day" aria-current="date"' : ''}>
      <span>Day ${index + 1}</span><span>${label}</span>
      <span>${count ? countryCount(count) + ' + due reviews' : 'Due reviews only'}</span>
    </li>`
  }).join('')
}

function renderPlans(id) {
  const entries = Object.entries(state.plans)
  if (id && !state.plans[id]) id = undefined
  if (id) {
    const name = planName(id)
    const plan = state.plans[id]
    const queue = queueFor(state, id, today)
    const done = plan.ids.filter(code => state.cards[code]).length
    const remaining = planDeferral(state, id)
    const priority = priorityPlanIds(plan)
    const end = plan.start + plan.days - 1
    const timing = today > end
      ? (priority.some(code => !state.cards[code]) ? 'Target date passed. Keep working through your country list.' :
        remaining ? 'Target date passed. Keep reviewing to unlock deferred countries.' :
          done < plan.ids.length ? 'Target date passed. Deferred countries are available now.' : 'All countries in this plan have been introduced.')
      : `Day ${Math.max(1, today - plan.start + 1)} of ${plan.days}. Target date ${formatDay(end)}.`
    main.innerHTML = `${back('#plans', 'All study plans')}${heading(name + ' study plan', timing)}
      <section class="plan-panel">
        <h2>${queue.shortBlock ? 'Next study block' : 'Today’s practice'}</h2>
        <p>${plural(queue.due.length, 'review')} due · ${countryCount(queue.fresh.length)} to learn</p>
        <div class="plan-meter"><progress value="${done}" max="${plan.ids.length || 1}" aria-label="Countries introduced"></progress>
        <span>${done} of ${plan.ids.length} introduced</span></div>
        <div class="button-row">
          ${startButton(id, queue) || `<span class="muted">${emptyQueueCopy(id)}</span>`}
          <button class="button button-outline" type="button" data-action="new-plan" data-region="${id}">Edit plan</button>
          <button class="button button-text" type="button" data-action="remove-plan" data-region="${id}">Remove plan</button>
        </div>
        ${plan.deferredIds?.length ? `<details class="plan-deferral">
          <summary>${countryCount(plan.deferredIds.length)} deferred</summary>
          <p class="muted">${remaining ? `Retain ${countryCount(remaining)} more to unlock these.` : 'These countries are now available in practice.'}</p>
          <p>${plan.deferredIds.map(code => countryById.get(code).name).sort((a, b) => a.localeCompare(b)).join(', ')}</p>
        </details>` : ''}
      </section>
      <section class="schedule-section">
        <div class="section-heading"><h2>${plan.days === 1 ? 'One-day schedule' : 'Schedule'}</h2><p>Missed countries carry forward. Reviews continue after the target date.</p></div>
        <ol class="schedule-list">${planSteps(plan)}</ol>
      </section>`
    return
  }
  main.innerHTML = heading('Study plans', 'Set a target date for one continent or all six.') + (entries.length
    ? `<div class="plain-list">${entries.map(([region, plan]) => {
      const done = plan.ids.filter(code => state.cards[code]).length
      return `<a href="#plans/${region}" class="plan-summary-row">
        <strong>${planName(region)}</strong><span>${done} of ${plan.ids.length} introduced</span>${icon('chevron')}</a>`
    }).join('')}</div><div class="active-plans-section">
      <button class="button button-outline" type="button" data-action="new-plan">${icon('plus')}New plan</button>
    </div>`
    : `<section class="empty-panel">
      <h2>No study plans yet</h2>
      <p>Meridian will portion out new countries each day and schedule reviews as you go.</p>
      <button class="button button-primary" type="button" data-action="new-plan">${icon('plus')}Create a plan</button>
    </section>`)
}

function renderMethod() {
  main.innerHTML = heading('Learning method', 'How Meridian helps you remember where countries are.') + `
    <div class="method-list">
      <section>
        <h2>Recall the name from a map</h2>
        <p>Study a few places, then type each name from memory. Map-learning experiments found that trying to recall places or missing features improved later map recall compared with spending the same time studying the map.</p>
        <div class="source-links">
          <a class="text-link" href="https://pubmed.ncbi.nlm.nih.gov/17874591/" target="_blank" rel="noreferrer">Carpenter &amp; Pashler, 2007 ${icon('external')}</a>
          <a class="text-link" href="https://pubmed.ncbi.nlm.nih.gov/20053059/" target="_blank" rel="noreferrer">Rohrer et al., 2010 ${icon('external')}</a>
        </div>
      </section>
      <section>
        <h2>Review the places you’re likely to forget</h2>
        <p>Overdue and difficult places come first. Correct recalls across days lengthen a place’s review gap, especially if you remembered it after a long wait. Misses bring it back tomorrow and shorten its next few gaps. The starting schedule uses 1, 3, 7, 14, 30, and 60 days, adjusted from your answers. Research supports spacing and shows the best gap depends on how long you need to remember the material.</p>
        <a class="text-link" href="https://digitalcommons.usf.edu/psy_facpub/1766/" target="_blank" rel="noreferrer">Cepeda et al., 2008 ${icon('external')}</a>
      </section>
      <section>
        <h2>See the answer and try again</h2>
        <p>A miss shows the answer and adds up to two retries, with other prompts in between when possible. If you confuse two places, Meridian puts their reviews together when both are due. Successful retries build recall within a session. Each day counts once toward the longer review intervals.</p>
        <div class="source-links">
          <a class="text-link" href="https://pubmed.ncbi.nlm.nih.gov/15641900/" target="_blank" rel="noreferrer">Pashler et al., 2005 ${icon('external')}</a>
          <a class="text-link" href="https://pubmed.ncbi.nlm.nih.gov/21707204/" target="_blank" rel="noreferrer">Rawson &amp; Dunlosky, 2011 ${icon('external')}</a>
          <a class="text-link" href="https://pubmed.ncbi.nlm.nih.gov/31556629/" target="_blank" rel="noreferrer">Brunmair &amp; Richter, 2019 ${icon('external')}</a>
        </div>
      </section>
      <section>
        <h2>Study across one day</h2>
        <p>One-day plans use short study blocks with active recall, followed by reviews after a gap. Vocabulary experiments found a short-term benefit from increasing the gaps between retrieval attempts. Meridian uses about 20 minutes and then two hours as practical defaults. Daily reviews continue after the first day.</p>
        <a class="text-link" href="https://pubmed.ncbi.nlm.nih.gov/17576148/" target="_blank" rel="noreferrer">Karpicke &amp; Roediger, 2007 ${icon('external')}</a>
      </section>
      <section>
        <h2>Country coverage</h2>
        <p>The country decks cover 193 UN members, Palestine, and Vatican City across six inhabited continents. Separate decks cover all 50 U.S. states, the five oceans, and selected seas, gulfs, and lakes. Continental assignments follow UN M49. Map shapes and approximate marine areas use Natural Earth.</p>
        <div class="source-links">
          <a class="text-link" href="https://unstats.un.org/unsd/methodology/m49/overview/" target="_blank" rel="noreferrer">UN M49 ${icon('external')}</a>
          <a class="text-link" href="https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-admin-0-countries/" target="_blank" rel="noreferrer">Natural Earth ${icon('external')}</a>
        </div>
      </section>
    </div>`
}

function renderData() {
  main.innerHTML = heading('Study data', 'Your raw practice history and current progress.') + `
    <section class="plan-panel">
      <h2>Download your activity</h2>
      <p>Includes typed answers, timing, map interactions, study sessions, review scheduling, and plan changes.</p>
      <p>Activity is stored in this browser. Each browser profile and site address has its own history.</p>
      <button class="button button-primary" type="button" data-action="export-data">Download raw JSON</button>
      <p id="activity-status" class="activity-status" role="status"></p>
    </section>`
  const status = document.querySelector('#activity-status')
  countActivity().then(count => {
    if (status.isConnected && !status.textContent) status.textContent = `${plural(count, 'event')} saved.`
  }).catch(() => {
    if (status.isConnected && !status.textContent) status.textContent = 'The activity log is unavailable in this browser.'
  })
}

function renderExplore() {
  const pins = state.explorePins ?? []
  const layers = state.exploreLayers ?? ['countries']
  if (explorer) {
    explorer.sync(pins, layers)
    return
  }
  explorer = mountExplore(main, { pins, layers }, settings => {
    Object.assign(state, settings)
    save()
  })
}

async function exportData(button) {
  const status = document.querySelector('#activity-status')
  status.textContent = 'Preparing download…'
  button.disabled = true
  const progressSnapshot = structuredClone(state)
  try {
    const activity = await readActivity()
    const exportedAt = new Date().toISOString()
    const json = JSON.stringify({
      schemaVersion: 1,
      exportedAt,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      progress: progressSnapshot,
      countries: [...countryById.values()],
      features: [...featuresByDeck.values()].flat(),
      ...activity,
    })
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `meridian-study-data-${exportedAt.slice(0, 10)}.json`
    document.body.append(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 30_000)
    const failures = activity.writeFailuresInThisPage
    status.textContent = `${plural(activity.events.length, 'event')} exported.${
      failures ? ` ${plural(failures, 'write')} failed in this tab.` : ''}`
  } catch {
    status.textContent = 'Couldn’t read the activity log. Try the download again.'
  } finally {
    button.disabled = false
  }
}

function loadPracticeMap(country, showName, guess, view) {
  const element = document.querySelector('#study-map')
  getGeography(Boolean(country.category)).then(geography => {
    if (!element.isConnected) return
    paintMap(element, geography, country, showName, view, guess, ({ kind, ...details }) => {
      if (!element.isConnected) return
      if (kind === 'ready') noteMapReady(details)
      else logPromptActivity('map_interaction', { kind, ...details })
    })
  }).catch(() => {
    if (element.isConnected) {
      logPromptActivity('map_load_failed')
      element.innerHTML = '<div class="map-failure"><p>The map couldn’t load.</p><button type="button" class="button button-outline" data-action="retry-map">Retry</button></div>'
    }
  })
}

function quizScore(session) {
  const correct = Object.values(session.results).filter(Boolean).length
  return { correct, percent: Math.round(100 * correct / session.questionCount) }
}

function quizDeckName(scope) {
  return scope === 'world' ? 'All countries' : scopeName(scope)
}

function lastCompletedQuiz() {
  return state.lastQuiz ?? (state.quiz && !state.quiz.steps.length ? state.quiz : null)
}

function missedQuizIds(quiz) {
  return Object.keys(quiz?.results ?? {}).filter(id => !quiz.results[id])
}

function retryQuizButton(missed) {
  return `<button class="button button-outline" type="button" data-action="quiz-misses">Quiz missed places (${missed})</button>`
}

function renderQuiz(id) {
  const quiz = state.quiz
  if (id === 'applied' || id === 'applied-play') {
    renderAppliedQuiz(id === 'applied-play')
    return
  }
  if (id === 'play' && quiz) {
    renderPractice(quiz)
    return
  }
  const missed = missedQuizIds(lastCompletedQuiz()).length
  main.innerHTML = `${heading('Quiz', 'Name the places highlighted on the map. Each answer counts toward your score and updates your study progress.')}
    <section class="quiz-alternative" aria-labelledby="applied-title">
      <h2 id="applied-title">Applied geography</h2>
      <p>Plan land routes, trace shipping detours, and work out what connects places.</p>
      <a class="button button-outline" href="#quiz/applied">Try applied geography ${icon('arrow')}</a>
    </section>
    <section class="plan-panel quiz-panel">
      ${quiz ? `<div class="quiz-recent"><p>${quizDeckName(quiz.scope)} · ${quiz.steps.length ?
        `${Object.keys(quiz.results).length} of ${quiz.questionCount} answered` :
        `${quizScore(quiz).correct} of ${quiz.questionCount} correct`}</p>
        <div class="button-row"><a class="button button-outline" href="#quiz/play">${quiz.steps.length ? 'Resume quiz' : 'View last score'}</a>
        ${missed ? retryQuizButton(missed) : ''}</div></div>` : ''}
      <form id="quiz-form">
        <div class="quiz-fields">
          <label>Deck<select name="scope">
            <option value="world">All countries</option>
            <optgroup label="Continents">${regions.map(({ id, name }) => `<option value="${id}">${name}</option>`).join('')}</optgroup>
            <optgroup label="Geographic features">${featureDecks.map(({ id, name }) => `<option value="${id}">${name}</option>`).join('')}</optgroup>
          </select></label>
          <label>Questions<select name="count"></select></label>
        </div>
        <button class="button button-primary" type="submit">Start quiz ${icon('arrow')}</button>
      </form>
    </section>`
  const form = main.querySelector('#quiz-form')
  form.elements.scope.value = quiz?.scope ?? 'world'
  updateQuizCounts(form)
}

function updateQuizCounts(form) {
  const { scope, count } = form.elements
  const total = progress(state, scope.value).total
  const previous = count.value
  const choices = [10, 25, 50].filter(size => size < total).map(size => `<option value="${size}">${size}</option>`)
  count.innerHTML = `${choices.join('')}<option value="${total}">All (${total})</option>`
  if ([...count.options].some(option => option.value === previous)) count.value = previous
}

function updateAppliedCounts(form) {
  const total = appliedPool(form.elements.topic.value).length
  const count = form.elements.count
  const previous = count.value
  const short = [5, 10].filter(size => size < total).map(size => `<option value="${size}">${size}</option>`)
  count.innerHTML = `${short.join('')}<option value="${total}">All (${total})</option>`
  if ([...count.options].some(option => option.value === previous)) count.value = previous
}

function appliedRetryButton(round) {
  const count = appliedMisses(round).length
  return count ? `<button type="button" class="button button-outline" data-action="applied-retry">Retry missed scenarios (${count})</button>` : ''
}

function appliedScore(round) {
  return Object.values(round.results).filter(result => result.correct).length
}

function renderAppliedQuiz(play) {
  const round = state.appliedQuiz
  if (play && round) {
    if (round.index < round.ids.length) renderAppliedQuestion(round)
    else {
      showPrompt(null, 'session_complete')
      const missed = appliedMisses(round)
      main.innerHTML = `${back('#quiz/applied', 'Applied geography')}${heading('Round complete', appliedTopics.get(round.topic))}
        <section class="plan-panel applied-panel">
          <h2>${appliedScore(round)} of ${round.ids.length} correct</h2>
          ${missed.length ? `<details class="quiz-missed"><summary>Review ${plural(missed.length, 'miss')}</summary><ul>${missed.map(id => {
            const { prompt, explanation } = appliedQuestions.get(id)
            return `<li><strong>${prompt}</strong><p>${explanation}</p></li>`
          }).join('')}</ul></details>` : ''}
          <div class="button-row">${appliedRetryButton(round)}<a class="button button-primary" href="#quiz/applied">Choose another round</a></div>
        </section>`
    }
    return
  }

  const seen = Object.keys(state.appliedHistory ?? {}).length
  main.innerHTML = `${back('#quiz', 'Quiz')}${heading('Applied geography', 'Use borders, coastlines, and waterways to solve travel and shipping scenarios.')}
    <section class="plan-panel quiz-panel">
      ${round ? `<div class="quiz-recent"><p>${appliedTopics.get(round.topic)} · ${round.index < round.ids.length ?
        `${Object.keys(round.results).length} of ${round.ids.length} answered` :
        `${appliedScore(round)} of ${round.ids.length} correct`}</p>
        <div class="button-row"><a href="#quiz/applied-play" class="button button-outline">${round.index < round.ids.length ? 'Resume round' : 'View score'}</a>
        ${appliedRetryButton(state.lastAppliedQuiz)}</div></div>` : ''}
      <form id="applied-quiz-form">
        <div class="quiz-fields">
          <label>Topic<select name="topic">${[...appliedTopics].map(([id, name]) => `<option value="${id}">${name}</option>`).join('')}</select></label>
          <label>Questions<select name="count"></select></label>
        </div>
        <button class="button button-primary" type="submit">Start round ${icon('arrow')}</button>
      </form>
      <p class="applied-coverage">${seen} of ${appliedQuestions.size} scenarios tried</p>
    </section>`
  const form = main.querySelector('#applied-quiz-form')
  form.elements.topic.value = round?.topic ?? 'mixed'
  updateAppliedCounts(form)
}

function renderAppliedQuestion(round) {
  const id = round.ids[round.index]
  const question = appliedQuestions.get(id)
  const result = round.results[id]
  showPrompt({
    promptId: `${round.id}:${id}`, sessionId: round.id, stepIndex: round.index,
    phase: result ? 'feedback' : 'recall', mode: 'applied_quiz', scenarioId: id,
    topic: question.topic, answerPlaceIds: question.solutions,
  })
  let panel = main.querySelector('.applied-question')
  if (panel?.dataset.session !== round.id) {
    main.innerHTML = `${back('#quiz/applied', 'Round setup')}${heading('Applied geography')}
      <section class="plan-panel applied-panel applied-question" data-session="${round.id}">
        <p class="applied-progress"></p><h2 id="scenario-text" aria-live="polite" aria-atomic="true"></h2>
        <p id="scenario-format" class="muted" hidden>Separate names with commas, in the requested order.</p>
        <form class="answer-form" id="applied-answer-form">
          <label for="applied-answer" class="sr-only">Your answer</label>
          <input id="applied-answer" name="answer" type="text" placeholder="Your answer" maxlength="180"
            autocomplete="off" autocapitalize="words" spellcheck="false" enterkeyhint="go" data-map-input required>
          <button class="button button-primary" type="submit">Check answer</button>
          <button class="button button-text" type="button" data-action="applied-skip">Skip</button>
        </form>
        <p class="applied-validation" role="status" hidden></p>
        <div class="applied-response" aria-live="polite"></div>
      </section>`
    panel = main.querySelector('.applied-question')
  }
  const phase = `${id}:${Boolean(result)}`
  if (panel.dataset.phase === phase) return
  panel.dataset.phase = phase
  panel.querySelector('.applied-progress').textContent = `${appliedTopics.get(question.topic)} · ${round.index + 1} of ${round.ids.length}`
  panel.querySelector('#scenario-text').textContent = question.prompt
  const ordered = question.solutions[0].length > 1
  panel.querySelector('#scenario-format').hidden = !ordered
  panel.querySelector('.applied-validation').hidden = true
  const form = panel.querySelector('form')
  const input = form.elements.answer
  input.setAttribute('aria-describedby', ordered ? 'scenario-text scenario-format' : 'scenario-text')
  input.value = ''
  input.required = !result
  input.placeholder = result ? `Press ${compactMaps.matches ? 'Go' : 'Enter'} to continue` : 'Your answer'
  form.querySelector('[type="submit"]').textContent = result
    ? round.index + 1 === round.ids.length ? 'See score' : 'Continue'
    : 'Check answer'
  form.querySelector('[data-action="applied-skip"]').disabled = Boolean(result)
  const answer = (result?.solution ?? question.solutions[0]).map(placeId => placeById.get(placeId).name).join(' → ')
  const [source, url] = question.source
  panel.querySelector('.applied-response').innerHTML = result ? `<div class="applied-feedback">
    <strong class="${result.correct ? 'correct-text' : 'missed-text'}">${result.corrected ? 'Correct · typo fixed' : result.correct ? 'Correct' : 'Answer'}</strong>
    <p><strong>${answer}</strong></p>${result.submitted ? '<p class="applied-submitted">You entered <span></span></p>' : ''}<p>${question.explanation}</p>
    <a class="text-link" href="${url}" target="_blank" rel="noopener noreferrer">${source} ${icon('external')}</a>
    </div>` : ''
  if (result?.submitted) panel.querySelector('.applied-submitted span').textContent = result.submitted
}

function renderQuizScore(session) {
  const { correct, percent } = quizScore(session)
  const missed = missedQuizIds(session).map(id => placeById.get(id).name).sort((a, b) => a.localeCompare(b))
  main.innerHTML = `${heading('Quiz complete', quizDeckName(session.scope))}
    <section class="plan-panel completion">
      <h2>${correct} of ${session.questionCount} correct (${percent}%)</h2>
      ${missed.length ? `<details class="quiz-missed"><summary>${missed.length} missed</summary>
        <ul>${missed.map(name => `<li>${name}</li>`).join('')}</ul></details>` : ''}
      <div class="button-row">${missed.length ? retryQuizButton(missed.length) : ''}
        <a href="#quiz" class="button button-primary">Back to quizzes ${icon('arrow')}</a></div>
    </section>`
}

const loadingMap = '<div class="study-map" id="study-map"><span class="muted">Loading map…</span></div>'

function answerFormMarkup(label, quiz, compact) {
  return `<form id="answer-form" class="answer-form">
    <label class="sr-only" for="answer">${label}</label>
    <input id="answer" name="answer" type="text" placeholder="${label}" required maxlength="100" autocomplete="off"
      autocapitalize="words" spellcheck="false" enterkeyhint="go" data-map-input>
    <button class="button button-primary" type="submit">${compact ? 'Check' : 'Check answer'}</button>
    <button class="button button-text reveal-button" type="button" data-action="reveal">${quiz ? 'Skip' : compact ? 'Show' : 'Show answer'}</button>
  </form>`
}

function renderCompactExercise(session, { title, counter, label, learn, display, feedback, nextLabel }) {
  const { id } = session.steps[0]
  let exercise = main.querySelector('.compact-exercise')
  if (exercise?.dataset.session !== session.id) {
    main.innerHTML = `<div class="session-heading"><h1></h1><div class="session-progress"></div></div>
      <div class="exercise compact-exercise" data-session="${session.id}">
        ${loadingMap}
        <div class="exercise-controls">
          <div class="compact-feedback" hidden></div>
          <div class="compact-introduction" hidden><button type="button" class="button button-primary" data-action="introduce">Continue ${icon('arrow')}</button></div>
          ${answerFormMarkup(label, session.mode === 'quiz', true)}
        </div>
      </div>`
    exercise = main.querySelector('.compact-exercise')
  } else {
    exercise.querySelector('#study-map').outerHTML = loadingMap
  }
  main.querySelector('.session-heading h1').textContent = title
  main.querySelector('.session-progress').innerHTML = counter
  const prompt = exercise.querySelector('.compact-feedback')
  prompt.hidden = !display
  prompt.innerHTML = display
  const introduction = exercise.querySelector('.compact-introduction')
  introduction.hidden = !learn
  introduction.querySelector('button').dataset.step = id
  const form = exercise.querySelector('#answer-form')
  form.hidden = learn
  form.dataset.step = id
  form.classList.toggle('showing-feedback', Boolean(feedback))
  form.querySelector('[data-action="reveal"]').dataset.step = id
  form.querySelector('[type="submit"]').textContent = feedback ? nextLabel : 'Check'
  const input = form.elements.answer
  input.required = !feedback
  input.placeholder = feedback ? 'Press Go to continue' : label
  const phase = `${session.stepIndex}:${Boolean(feedback)}`
  if (form.dataset.phase !== phase) {
    input.value = ''
    form.dataset.phase = phase
  }
}

function renderPractice(session) {
  const quiz = session?.mode === 'quiz'
  const scope = session?.scope
  const deck = featureDeckById.get(scope)
  const home = quiz ? '#quiz' : deck ? '#features/' + scope : scope === 'world' ? '#plans/world' : scope ? '#continents/' + scope : '#today'
  const regionName = scopeName(scope)
  if (!session) {
    showPrompt(null, 'no_session')
    main.innerHTML = heading('Practice', 'Start a session from Today or choose a continent.') +
      `<a href="#today" class="button button-primary">Go to Today ${icon('arrow')}</a>`
    return
  }

  const item = session.steps[0]
  const count = quiz ? session.questionCount : session.newCount + session.reviewCount
  const practiced = Object.keys(quiz ? session.results : session.recalled).length
  if (!item) {
    showPrompt(null, 'session_complete')
    if (quiz) {
      renderQuizScore(session)
      return
    }
    const correct = Object.values(session.results).filter(Boolean).length
    const queue = queueFor(state, scope, today)
    main.innerHTML = `${heading('Session complete', `${regionName} · ${placeCount(scope, count)} practiced`)}
      <section class="plan-panel completion">
        <h2>${correct} of ${count} recalled</h2>
        <p>${session.retries > 0 ? `${session.retries} ${session.retries === 1 ? 'retry' : 'retries'}. ` : ''}${emptyQueueCopy(scope)}</p>
        ${session.shortBlock && queue.fresh.length ? '<p>Take a short break before your next block.</p>' : ''}
        <div class="button-row">
          <a href="${home}" class="button button-${queue.fresh.length || queue.due.length ? 'outline' : 'primary'}">${scope ? 'Back to ' + regionName : 'Back to Today'}</a>
          ${startButton(scope, queue)}
        </div>
      </section>`
    return
  }

  if (!session.id) {
    identifySession(session)
    save()
    logActivity('existing_session_tracked', sessionActivity(session))
  }
  const country = placeById.get(item.id)
  const learn = item.kind === 'learn'
  const feedback = session.feedback
  const guess = placeById.get(feedback?.guess)
  const card = cardsFor(state, scope)[country.id]
  const checkpoint = card?.sameDay
  const reviewTime = checkpoint?.day === today ? checkpoint.readyAt : null
  const willRetry = feedback?.retryScheduled ?? (!feedback?.correct && session.steps.slice(1).some(step => step.id === item.id && step.retry))
  showPrompt({
    promptId: `${session.id}:${session.stepIndex}:${item.id}:${item.kind}:${Boolean(item.retry)}`,
    sessionId: session.id,
    stepIndex: session.stepIndex,
    scope: scope ?? 'world',
    ...(quiz ? { mode: 'quiz' } : {}),
    phase: feedback ? 'feedback' : learn ? 'introduction' : 'recall',
    ...(deck ? { featureId: item.id, featureName: country.name, featureDeck: deck.id } :
      { countryId: item.id, countryName: country.name, continent: country.region }),
    retry: Boolean(item.retry),
    sameDayReview: Boolean(item.sameDay),
    planIntroduction: Boolean(item.planned),
    [deck ? 'featureState' : 'countryState']: card ?? null,
  })
  const title = learn ? 'Study the map' : `Name the highlighted ${deck?.unit ?? 'country'}`
  const label = deck ? 'Place name' : 'Country name'
  const nextLabel = quiz && session.steps.length === 1 ? 'See score' : 'Continue'
  const counter = `<span>${practiced} / ${count} ${quiz ? 'answered' : 'practiced'}</span><progress value="${practiced}" max="${count}" aria-label="${quiz ? 'Quiz questions answered' : 'Items practiced'}"></progress>`
  const display = learn ? `<div class="answer-display"><span class="muted">${deck?.name ?? regionById.get(country.region).name}</span><h2>${country.name}</h2>
      <p>${deck?.id === 'oceans' ? 'Notice which continents border it.' : 'Notice its outline and where it sits.'}</p></div>`
    : feedback ? `<div class="answer-display" role="status">
      <span class="${feedback.correct ? 'correct-text' : 'missed-text'}">${feedback.corrected ? 'Correct · typo fixed' : feedback.correct ? 'Correct' : 'Answer'}</span>
      <h2>${country.name}</h2>
      ${guess ? `<p class="wrong-guess"><span aria-hidden="true"></span>You guessed ${guess.name}.</p>` : ''}
      <p>${reviewTime > Date.now() ? `Next review today at ${formatTime(reviewTime)}.` :
        `Next review in ${plural(feedback.interval, 'day')}.`}${willRetry ? ' You’ll also retry this session.' : ''}</p>
    </div>` : ''
  if (compactMaps.matches) {
    renderCompactExercise(session, { title, counter, label, learn, display, feedback, nextLabel })
  } else {
    main.innerHTML = `${back(home, quiz ? 'Quiz' : scope ? regionName : 'Today')}
    <div class="session-heading">
      <h1>${title}</h1>
      <div class="session-progress">${counter}</div>
    </div>
    <div class="exercise">
      ${loadingMap}
      <div class="exercise-controls">
        ${display ? `${display}<button type="button" class="button button-primary" data-action="${learn ? 'introduce' : 'continue'}" data-step="${country.id}">${learn ? 'Continue' : nextLabel} ${icon('arrow')}</button>` : answerFormMarkup(label, quiz, false)}
      </div>
    </div>`
    const form = main.querySelector('#answer-form')
    if (form) {
      form.dataset.step = country.id
      form.querySelector('[data-action="reveal"]').dataset.step = country.id
    }
  }
  loadPracticeMap(country, learn || Boolean(feedback), guess, quiz ? quizView : practiceView)
}

function render(focus = false) {
  today = dayNumber()
  const [route, id] = readRoute()
  const routeKey = id ? `${route}/${id}` : route
  if (routeKey !== lastRoute) {
    clearTimeout(advanceTimer)
    logActivity('page_viewed', { route, region: id ?? null, previousRoute: lastRoute ?? null })
    lastRoute = routeKey
  }
  const inExercise = route === 'practice' || (route === 'quiz' && id === 'play' && state.quiz)
  const inAppliedQuiz = route === 'quiz' && id === 'applied-play' && state.appliedQuiz?.index < state.appliedQuiz?.ids.length
  if (!inExercise && !inAppliedQuiz) showPrompt(null, 'left_practice')
  if (route !== 'explore' && explorer) {
    explorer.dispose()
    explorer = undefined
  }
  const scope = state.session?.scope
  const nav = route === 'practice'
    ? (featureDeckById.has(scope) ? 'features' : scope === 'world' ? 'plans' : scope ? 'continents' : 'today') : route
  for (const link of document.querySelectorAll('[data-nav]')) {
    if (link.dataset.nav === nav) link.setAttribute('aria-current', 'page')
    else link.removeAttribute('aria-current')
  }
  dateLabel.textContent = formatDay(today, { weekday: 'long', month: 'long', day: 'numeric' })
  dateLabel.dateTime = new Date(today * 86_400_000).toISOString().slice(0, 10)
  main.dataset.page = route
  const views = {
    today: renderToday, continents: renderContinents, plans: renderPlans,
    method: renderMethod, practice: () => renderPractice(state.session), quiz: renderQuiz,
    data: renderData, explore: renderExplore, features: renderFeatures,
  }
  views[route](id)
  mapFocus.layout()
  clearTimeout(reviewTimer)
  const next = nextSameDayReview(state, undefined, today)
  if (next !== null && !inAppliedQuiz && !(inExercise && currentExercise()?.steps.length)) {
    reviewTimer = setTimeout(() => render(), Math.max(0, next - Date.now()) + 30)
  }
  document.title = `${main.querySelector('h1').textContent} · Meridian`
  if (focus && !(compactMaps.matches && main.classList.contains('mobile-map'))) {
    window.scrollTo({ top: 0, behavior: 'instant' })
    const target = (inExercise || inAppliedQuiz) && matchMedia('(pointer: fine)').matches
      ? main.querySelector('#answer, #applied-answer, .exercise-controls .button-primary') : null
    const focusTarget = target ?? main
    focusTarget.focus({ preventScroll: true })
  }
}

function updatePreview() {
  const days = planForm.elements.days.valueAsNumber
  const id = planForm.elements.region.value
  const submit = planForm.querySelector('[type="submit"]')
  const preview = document.querySelector('#plan-preview')
  const editing = Boolean(state.plans[id])
  const deferred = new FormData(planForm).getAll('deferred')
  document.querySelector('#plan-deferred-count').textContent = deferred.length ? ` (${deferred.length} selected)` : ''
  dialog.querySelector('h2').textContent = editing ? 'Edit study plan' : 'New study plan'
  submit.textContent = editing ? 'Update plan' : 'Create plan'
  submit.disabled = true
  if (!id || !planForm.elements.days.validity.valid) {
    preview.textContent = 'Enter a duration between 1 and 365 days.'
    return
  }
  const plan = makePlan(state, id, days, today, deferred)
  if (deferred.length === planCountryOptions.children.length) {
    preview.textContent = 'Leave at least one country in the first part of the plan.'
    return
  }
  if (!plan.ids.length && !editing && !deferred.length) {
    preview.textContent = 'You’ve already been introduced to every country in this plan. Due reviews are available in practice.'
    return
  }
  submit.disabled = false
  const priority = priorityPlanIds(plan)
  const count = priority.filter(code => !state.cards[code]).length
  const waitCopy = deferred.length ? `<span>${countryCount(deferred.length)} deferred until the others are retained.</span>` : ''
  if (!count) {
    preview.innerHTML = `<strong>All priority countries introduced</strong><span>Practice continues with due reviews.</span>${waitCopy}`
    return
  }
  if (days === 1) {
    const blocks = Math.ceil(count / oneDayBlockSize)
    preview.innerHTML = `<strong>${countryCount(count)} to introduce${plan.start === today ? ' today' : ''}</strong>
      <span>${plural(blocks, 'study block')} of up to ${oneDayBlockSize} new countries.</span>
      <span>${plan.start === today ? 'Same-day recall and daily reviews follow.' : 'Daily reviews continue as scheduled.'}</span>${waitCopy}`
    return
  }
  const { learningDays, reviewDays } = pace(days)
  const low = Math.floor(priority.length / learningDays)
  const high = Math.ceil(priority.length / learningDays)
  const rate = low === high ? countryCount(low) :
    !low ? `up to ${countryCount(high)}` : `${low}–${high} countries`
  const reserve = reviewDays ? ` The final ${plural(reviewDays, 'day')} ${reviewDays === 1 ? 'is' : 'are'} for due reviews.` : ''
  preview.innerHTML = `<strong>${countryCount(count)} to introduce</strong>
    <span>${rate.charAt(0).toUpperCase() + rate.slice(1)} per day during the introduction period.${reserve}</span>
    <span>Target date ${formatDay(plan.start + days - 1, { month: 'long', day: 'numeric', year: 'numeric' })}.</span>${waitCopy}`
}

function filterPlanCountries() {
  const query = planCountryFilter.value.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
  let found = false
  for (const label of planCountryOptions.children) {
    label.hidden = !label.textContent.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').includes(query)
    if (!label.hidden) found = true
  }
  document.querySelector('#plan-country-no-match').hidden = found
}

function loadPlanCountries() {
  const id = planForm.elements.region.value
  const deferred = new Set(state.plans[id]?.deferredIds)
  const countries = [...(countriesByRegion.get(id) ?? countryById.values())].sort((a, b) => a.name.localeCompare(b.name))
  planCountryOptions.replaceChildren(...countries.map(({ id, name }) => {
    const option = document.createElement('label')
    const checkbox = document.createElement('input')
    checkbox.type = 'checkbox'
    checkbox.name = 'deferred'
    checkbox.value = id
    checkbox.checked = deferred.has(id)
    option.append(checkbox, name)
    return option
  }))
  planCountryFilter.value = ''
  filterPlanCountries()
}

function openPlan(region, trigger) {
  today = dayNumber()
  const [, id] = readRoute()
  focusReturn = trigger
  planForm.elements.region.value = region || id || regions[0].id
  planForm.elements.days.value = state.plans[planForm.elements.region.value]?.days ?? 14
  loadPlanCountries()
  planDeferralPicker.open = Boolean(state.plans[planForm.elements.region.value]?.deferredIds?.length)
  updatePreview()
  dialog.showModal()
}

function startPractice(scope) {
  const session = activeSession()
  if (canResume(session, scope)) {
    if (!session.id) {
      identifySession(session)
      save()
      logActivity('existing_session_tracked', sessionActivity(session))
    }
    logActivity('session_resumed', sessionActivity(session))
    go('practice')
    return
  }
  const queue = queueFor(state, scope, dayNumber())
  if (!queue.fresh.length && !queue.due.length) {
    render()
    return
  }
  if (session && !window.confirm('Switch practice decks? Completed answers and places you’ve seen will stay saved.')) return
  if (session) {
    identifySession(session)
    logActivity('session_replaced', { ...sessionActivity(session), reason: 'switched_decks' })
  }
  state.session = beginSession(scope || null, queue)
  identifySession(state.session, Date.now())
  logActivity('session_started', {
    ...sessionActivity(state.session),
    [featureDeckById.has(scope) ? 'reviewFeatureIds' : 'reviewCountryIds']: queue.due,
    [featureDeckById.has(scope) ? 'newFeatureIds' : 'newCountryIds']: queue.fresh,
    sameDayReviewIds: queue.due.filter(id => queue.sameDay.has(id)),
    planCountryIds: queue.fresh.filter(id => queue.planned.has(id)),
  })
  practiceView = {}
  save()
  go('practice')
}

function startQuiz(scope, count, source) {
  if ((!planName(scope) && !featureDeckById.has(scope)) || !Number.isInteger(count) || count < 1) return
  const previous = state.quiz
  if (previous?.steps.length) {
    if (!window.confirm('Start a new quiz? Your answers so far will stay in your study progress.')) return
    logActivity('quiz_replaced', { ...sessionActivity(previous), results: previous.results })
  }
  const now = new Date()
  const quiz = beginQuiz(state, scope, count, dayNumber(now), now.getTime(), source && missedQuizIds(source))
  const last = lastCompletedQuiz()
  if (last && !state.lastQuiz) state.lastQuiz = { id: last.id, scope: last.scope, results: { ...last.results } }
  identifySession(quiz, now.getTime())
  state.quiz = quiz
  quizView = {}
  logActivity('quiz_started', {
    ...sessionActivity(quiz), questionIds: quiz.steps.map(({ id }) => id),
    ...(source ? { retryOfQuizId: source.id } : {}),
  })
  save()
  go('quiz/play')
}

function startAppliedQuiz(topic, count, source) {
  if (!appliedTopics.has(topic) || !Number.isInteger(count) || count < 1) return
  const candidate = beginAppliedQuiz(topic, count, state.appliedHistory, dayNumber(), source && appliedMisses(source))
  if (!candidate.ids.length) return
  const previous = state.appliedQuiz
  if (previous && previous.index < previous.ids.length && !window.confirm('Replace this round? Your scenario history will stay saved.')) return
  const round = { ...candidate, id: crypto.randomUUID(), startedAtMs: Date.now() }
  state.appliedQuiz = round
  logActivity('applied_quiz_started', { sessionId: round.id, topic, scenarioIds: round.ids, retryOfQuizId: source?.id ?? null })
  save()
  go('quiz/applied-play')
}

function answerAppliedQuestion(form, skipped = false) {
  const round = state.appliedQuiz
  const raw = form.elements.answer.value
  const id = round.ids[round.index]
  if (round.results[id]) {
    if (skipped) return
    logPromptActivity('feedback_dismissed')
    round.index++
    if (round.index === round.ids.length) {
      round.completedAtMs = Date.now()
      state.lastAppliedQuiz = round
      logActivity('applied_quiz_completed', {
        sessionId: round.id, topic: round.topic, correct: appliedScore(round), total: round.ids.length, results: round.results,
      })
      save()
      render(true)
      return
    }
  } else {
    state.appliedHistory ??= {}
    const result = recordAppliedAnswer(round, state.appliedHistory, raw, dayNumber(), skipped)
    if (!result) {
      const message = main.querySelector('.applied-validation')
      message.textContent = 'Enter the names with no blank entries.'
      message.hidden = false
      logPromptActivity('answer_validation_failed', { rawAnswer: raw })
      return
    }
    logPromptActivity(skipped ? 'answer_revealed' : 'answer_submitted', {
      rawAnswer: raw, grade: result.corrected ? 'corrected' : result.correct ? 'correct' : 'incorrect',
      ...(skipped ? { skipped: true } : {}), review: state.appliedHistory[id],
    })
  }
  save()
  renderAppliedQuestion(round)
  if (skipped && document.activeElement !== form.elements.answer) form.querySelector('[type="submit"]').focus({ preventScroll: true })
}

function submitRecall(rawAnswer, revealed = false) {
  const session = currentExercise()
  const quiz = session.mode === 'quiz'
  const id = session.steps[0].id
  const now = new Date()
  const localDay = dayNumber(now)
  const cards = cardsFor(state, session.scope)
  const subject = featureDeckById.has(session.scope) ? 'feature' : 'country'
  const before = structuredClone(cards[id])
  const grade = revealed ? { grade: 'incorrect' } : gradeAnswer(rawAnswer, placeById.get(id))
  if (quiz) {
    const practice = activeSession()
    const previousSteps = practice?.steps.length
    quizRecall(state, grade, localDay, now.getTime())
    if (practice && state.session?.steps.length !== previousSteps) {
      identifySession(practice)
      logActivity('session_queue_changed', {
        ...sessionActivity(practice), previousSteps, remainingSteps: state.session?.steps.length ?? 0,
        reason: 'quiz_answer',
      })
    }
  } else recall(state, grade, localDay, now.getTime())
  logPromptActivity(revealed ? 'answer_revealed' : 'answer_submitted', {
    rawAnswer,
    grade: grade.grade,
    ...(quiz && revealed ? { skipped: true } : {}),
    [subject === 'feature' ? 'recognizedFeatureId' : 'recognizedCountryId']:
      session.feedback.guess ?? (session.feedback.correct ? id : null),
    feedback: session.feedback,
    [`${subject}StateBefore`]: before,
    [`${subject}StateAfter`]: cardsFor(state, session.scope)[id],
  })
}

function performStudyAction(action, id) {
  const session = currentExercise()
  if (session?.steps[0]?.id !== id) return
  const quiz = session.mode === 'quiz'
  if (action === 'introduce' && session.steps[0].kind === 'learn') {
    introduce(state, dayNumber())
    const key = featureDeckById.has(session.scope) ? 'featureStateAfter' : 'countryStateAfter'
    logPromptActivity('introduction_completed', { [key]: cardsFor(state, session.scope)[id] })
    session.stepIndex++
    practiceView = {}
  } else if (action === 'continue' && session.feedback) {
    clearTimeout(advanceTimer)
    logPromptActivity('feedback_dismissed')
    session.steps.shift()
    session.feedback = null
    session.stepIndex++
    if (!session.steps.length) {
      session.completedAtMs = Date.now()
      if (quiz) state.lastQuiz = { id: session.id, scope: session.scope, results: { ...session.results } }
      logActivity(quiz ? 'quiz_completed' : 'session_completed', {
        ...sessionActivity(session), completedAtMs: session.completedAtMs, results: session.results,
        ...(quiz ? quizScore(session) : {}),
      })
    }
    if (quiz) quizView = {}
    else practiceView = {}
  } else if (action === 'reveal' && !session.feedback) {
    submitRecall(document.querySelector('#answer')?.value ?? '', true)
  } else return
  save()
  render(true)
  if (action === 'introduce' && compactMaps.matches) {
    main.querySelector('#answer-form:not([hidden]) input')?.focus({ preventScroll: true })
  }
}

document.addEventListener('click', event => {
  const button = event.target.closest('[data-action]')
  if (!button) return
  const { action, region, step } = button.dataset
  if (action === 'new-plan') openPlan(region, button)
  else if (action === 'close-dialog') dialog.close()
  else if (action === 'start') startPractice(region)
  else if (action === 'quiz-misses') {
    const last = lastCompletedQuiz()
    if (last) startQuiz(last.scope, missedQuizIds(last).length, last)
  } else if (action === 'applied-retry') {
    const last = state.lastAppliedQuiz
    if (last) startAppliedQuiz(last.topic, appliedMisses(last).length, last)
  } else if (action === 'applied-skip') {
    answerAppliedQuestion(button.form, true)
  }
  else if (action === 'toggle-map-focus') mapFocus.toggle()
  else if (action === 'export-data') exportData(button)
  else if (action === 'retry-map') {
    logPromptActivity('map_retry_requested')
    render(true)
  } else if (action === 'remove-plan' && state.plans[region]) {
    if (!window.confirm('Remove this plan? Your country progress and due reviews will stay saved.')) return
    logActivity('plan_removed', { scope: region, plan: state.plans[region] })
    delete state.plans[region]
    save()
    go('plans')
  } else if (step) performStudyAction(action, step)
})

document.addEventListener('keydown', event => {
  typeIntoMapInput(event, document.querySelector('dialog[open]') ?? main)
}, { capture: true })

document.addEventListener('submit', event => {
  if (event.target === planForm) {
    event.preventDefault()
    const id = planForm.elements.region.value
    const days = planForm.elements.days.valueAsNumber
    if (!planForm.checkValidity() || !planName(id)) return
    const start = dayNumber()
    const deferred = new FormData(planForm).getAll('deferred')
    const plan = makePlan(state, id, days, start, deferred)
    if (deferred.length === planCountryOptions.children.length || (!plan.ids.length && !state.plans[id] && !deferred.length)) {
      updatePreview()
      return
    }
    const previousPlan = state.plans[id] ?? null
    const session = activeSession()
    const previousSteps = session?.steps.length
    savePlan(state, id, plan, start)
    logActivity(previousPlan ? 'plan_updated' : 'plan_created', { scope: id, plan, previousPlan })
    if (session && state.session?.steps.length !== previousSteps) {
      identifySession(session)
      logActivity('session_queue_changed', {
        ...sessionActivity(session), previousSteps, remainingSteps: state.session?.steps.length ?? 0,
        reason: 'plan_changed',
      })
    }
    save()
    dialog.close()
    go('plans/' + id)
  } else if (event.target.id === 'quiz-form') {
    event.preventDefault()
    startQuiz(event.target.elements.scope.value, Number(event.target.elements.count.value))
  } else if (event.target.id === 'applied-quiz-form') {
    event.preventDefault()
    startAppliedQuiz(event.target.elements.topic.value, Number(event.target.elements.count.value))
  } else if (event.target.id === 'applied-answer-form') {
    event.preventDefault()
    answerAppliedQuestion(event.target)
  } else if (event.target.id === 'answer-form') {
    event.preventDefault()
    const session = currentExercise()
    const item = session?.steps[0]
    if (item?.id !== event.target.dataset.step) return
    if (session.feedback) {
      performStudyAction('continue', item.id)
      return
    }
    const input = event.target.elements.answer
    if (!input.value.trim()) {
      logPromptActivity('answer_validation_failed', { rawAnswer: input.value })
      input.focus()
      return
    }
    submitRecall(input.value)
    save()
    render(true)
    if (compactMaps.matches && session.feedback.correct) {
      const stepIndex = session.stepIndex
      advanceTimer = setTimeout(() => {
        const active = currentExercise()
        if (main.querySelector('.compact-exercise') && active?.id === session.id && active.stepIndex === stepIndex && active.feedback?.correct) {
          performStudyAction('continue', item.id)
        }
      }, 1150)
    }
  }
})

main.addEventListener('input', event => {
  if (event.target.id === 'answer' || event.target.id === 'applied-answer') noteAnswerEdit(event)
  if (event.target.id === 'applied-answer') main.querySelector('.applied-validation').hidden = true
})
main.addEventListener('pointerdown', event => {
  const form = event.target.closest('.compact-exercise .answer-form, #applied-answer-form')
  if (form && event.target.closest('button') && document.activeElement === form.elements.answer) event.preventDefault()
})
main.addEventListener('change', event => {
  if (event.target.name === 'scope' && event.target.form?.id === 'quiz-form') updateQuizCounts(event.target.form)
  if (event.target.name === 'topic' && event.target.form?.id === 'applied-quiz-form') updateAppliedCounts(event.target.form)
})
main.addEventListener('invalid', event => {
  if (event.target.id === 'answer' || event.target.id === 'applied-answer') {
    logPromptActivity('answer_validation_failed', { rawAnswer: event.target.value })
  }
}, true)
planForm.addEventListener('input', event => {
  if (event.target === planCountryFilter) {
    filterPlanCountries()
    return
  }
  if (event.target === planForm.elements.region) loadPlanCountries()
  updatePreview()
})
planCountryFilter.addEventListener('keydown', event => {
  if (event.key === 'Enter') event.preventDefault()
})
dialog.addEventListener('close', () => {
  if (focusReturn?.isConnected) focusReturn.focus()
})
document.querySelector('.skip-link').addEventListener('click', event => {
  event.preventDefault()
  main.focus()
})
window.addEventListener('hashchange', () => render(true))
compactMaps.addEventListener('change', () => {
  if (!compactMaps.matches && mobileNavigation.open) mobileNavigation.close()
  render()
})
window.addEventListener('storage', event => {
  if (event.key === storageKey || event.key === null) {
    state = readState()
    render()
    if (dialog.open) updatePreview()
  }
})
window.addEventListener('focus', () => {
  if (today !== dayNumber()) render()
})
window.addEventListener('pageshow', event => {
  if (event.persisted) render()
})
window.addEventListener('meridian-activity-error', () => {
  const status = document.querySelector('#storage-status')
  if (!status.classList.contains('storage-error')) {
    status.classList.add('storage-error')
    status.innerHTML = '<span></span>Activity save failed'
    status.setAttribute('role', 'status')
  }
})
logActivity('app_opened', {
  path: location.pathname,
  timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  language: navigator.language,
  viewportWidth: window.innerWidth,
  viewportHeight: window.innerHeight,
  currentCardCount: Object.keys(state.cards).length,
  currentFeatureCardCount: Object.keys(state.featureCards ?? {}).length,
  currentPlanCount: Object.keys(state.plans).length,
  activeSessionId: activeSession()?.id ?? null,
})
render()
