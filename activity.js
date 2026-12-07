const databaseName = 'meridian-activity'
const storeName = 'events'
const pageId = crypto.randomUUID()
const pending = new Set()
let databasePromise
let sequence = 0
let presentationSequence = 0
let current
let writeFailures = 0

function openDatabase() {
  if (databasePromise) return databasePromise
  databasePromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore(storeName, { keyPath: 'id', autoIncrement: true })
    }
    request.onsuccess = () => {
      const database = request.result
      database.onversionchange = () => {
        database.close()
        databasePromise = undefined
      }
      resolve(database)
    }
    request.onerror = () => reject(request.error)
  }).catch(error => {
    databasePromise = undefined
    throw error
  })
  return databasePromise
}

async function operate(mode, operation) {
  const database = await openDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, mode)
    const request = operation(transaction.objectStore(storeName))
    transaction.oncomplete = () => resolve(request.result)
    transaction.onabort = () => reject(transaction.error ?? request.error)
  })
}

export function logActivity(type, details = {}) {
  const now = new Date()
  const timestampMs = now.getTime()
  const utcOffsetMinutes = -now.getTimezoneOffset()
  const event = {
    type,
    timestampMs,
    utcOffsetMinutes,
    localDate: new Date(timestampMs + utcOffsetMinutes * 60_000).toISOString().slice(0, 10),
    pageId,
    pageSequence: ++sequence,
    pageElapsedMs: Math.round(performance.now()),
    ...structuredClone(details),
  }
  const write = operate('readwrite', store => store.add(event)).catch(() => {
    writeFailures++
    window.dispatchEvent(new Event('meridian-activity-error'))
  })
  pending.add(write)
  write.then(() => pending.delete(write))
}

export async function readActivity() {
  await Promise.all(pending)
  const events = await operate('readonly', store => store.getAll())
  return { events, writeFailuresInThisPage: writeFailures }
}

export async function countActivity() {
  await Promise.all(pending)
  return operate('readonly', store => store.count())
}

function isAttentive() {
  return document.visibilityState === 'visible' && document.hasFocus()
}

function focusedTime(now) {
  return current.focusedMs + (current.focusStarted === null ? 0 : now - current.focusStarted)
}

function timing() {
  const now = performance.now()
  const focusedMs = focusedTime(now)
  const mapReady = current.mapReady
  return {
    elapsedMs: Math.round(now - current.started),
    focusedMs: Math.round(focusedMs),
    afterMapReadyMs: mapReady === null ? null : Math.round(now - mapReady),
    focusedAfterMapReadyMs: mapReady === null ? null : Math.round(focusedMs - current.focusedAtMapReady),
    firstInputAfterMs: current.firstInput === null ? null : Math.round(current.firstInput - current.started),
    inputEvents: current.inputEvents,
  }
}

export function logPromptActivity(type, details = {}) {
  if (!current) return
  logActivity(type, {
    ...current.context,
    presentationId: current.id,
    timing: timing(),
    ...details,
  })
}

export function showPrompt(context, reason = 'view_changed') {
  if (context && current?.context.promptId === context.promptId &&
      current.context.phase === context.phase) return

  if (current) logPromptActivity('prompt_left', { reason })
  current = null
  if (!context) return

  const now = performance.now()
  current = {
    id: pageId + ':' + ++presentationSequence,
    context: structuredClone(context), started: now, focusedMs: 0, focusStarted: isAttentive() ? now : null,
    mapReady: null, focusedAtMapReady: 0, firstInput: null, inputEvents: 0,
  }
  logPromptActivity('prompt_viewed', { focused: current.focusStarted !== null })
}

export function noteMapReady(details) {
  if (!current || current.mapReady !== null) return
  const now = performance.now()
  current.focusedAtMapReady = focusedTime(now)
  current.mapReady = now
  logPromptActivity('map_ready', details)
}

export function noteAnswerEdit(event) {
  if (current?.context.phase !== 'recall') return
  current.firstInput ??= performance.now()
  current.inputEvents++
  logPromptActivity('answer_edited', {
    inputType: event.inputType ?? null,
    composing: Boolean(event.isComposing),
    value: event.target.value,
  })
}

function attentionChanged() {
  if (!current || isAttentive() === (current.focusStarted !== null)) return
  const now = performance.now()
  current.focusedMs = focusedTime(now)
  const focused = isAttentive()
  current.focusStarted = focused ? now : null
  logPromptActivity('prompt_attention_changed', { focused, visibility: document.visibilityState })
}

document.addEventListener('visibilitychange', attentionChanged)
window.addEventListener('focus', attentionChanged)
window.addEventListener('blur', attentionChanged)
window.addEventListener('pagehide', event => {
  showPrompt(null, 'page_hidden')
  logActivity('page_hidden', { cached: event.persisted })
})
