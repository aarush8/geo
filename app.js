import {
  regions, regionById, countryById, countriesByRegion, dayNumber, formatDay,
  newState, pace, makePlan, planQuota, savePlan, progress, queueFor, nextReview, beginSession,
  introduce, recall, gradeAnswer, oneDayBlockSize, nextSameDayReview,
} from './study.js'
import { getGeography, paintMap } from './map.js'

const storageKey = 'meridian-study-v1'
const main = document.querySelector('main')
const todayTemplate = main.innerHTML
const dialog = document.querySelector('#plan-dialog')
const planForm = document.querySelector('#plan-form')
const dateLabel = document.querySelector('#today-date')
let state = readState()
let today = dayNumber()
let focusReturn
let practiceView = {}
let reviewTimer

const icon = (name, className = '') => `<svg class="icon ${className}" aria-hidden="true"><use href="#i-${name}"/></svg>`
const silhouette = id => `<svg class="silhouette" aria-hidden="true"><use href="assets/continents.svg#${id}"/></svg>`
const plural = (number, word) => `${number} ${number === 1 ? word : word + 's'}`
const countryCount = number => `${number} ${number === 1 ? 'country' : 'countries'}`
const heading = (title, copy = '') => `<div class="page-heading"><h1>${title}</h1>${copy ? `<p>${copy}</p>` : ''}</div>`
const back = (href, label) => `<a class="back-link" href="${href}">${icon('back')}${label}</a>`
const reviewLabel = day => day === today ? 'Due today' : day < today ? 'Review overdue' : `Review ${formatDay(day)}`
const planName = id => id === 'world' ? 'All continents' : regionById.get(id)?.name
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
  return ['today', 'continents', 'plans', 'method', 'practice'].includes(route)
    ? [route, regionById.has(id) || (route === 'plans' && id === 'world') ? id : undefined] : ['today']
}

function go(route) {
  if (location.hash === '#' + route) render(true)
  else location.hash = route
}

function activeSession() {
  return state.session?.steps.length ? state.session : null
}

function startButton(scope, queue) {
  const session = activeSession()
  const resume = session && (!scope || session.scope === scope)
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
  const session = activeSession()
  const intro = main.querySelector('.practice-intro')
  if (session) {
    const area = planName(session.scope) || 'World'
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
    const end = plan.start + plan.days - 1
    const timing = today > end
      ? (done < plan.ids.length ? 'Target date passed. Remaining countries are available now.' : 'All countries in this plan have been introduced.')
      : `Day ${Math.max(1, today - plan.start + 1)} of ${plan.days}. Target date ${formatDay(end)}.`
    main.innerHTML = `${back('#plans', 'All study plans')}${heading(name + ' study plan', timing)}
      <section class="plan-panel">
        <h2>${queue.shortBlock ? 'Next study block' : 'Today’s practice'}</h2>
        <p>${plural(queue.due.length, 'review')} due · ${countryCount(queue.fresh.length)} to learn</p>
        <div class="plan-meter"><progress value="${done}" max="${plan.ids.length || 1}" aria-label="Countries introduced"></progress>
        <span>${done} of ${plan.ids.length} introduced</span></div>
        <div class="button-row">
          ${startButton(id, queue) || `<span class="muted">${emptyQueueCopy(id)}</span>`}
          ${done < plan.ids.length ? `<button class="button button-outline" type="button" data-action="new-plan" data-region="${id}">Edit plan</button>` : ''}
          <button class="button button-text" type="button" data-action="remove-plan" data-region="${id}">Remove plan</button>
        </div>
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
    }).join('')}</div>`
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
        <p>After a short introduction, type the country’s name from memory. Repeated retrieval improved later recall in Karpicke and Roediger’s vocabulary experiments.</p>
        <a class="text-link" href="https://doi.org/10.1126/science.1152408" target="_blank" rel="noreferrer">Karpicke &amp; Roediger, 2008 ${icon('external')}</a>
      </section>
      <section>
        <h2>Space out your reviews</h2>
        <p>Each successful recall moves the next review farther out. Meridian uses gaps of 1, 3, 7, 14, 30, and 60 days. A large review of memory experiments found that spacing study across sessions helps retention.</p>
        <a class="text-link" href="https://pubmed.ncbi.nlm.nih.gov/16719566/" target="_blank" rel="noreferrer">Cepeda et al., 2006 ${icon('external')}</a>
      </section>
      <section>
        <h2>See the answer and try again</h2>
        <p>When you miss a country, you see its name and get another attempt later in the session. It comes back tomorrow. Experiments on word learning found that showing the correct answer after an error improved later recall.</p>
        <a class="text-link" href="https://pubmed.ncbi.nlm.nih.gov/15641900/" target="_blank" rel="noreferrer">Pashler et al., 2005 ${icon('external')}</a>
      </section>
      <section>
        <h2>Study across one day</h2>
        <p>One-day plans use short study blocks with active recall, followed by reviews after a gap. Vocabulary experiments found a short-term benefit from increasing the gaps between retrieval attempts. Meridian uses about 20 minutes and then two hours as practical defaults. Daily reviews continue after the first day.</p>
        <a class="text-link" href="https://pubmed.ncbi.nlm.nih.gov/17576148/" target="_blank" rel="noreferrer">Karpicke &amp; Roediger, 2007 ${icon('external')}</a>
      </section>
      <section>
        <h2>Country coverage</h2>
        <p>The decks cover 193 UN members, Palestine, and Vatican City across six inhabited continents. North America includes Central America and the Caribbean. Continental assignments follow UN M49 groupings. Map boundaries use Natural Earth.</p>
        <div class="source-links">
          <a class="text-link" href="https://unstats.un.org/unsd/methodology/m49/overview/" target="_blank" rel="noreferrer">UN M49 ${icon('external')}</a>
          <a class="text-link" href="https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-admin-0-countries/" target="_blank" rel="noreferrer">Natural Earth ${icon('external')}</a>
        </div>
      </section>
    </div>`
}

function loadPracticeMap(country, showName, guess) {
  const element = document.querySelector('#study-map')
  const view = practiceView
  getGeography().then(geography => {
    if (element.isConnected) paintMap(element, geography, country, showName, view, guess)
  }).catch(() => {
    if (element.isConnected) {
      element.innerHTML = '<div class="map-failure"><p>The map couldn’t load.</p><button type="button" class="button button-outline" data-action="retry-map">Retry</button></div>'
    }
  })
}

function renderPractice() {
  const session = state.session
  const scope = session?.scope
  const home = scope === 'world' ? '#plans/world' : scope ? '#continents/' + scope : '#today'
  const regionName = planName(scope) || 'World'
  if (!session) {
    main.innerHTML = heading('Practice', 'Start a session from Today or choose a continent.') +
      `<a href="#today" class="button button-primary">Go to Today ${icon('arrow')}</a>`
    return
  }

  const item = session.steps[0]
  const count = session.newCount + session.reviewCount
  const practiced = Object.keys(session.recalled).length
  if (!item) {
    const correct = Object.values(session.results).filter(Boolean).length
    const queue = queueFor(state, scope, today)
    main.innerHTML = `${heading('Session complete', `${regionName} · ${countryCount(count)} practiced`)}
      <section class="plan-panel completion">
        <h2>${correct} of ${count} recalled</h2>
        <p>${session.retries > 0 ? `You retried ${countryCount(session.retries)}. ` : ''}${emptyQueueCopy(scope)}</p>
        ${session.shortBlock && queue.fresh.length ? '<p>Take a short break before your next block.</p>' : ''}
        <div class="button-row">
          <a href="${home}" class="button button-${queue.fresh.length || queue.due.length ? 'outline' : 'primary'}">${scope ? 'Back to ' + regionName : 'Back to Today'}</a>
          ${startButton(scope, queue)}
        </div>
      </section>`
    return
  }

  const country = countryById.get(item.id)
  const learn = item.kind === 'learn'
  const feedback = session.feedback
  const guess = countryById.get(feedback?.guess)
  const checkpoint = state.cards[country.id]?.sameDay
  const reviewTime = checkpoint?.day === today ? checkpoint.readyAt : null
  main.innerHTML = `${back(home, scope ? regionName : 'Today')}
    <div class="session-heading">
      <h1>${learn ? 'Study the map' : 'Name the highlighted country'}</h1>
      <div class="session-progress"><span>${practiced} / ${count} practiced</span><progress value="${practiced}" max="${count}" aria-label="Countries practiced"></progress></div>
    </div>
    <div class="exercise">
      <div class="study-map" id="study-map"><span class="muted">Loading map…</span></div>
      <div class="exercise-controls">
        ${learn ? `<div class="answer-display"><span class="muted">${regionById.get(country.region).name}</span><h2>${country.name}</h2>
          <p>Notice its outline and where it sits.</p></div>
          <button type="button" class="button button-primary" data-action="introduce" data-step="${country.id}">Continue ${icon('arrow')}</button>`
          : feedback ? `<div class="answer-display" role="status">
            <span class="${feedback.correct ? 'correct-text' : 'missed-text'}">${feedback.corrected ? 'Correct · typo fixed' : feedback.correct ? 'Correct' : 'Answer'}</span>
            <h2>${country.name}</h2>
            ${guess ? `<p class="wrong-guess"><span aria-hidden="true"></span>You guessed ${guess.name}.</p>` : ''}
            <p>${reviewTime > Date.now() ? `Next review today at ${formatTime(reviewTime)}.` :
              `Next review in ${plural(feedback.interval, 'day')}.`}${!feedback.correct && !item.retry ? ' You’ll also retry this session.' : ''}</p>
          </div><button type="button" class="button button-primary" data-action="continue" data-step="${country.id}">Continue ${icon('arrow')}</button>`
          : `<form id="answer-form" class="answer-form" data-step="${country.id}">
            <label class="sr-only" for="answer">Country name</label>
            <input id="answer" name="answer" type="text" placeholder="Country name" required maxlength="100" autocomplete="off" autocapitalize="words" spellcheck="false">
            <button class="button button-primary" type="submit">Check answer</button>
            <button class="button button-text reveal-button" type="button" data-action="reveal" data-step="${country.id}">Show answer</button>
          </form>`}
      </div>
    </div>`
  loadPracticeMap(country, learn || Boolean(feedback), guess)
}

function render(focus = false) {
  today = dayNumber()
  const [route, id] = readRoute()
  const scope = state.session?.scope
  const nav = route === 'practice' ? (scope === 'world' ? 'plans' : scope ? 'continents' : 'today') : route
  for (const link of document.querySelectorAll('[data-nav]')) {
    if (link.dataset.nav === nav) link.setAttribute('aria-current', 'page')
    else link.removeAttribute('aria-current')
  }
  dateLabel.textContent = formatDay(today, { weekday: 'long', month: 'long', day: 'numeric' })
  dateLabel.dateTime = new Date(today * 86_400_000).toISOString().slice(0, 10)
  main.dataset.page = route
  const views = {
    today: renderToday, continents: renderContinents, plans: renderPlans,
    method: renderMethod, practice: renderPractice,
  }
  views[route](id)
  clearTimeout(reviewTimer)
  const next = nextSameDayReview(state, undefined, today)
  if (next !== null && (route !== 'practice' || !activeSession())) {
    reviewTimer = setTimeout(() => render(), Math.max(0, next - Date.now()) + 30)
  }
  document.title = `${main.querySelector('h1').textContent} · Meridian`
  if (focus) {
    window.scrollTo({ top: 0, behavior: 'instant' })
    const target = route === 'practice' && matchMedia('(pointer: fine)').matches
      ? main.querySelector('#answer, .exercise-controls .button-primary') : null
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
  dialog.querySelector('h2').textContent = editing ? 'Edit study plan' : 'New study plan'
  submit.textContent = editing ? 'Update plan' : 'Create plan'
  submit.disabled = true
  if (!id || !planForm.elements.days.validity.valid) {
    preview.textContent = 'Enter a duration between 1 and 365 days.'
    return
  }
  const plan = makePlan(state, id, days, today)
  if (!plan.ids.length) {
    preview.textContent = 'You’ve already been introduced to every country in this plan. Due reviews are available in practice.'
    return
  }
  submit.disabled = false
  if (days === 1) {
    const blocks = Math.ceil(plan.ids.length / oneDayBlockSize)
    preview.innerHTML = `<strong>${countryCount(plan.ids.length)} to introduce today</strong>
      <span>${plural(blocks, 'study block')} of up to ${oneDayBlockSize} new countries, with same-day recall reviews.</span>
      <span>Daily reviews continue tomorrow.</span>`
    return
  }
  const { learningDays, reviewDays } = pace(days)
  const low = Math.floor(plan.ids.length / learningDays)
  const high = Math.ceil(plan.ids.length / learningDays)
  const rate = low === high ? countryCount(low) :
    !low ? `up to ${countryCount(high)}` : `${low}–${high} countries`
  const reserve = reviewDays ? ` The final ${plural(reviewDays, 'day')} ${reviewDays === 1 ? 'is' : 'are'} for due reviews.` : ''
  preview.innerHTML = `<strong>${countryCount(plan.ids.length)} to introduce</strong>
    <span>${rate.charAt(0).toUpperCase() + rate.slice(1)} per day during the introduction period.${reserve}</span>
    <span>${editing ? 'New target date' : 'Target date'} ${formatDay(today + days - 1, { month: 'long', day: 'numeric', year: 'numeric' })}.</span>`
}

function openPlan(region, trigger) {
  today = dayNumber()
  const [, id] = readRoute()
  focusReturn = trigger
  planForm.elements.region.value = region || id || regions[0].id
  planForm.elements.days.value = state.plans[planForm.elements.region.value]?.days ?? 14
  updatePreview()
  dialog.showModal()
}

function startPractice(scope) {
  const session = activeSession()
  if (session && (!scope || session.scope === scope)) {
    go('practice')
    return
  }
  const queue = queueFor(state, scope, dayNumber())
  if (!queue.fresh.length && !queue.due.length) {
    render()
    return
  }
  if (session && !window.confirm('Switch practice decks? Completed answers and countries you’ve seen will stay saved.')) return
  state.session = beginSession(scope || null, queue)
  practiceView = {}
  save()
  go('practice')
}

function performStudyAction(action, id) {
  const session = state.session
  if (session?.steps[0]?.id !== id) return
  if (action === 'introduce' && session.steps[0].kind === 'learn') {
    introduce(state, dayNumber())
    practiceView = {}
  } else if (action === 'continue' && session.feedback) {
    session.steps.shift()
    session.feedback = null
    practiceView = {}
  } else if (action === 'reveal' && !session.feedback) recall(state, { grade: 'incorrect' }, dayNumber())
  else return
  save()
  render(true)
}

document.addEventListener('click', event => {
  const button = event.target.closest('[data-action]')
  if (!button) return
  const { action, region, step } = button.dataset
  if (action === 'new-plan') openPlan(region, button)
  else if (action === 'close-dialog') dialog.close()
  else if (action === 'start') startPractice(region)
  else if (action === 'retry-map') render(true)
  else if (action === 'remove-plan' && state.plans[region]) {
    if (!window.confirm('Remove this plan? Your country progress and due reviews will stay saved.')) return
    delete state.plans[region]
    save()
    go('plans')
  } else if (step) performStudyAction(action, step)
})

document.addEventListener('submit', event => {
  if (event.target === planForm) {
    event.preventDefault()
    const id = planForm.elements.region.value
    const days = planForm.elements.days.valueAsNumber
    if (!planForm.checkValidity() || !planName(id)) return
    const start = dayNumber()
    const plan = makePlan(state, id, days, start)
    if (!plan.ids.length) {
      updatePreview()
      return
    }
    savePlan(state, id, plan, start)
    save()
    dialog.close()
    go('plans/' + id)
  } else if (event.target.id === 'answer-form') {
    event.preventDefault()
    const session = state.session
    const item = session?.steps[0]
    if (item?.id !== event.target.dataset.step || session.feedback) return
    const input = event.target.elements.answer
    if (!input.value.trim()) {
      input.focus()
      return
    }
    const answer = gradeAnswer(input.value, countryById.get(item.id))
    recall(state, answer, dayNumber())
    save()
    render(true)
  }
})

planForm.addEventListener('input', updatePreview)
dialog.addEventListener('close', () => {
  if (focusReturn?.isConnected) focusReturn.focus()
})
document.querySelector('.skip-link').addEventListener('click', event => {
  event.preventDefault()
  main.focus()
})
window.addEventListener('hashchange', () => render(true))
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
render()
