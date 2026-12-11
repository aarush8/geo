import { exploreFeatureVisible, getExploreGeography, paintExploreMap } from './map.js'
import { featureDecks, placeById } from './study.js'
import { logActivity } from './activity.js'
import { compactMaps, setupPopup } from './map-layout.js'

const revealDuration = 4000
const touchRevealDuration = 2800
const layers = [{ id: 'countries', name: 'Countries' }, { id: 'regions', name: 'Regions & territories' }, ...featureDecks]
const layerNames = new Map(layers.map(({ id, name }) => [id, name]))
layerNames.set('countries', 'country')
layerNames.set('states', 'U.S. state')

function fold(value) {
  return value.toLowerCase().normalize('NFD').replace(/\p{M}|[^\p{L}\p{N}]/gu, '')
}

function positionLabels(labels, { width, height, scaleX, scaleY, originX, originY, controlsBox }) {
  const occupied = controlsBox ? [controlsBox] : []
  const worldWidth = 360 * scaleX
  for (const { element, place, size } of labels) {
    const unwrapped = originX + place.longitude * scaleX
    const x = unwrapped + worldWidth * Math.round((width / 2 - unwrapped) / worldWidth)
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

export function mountExplore(main, settings, saveSettings) {
  main.innerHTML = `
    <div class="page-heading explore-heading">
      <h1 id="explore-heading">Explore the map</h1>
      <p class="explore-desktop-hint">Click to see a place’s name. Right-click to pin or unpin it.</p>
      <p class="explore-touch-hint">Tap to pin a name. Press and hold for a preview.</p>
    </div>
    <section class="exercise explore-panel" aria-labelledby="explore-heading">
      <div class="explore-settings">
      <fieldset class="explore-layers">
        <legend class="sr-only">Map layers</legend>
        <label><input type="checkbox" data-layer="all"> All</label>
        ${layers.map(({ id, name }) => `<label><input type="checkbox" data-layer="${id}"> ${name}</label>`).join('')}
      </fieldset>
      <div class="explore-toolbar">
        <form class="explore-search">
          <label class="sr-only" for="country-search">Find a place</label>
          <input id="country-search" type="search" list="explore-places" placeholder="Find a place" autocomplete="off"
            enterkeyhint="search" data-map-input required>
          <datalist id="explore-places"></datalist>
          <button class="button button-outline" type="submit" disabled>Find</button>
        </form>
        <div class="button-row">
          <button type="button" id="pin-place" class="button button-outline" disabled>Pin label</button>
          <button type="button" id="clear-pins" class="button button-text" disabled>Clear all</button>
        </div>
      </div>
      <p class="explore-message" role="status" hidden></p>
      </div>
      <button class="button button-outline explore-options-button" type="button" aria-haspopup="dialog" aria-controls="explore-options">
        <svg class="icon" aria-hidden="true"><use href="#i-layers"/></svg>Map options
      </button>
      <div id="explore-map" class="study-map explore-map"><span class="muted">Loading map…</span></div>
      <div class="explore-pins" hidden>
        <h2>Pinned labels</h2>
        <ul aria-label="Pinned places"></ul>
      </div>
      <p class="sr-only" role="status" id="explore-announcement"></p>
      <dialog class="mobile-sheet" id="explore-options" aria-labelledby="explore-options-title">
        <form method="dialog" class="dialog-heading">
          <h2 id="explore-options-title">Map options</h2>
          <button class="icon-button" aria-label="Close map options" autofocus><svg class="icon" aria-hidden="true"><use href="#i-close"/></svg></button>
        </form>
        <p>Tap a place to pin its name. Press and hold to preview it.</p>
      </dialog>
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
  const layerPicker = main.querySelector('.explore-layers')
  const allLayers = layerPicker.querySelector('[data-layer="all"]')
  const layerBoxes = [...layerPicker.querySelectorAll('input')].filter(box => box !== allLayers)
  const panel = main.querySelector('.explore-panel')
  const settingsPanel = main.querySelector('.explore-settings')
  const options = main.querySelector('#explore-options')
  const optionsButton = main.querySelector('.explore-options-button')
  setupPopup(options, optionsButton)
  function layoutOptions() {
    if (compactMaps.matches) options.append(settingsPanel, pinsPanel)
    else {
      if (options.open) options.close()
      panel.prepend(settingsPanel)
      panel.insertBefore(pinsPanel, announcement)
    }
  }
  compactMaps.addEventListener('change', layoutOptions)
  layoutOptions()
  let pins = new Map(settings.pins.map(place => [place.id, place]))
  let enabledLayers = new Set(settings.layers)
  let places = new Map()
  let searchOptions = []
  let labels = []
  let overlay
  let map
  let selected
  let preview
  let hideTimer

  function isVisible(id) {
    return exploreFeatureVisible(places.get(id), enabledLayers)
  }

  function refreshLayers() {
    for (const input of layerBoxes) input.checked = enabledLayers.has(input.dataset.layer)
    allLayers.checked = enabledLayers.size === layers.length
    allLayers.indeterminate = enabledLayers.size > 0 && !allLayers.checked
    if (!map) return

    datalist.replaceChildren()
    const visible = [...places].filter(([id]) => isVisible(id))
    const counts = new Map()
    for (const [, place] of visible) {
      const name = fold(place.label)
      counts.set(name, (counts.get(name) ?? 0) + 1)
    }
    searchOptions = visible.map(([id, place]) => {
      const suggestion = counts.get(fold(place.label)) > 1 ? `${place.label} (${layerNames.get(place.category)})` : place.label
      return { id, suggestion, name: fold(place.name), label: fold(place.label), aliases: place.aliases }
    }).sort((a, b) => a.suggestion.localeCompare(b.suggestion))
    for (const { suggestion } of searchOptions) {
      const option = document.createElement('option')
      option.value = suggestion
      datalist.append(option)
    }
    map.setLayers(enabledLayers)
    refreshPins()
  }

  function refreshLabels() {
    if (!map) return
    labels = []
    overlay.replaceChildren()
    const visible = [...pins.values()].filter(place => isVisible(place.id))
    if (preview && !pins.has(preview.id) && isVisible(preview.id)) visible.push(preview)
    for (const place of visible) {
      const element = document.createElement('span')
      element.className = 'explore-label'
      element.dataset.country = place.id
      element.classList.toggle('is-pinned', pins.has(place.id))
      element.textContent = places.get(place.id).label
      overlay.append(element)
      labels.push({ element, place })
    }
    for (const label of labels) label.size = { width: label.element.offsetWidth, height: label.element.offsetHeight }
    map.highlight(visible.map(place => place.id))
    pinButton.disabled = !selected || !isVisible(selected.id) || pins.has(selected.id)
    pinButton.title = pinButton.disabled ? '' : `Pin ${places.get(selected.id).label}`
  }

  function refreshPins() {
    pinsList.replaceChildren()
    for (const place of pins.values()) {
      if (!isVisible(place.id)) continue
      const row = document.createElement('li')
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'pinned-place'
      button.dataset.place = place.id
      button.textContent = places.get(place.id).label
      button.title = `Center on ${button.textContent}`
      row.append(button)
      pinsList.append(row)
    }
    pinsPanel.hidden = !pinsList.children.length
    clearButton.disabled = !pins.size
    refreshLabels()
  }

  function recordPins() {
    saveSettings({ explorePins: [...pins.values()] })
  }

  function logPlace(type, { id, longitude, latitude }, source) {
    const { category, countryId } = places.get(id)
    const ids = category === 'countries' ? { countryId: id } : category === 'regions' ?
      { mapUnitId: id, ...(countryId ? { countryId } : {}) } : { featureId: id }
    logActivity(type, {
      ...ids, category, longitude, latitude, source,
    })
  }

  function pin(place, source) {
    clearTimeout(hideTimer)
    selected = null
    preview = null
    const removed = source === 'right_click' && pins.delete(place.id)
    if (removed || !pins.has(place.id)) {
      if (!removed) pins.set(place.id, place)
      recordPins()
      logPlace(removed ? 'explore_label_unpinned' : 'explore_label_pinned', place, source)
    }
    announcement.textContent = `${places.get(place.id).label} ${removed ? 'unpinned' : 'pinned'}.`
    refreshPins()
  }

  function reveal(place, source) {
    clearTimeout(hideTimer)
    selected = place
    preview = place
    announcement.textContent = places.get(place.id).label
    logPlace('explore_country_revealed', place, source)
    refreshLabels()
    hideTimer = setTimeout(() => {
      preview = null
      if (container.isConnected) refreshLabels()
    }, source === 'touch_hold' ? touchRevealDuration : revealDuration)
  }

  function sync(saved, selectedLayers) {
    const resolved = map ? saved.map(place => map.resolvePin(place)) : saved
    pins = new Map(resolved.filter(place => !map || places.has(place.id)).map(place => [place.id, place]))
    if (resolved.some((place, index) => place.id !== saved[index].id)) recordPins()
    enabledLayers = new Set(layers.filter(({ id }) => selectedLayers.includes(id)).map(({ id }) => id))
    refreshLayers()
  }

  function load() {
    container.innerHTML = '<span class="muted">Loading map…</span>'
    getExploreGeography().then(geography => {
      if (!container.isConnected) return
      places = new Map([...geography.features].map(([id, feature]) => {
        const place = placeById.get(id)
        const name = place?.name ?? feature.name ?? id
        const parent = placeById.get(feature.countryId)?.name ?? geography.features.get(feature.countryId)?.name
        const label = feature.displayParent && parent && !name.includes(parent) ? `${name} (${parent})` : name
        return [id, {
          name, label, category: feature.category, countryId: feature.countryId, standalone: feature.standalone,
          aliases: (place?.aliases ?? []).map(fold),
        }]
      }))
      map = paintExploreMap(container, geography, {
        layers: enabledLayers,
        onPick: (place, pinned, source) => pinned ? pin(place, source) : reveal(place, source),
        onFrame: frame => positionLabels(labels, frame),
        onActivity: activity => {
          if (container.isConnected) logActivity('explore_map_interaction', activity)
        },
      })
      overlay = document.createElement('div')
      overlay.className = 'explore-labels'
      overlay.setAttribute('aria-hidden', 'true')
      container.append(overlay)
      find.disabled = false
      sync([...pins.values()], [...enabledLayers])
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
    let matches = searchOptions.filter(({ suggestion }) => fold(suggestion) === query)
    if (!matches.length && query) {
      matches = searchOptions.filter(({ name, label }) => name === query || label === query)
      if (!matches.length) matches = searchOptions.filter(({ aliases }) => aliases.includes(query))
      if (!matches.length) matches = searchOptions.filter(({ suggestion, name, aliases }) =>
        fold(suggestion).startsWith(query) || name.startsWith(query) || aliases.some(alias => alias.startsWith(query)))
    }
    if (matches.length !== 1) {
      message.textContent = matches.length === 2 ? `Choose ${matches[0].suggestion} or ${matches[1].suggestion}.` :
        matches.length ? 'Choose a place from the search suggestions.' : 'No place matches in the selected layers.'
      message.hidden = false
      return
    }
    message.hidden = true
    const { id, suggestion } = matches[0]
    input.value = suggestion
    reveal(map.center({ id }), 'search')
    if (options.open) options.close()
  })
  input.addEventListener('input', () => { message.hidden = true })
  layerPicker.addEventListener('change', event => {
    const layer = event.target.dataset.layer
    if (!layer) return
    const next = layer === 'all' ? (event.target.checked ? layers.map(({ id }) => id) : []) :
      layerBoxes.filter(box => box.checked).map(box => box.dataset.layer)
    enabledLayers = new Set(next)
    saveSettings({ exploreLayers: next })
    logActivity('explore_layers_changed', { layers: next })
    message.hidden = true
    refreshLayers()
  })
  pinButton.addEventListener('click', () => {
    if (selected) {
      pin(selected, 'button')
      if (options.open) options.close()
    }
  })
  clearButton.addEventListener('click', () => {
    clearTimeout(hideTimer)
    selected = null
    preview = null
    const all = [...pins.keys()]
    logActivity('explore_labels_cleared', {
      countryIds: [...new Set(all.flatMap(id => {
        const { category, countryId } = places.get(id)
        return category === 'countries' ? [id] : countryId ? [countryId] : []
      }))],
      mapUnitIds: all.filter(id => places.get(id).category === 'regions'),
      featureIds: all.filter(id => !['countries', 'regions'].includes(places.get(id).category)),
    })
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
    if (options.open) options.close()
  })

  refreshLayers()
  load()
  return { sync, dispose() {
    compactMaps.removeEventListener('change', layoutOptions)
    clearTimeout(hideTimer)
  } }
}
