import { getGeography, paintExploreMap } from './map.js'
import { countryById } from './study.js'
import { logActivity } from './activity.js'

const revealDuration = 4000

function fold(value) {
  return value.toLowerCase().normalize('NFD').replace(/\p{M}|[^\p{L}\p{N}]/gu, '')
}

function positionLabels(labels, { width, height, scaleX, scaleY, originX, originY }) {
  const occupied = [{ x: width - 56, y: 0, width: 56, height: 133 }]
  for (const { element, place, size } of labels) {
    const x = originX + place.longitude * scaleX
    const y = originY - place.latitude * scaleY
    const visible = x >= 0 && x <= width && y >= 0 && y <= height
    element.hidden = !visible
    if (!visible) continue

    const candidates = [
      [x - size.width / 2, y - size.height - 10],
      [x - size.width / 2, y + 10],
      [x + 10, y - size.height / 2],
      [x - size.width - 10, y - size.height / 2],
      [x - size.width / 2, y - 2 * size.height - 17],
    ].map(([left, top]) => ({
      x: Math.max(4, Math.min(width - size.width - 4, left)),
      y: Math.max(4, Math.min(height - size.height - 4, top)),
      ...size,
    }))
    const chosen = candidates.find(candidate => occupied.every(box =>
      candidate.x + candidate.width + 3 <= box.x || box.x + box.width + 3 <= candidate.x ||
      candidate.y + candidate.height + 3 <= box.y || box.y + box.height + 3 <= candidate.y
    )) ?? candidates[0]
    occupied.push(chosen)
    element.style.transform = `translate(${Math.round(chosen.x)}px, ${Math.round(chosen.y)}px)`
  }
}

export function mountExplore(main, savedPins, savePins) {
  main.innerHTML = `
    <div class="page-heading">
      <h1 id="explore-heading">Explore the map</h1>
      <p>Click or tap a country to see its name. Right-click or choose Pin label to keep it.</p>
    </div>
    <section class="exercise explore-panel" aria-labelledby="explore-heading">
      <div class="explore-toolbar">
        <form class="explore-search">
          <label class="sr-only" for="country-search">Find a country</label>
          <input id="country-search" type="search" list="explore-places" placeholder="Find a country" autocomplete="off" required disabled>
          <datalist id="explore-places"></datalist>
          <button class="button button-outline" type="submit" disabled>Find</button>
        </form>
        <div class="button-row">
          <button type="button" id="pin-place" class="button button-outline" disabled>Pin label</button>
          <button type="button" id="clear-pins" class="button button-text" disabled>Clear all</button>
        </div>
      </div>
      <p class="explore-message" role="status" hidden></p>
      <div id="explore-map" class="study-map explore-map"><span class="muted">Loading map…</span></div>
      <div class="explore-pins" hidden>
        <h2>Pinned labels</h2>
        <ul aria-label="Pinned places"></ul>
      </div>
      <p class="sr-only" role="status" id="explore-announcement"></p>
    </section>`

  const container = main.querySelector('#explore-map')
  const search = main.querySelector('.explore-search')
  const input = search.querySelector('input')
  const find = search.querySelector('button')
  const datalist = search.querySelector('datalist')
  const pinButton = main.querySelector('#pin-place')
  const clearButton = main.querySelector('#clear-pins')
  const message = main.querySelector('.explore-message')
  const pinsPanel = main.querySelector('.explore-pins')
  const pinsList = pinsPanel.querySelector('ul')
  const announcement = main.querySelector('#explore-announcement')
  let pins = new Map(savedPins.map(place => [place.id, place]))
  let places = new Map()
  let labels = []
  let overlay
  let map
  let selected
  let hideTimer

  function refreshLabels() {
    if (!map) return
    labels = []
    overlay.replaceChildren()
    const visible = [...pins.values()]
    if (selected && !pins.has(selected.id)) visible.push(selected)
    for (const place of visible) {
      const element = document.createElement('span')
      element.className = 'explore-label'
      element.dataset.country = place.id
      element.classList.toggle('is-pinned', pins.has(place.id))
      element.textContent = places.get(place.id).name
      overlay.append(element)
      labels.push({ element, place })
    }
    for (const label of labels) label.size = { width: label.element.offsetWidth, height: label.element.offsetHeight }
    map.highlight(visible.map(place => place.id))
    pinButton.disabled = !selected || pins.has(selected.id)
  }

  function refreshPins() {
    pinsList.replaceChildren()
    for (const place of pins.values()) {
      const row = document.createElement('li')
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'pinned-place'
      button.dataset.place = place.id
      button.textContent = places.get(place.id).name
      button.title = `Center on ${button.textContent}`
      row.append(button)
      pinsList.append(row)
    }
    pinsPanel.hidden = !pins.size
    clearButton.disabled = !pins.size
    refreshLabels()
  }

  function recordPins() {
    savePins([...pins.values()])
  }

  function logPlace(type, { id, longitude, latitude }, source) {
    logActivity(type, { countryId: id, longitude, latitude, source })
  }

  function pin(place, source) {
    clearTimeout(hideTimer)
    selected = null
    if (!pins.has(place.id)) {
      pins.set(place.id, place)
      recordPins()
      logPlace('explore_label_pinned', place, source)
    }
    announcement.textContent = `${places.get(place.id).name} pinned.`
    refreshPins()
  }

  function reveal(place, source) {
    clearTimeout(hideTimer)
    selected = place
    announcement.textContent = places.get(place.id).name
    logPlace('explore_country_revealed', place, source)
    refreshLabels()
    hideTimer = setTimeout(() => {
      selected = null
      if (container.isConnected) refreshLabels()
    }, revealDuration)
  }

  function syncPins(saved) {
    pins = new Map(saved.filter(place => !map || places.has(place.id)).map(place => [place.id, place]))
    if (map) refreshPins()
  }

  function load() {
    container.innerHTML = '<span class="muted">Loading map…</span>'
    getGeography().then(geography => {
      if (!container.isConnected) return
      places = new Map([...geography.features].map(([id, feature]) => {
        const country = countryById.get(id)
        const name = country?.name ?? feature.name ?? id
        return [id, { name, names: [name, ...(country?.aliases ?? [])].map(fold) }]
      }))
      const sorted = [...places.values()].map(place => place.name).sort((a, b) => a.localeCompare(b))
      for (const name of sorted) {
        const option = document.createElement('option')
        option.value = name
        datalist.append(option)
      }
      map = paintExploreMap(container, geography, {
        onPick: (place, pinned) => pinned ? pin(place, 'map') : reveal(place, 'map'),
        onFrame: frame => positionLabels(labels, frame),
        onActivity: activity => {
          if (container.isConnected) logActivity('explore_map_interaction', activity)
        },
      })
      overlay = document.createElement('div')
      overlay.className = 'explore-labels'
      overlay.setAttribute('aria-hidden', 'true')
      container.append(overlay)
      input.disabled = false
      find.disabled = false
      syncPins([...pins.values()])
    }).catch(() => {
      if (!container.isConnected) return
      container.innerHTML = '<div class="map-failure"><p>The map couldn’t load.</p><button type="button" class="button button-outline">Retry</button></div>'
      container.querySelector('button').addEventListener('click', load)
    })
  }

  search.addEventListener('submit', event => {
    event.preventDefault()
    if (!map) return
    const query = fold(input.value)
    const entries = [...places]
    const exact = entries.filter(([, place]) => place.names.includes(query))
    const matches = exact.length ? exact : query ? entries.filter(([, place]) =>
      place.names.some(name => name.startsWith(query))) : []
    if (matches.length !== 1) {
      message.textContent = matches.length ? 'Choose a place from the search suggestions.' : 'No place matches that search.'
      message.hidden = false
      return
    }
    message.hidden = true
    const [id, place] = matches[0]
    input.value = place.name
    reveal(map.center({ id }), 'search')
  })
  input.addEventListener('input', () => { message.hidden = true })
  pinButton.addEventListener('click', () => {
    if (selected) pin(selected, 'button')
  })
  clearButton.addEventListener('click', () => {
    clearTimeout(hideTimer)
    selected = null
    logActivity('explore_labels_cleared', { countryIds: [...pins.keys()] })
    pins.clear()
    recordPins()
    announcement.textContent = 'All pinned labels cleared.'
    refreshPins()
  })
  pinsList.addEventListener('click', event => {
    const place = pins.get(event.target.closest('[data-place]')?.dataset.place)
    if (!place) return
    map.center(place)
    logPlace('explore_pin_opened', place, 'pinned_list')
  })

  load()
  return { syncPins }
}
