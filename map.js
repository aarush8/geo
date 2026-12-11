import { compactMaps, setupMapResize } from './map-layout.js'
import { countries as countryCatalog } from './catalog.js'
import { features as featureCatalog } from './feature-catalog.js'

let mapPromise
let featureMapPromise
let exploreMapPromise
const featureMetadata = new Map(featureCatalog.map(feature => [feature.id, feature]))
const countryIds = new Set(countryCatalog.map(country => country.id))
const marineLayers = ['oceans', 'seas']
const overlayLayers = [...marineLayers, 'lakes', 'states', 'regions']
const landLayers = ['lakes', 'states', 'regions', 'countries']
const mapAspect = 0.86

function wrapCoordinate(value, period) {
  return value - period * Math.floor((value + period / 2) / period)
}

function bounds(ring) {
  let west = Infinity
  let south = Infinity
  let east = -Infinity
  let north = -Infinity
  for (const [lon, lat] of ring) {
    west = Math.min(west, lon)
    south = Math.min(south, lat)
    east = Math.max(east, lon)
    north = Math.max(north, lat)
  }
  return [west, south, east, north]
}

function polygonPath(rings, tolerance = 0) {
  const path = new Path2D()
  const minimumDistance = tolerance ** 2
  for (const ring of rings) {
    let [lastLon, lastLat] = ring[0]
    path.moveTo(lastLon, -lastLat)
    for (const [lon, lat] of ring) {
      if ((lon - lastLon) ** 2 + (lat - lastLat) ** 2 <= minimumDistance) continue
      path.lineTo(lon, -lat)
      lastLon = lon
      lastLat = lat
    }
    path.closePath()
  }
  return path
}

function readGeography(file) {
  return fetch(new URL(file, import.meta.url))
    .then(response => {
      if (!response.ok) throw new Error('Unable to load map data')
      return response.json()
    })
    .then(data => {
      const features = new Map(data.map(([id, coordinates, polygons, name, countryId, displayParent]) => [
        id, {
          coordinates, name: featureMetadata.get(id)?.name ?? name,
          countryId: countryId === id ? undefined : countryId, displayParent,
          category: featureMetadata.get(id)?.category ?? 'countries',
          polygons: polygons.map(rings => {
            const path = polygonPath(rings)
            return {
              box: bounds(rings[0]),
              path,
              overview: rings[0].length > 70 ? polygonPath(rings, 0.2) : path,
            }
          }),
        },
      ]))
      return features
    })
}

export function getGeography(includeFeatures = false) {
  mapPromise ??= readGeography('./assets/geography.json')
    .then(features => ({
      features, polygons: [...features.values()].flatMap(feature => feature.polygons),
    }))
    .catch(error => {
      mapPromise = undefined
      throw error
    })
  if (!includeFeatures) return mapPromise

  featureMapPromise ??= Promise.all([mapPromise, readGeography('./assets/physical-geography.json')])
    .then(([land, extra]) => ({
      ...land, features: new Map([...land.features, ...extra]),
      overlays: Object.fromEntries(overlayLayers.map(category => [
        category, [...extra.values()].filter(feature => feature.category === category),
      ])),
    }))
    .catch(error => {
      featureMapPromise = undefined
      throw error
    })
  return featureMapPromise
}

export function getExploreGeography() {
  exploreMapPromise ??= Promise.all([getGeography(true), readGeography('./assets/map-units.json')])
    .then(([geography, units]) => {
      const unitsByCountry = new Map()
      const regions = new Map()
      for (const [id, feature] of units) {
        if (countryIds.has(id)) continue
        const region = { ...feature, category: 'regions' }
        regions.set(id, region)
        const parent = region.countryId
        if (!parent) continue
        if (!unitsByCountry.has(parent)) unitsByCountry.set(parent, [])
        unitsByCountry.get(parent).push([id, region])
      }
      const primary = new Map()
      const baseLand = []
      for (const [id, feature] of geography.features) {
        if (feature.category === 'countries') baseLand.push([id, feature])
        if (feature.category !== 'countries' || countryIds.has(id)) {
          primary.set(id, feature)
        } else {
          regions.set(id, { ...(regions.get(id) ?? feature), category: 'regions', standalone: true })
        }
      }
      const regionOverlays = [...regions].filter(([id]) => units.has(id) || !unitsByCountry.has(id))
      return {
        ...geography, features: new Map([...regions, ...primary]), unitsByCountry, baseLand, regionOverlays,
        overlays: { ...geography.overlays, regions: regionOverlays.map(([, feature]) => feature) },
      }
    })
    .catch(error => {
      exploreMapPromise = undefined
      throw error
    })
  return exploreMapPromise
}

export function exploreFeatureVisible(feature, enabled) {
  return enabled.has(feature?.category) || Boolean(feature?.standalone && enabled.has('countries'))
}

const focus = {
  AUS: [134, -27],
  CAN: [-98, 59],
  RUS: [94, 60],
  USA: [-98, 39],
  IDN: [117, -3],
  NZL: [171, -41],
}

function zoomButton(action, label, icon) {
  return `<button type="button" class="map-button" data-map-action="${action}" aria-label="${label}" title="${label}">
    <svg class="icon" aria-hidden="true"><use href="#i-${icon}"/></svg></button>`
}

function drawLand(context, polygons, viewport, wrap, overview, outlined = true) {
  const { west, east, south, north, scaleX, scaleY } = viewport
  const shift = wrap * 360
  for (const polygon of polygons) {
    const [left, bottom, right, top] = polygon.box
    if (right + shift < west || left + shift > east || top < south || bottom > north) continue
    if (Math.max((right - left) * scaleX, (top - bottom) * scaleY) < 0.6) continue
    const path = overview ? polygon.overview : polygon.path
    context.fill(path, 'evenodd')
    if (outlined) context.stroke(path)
  }
}

function mapCountry(geography, country) {
  const feature = geography.features.get(country.id)
  const [longitude, latitude] = focus[country.id] ?? feature.coordinates
  const nearby = feature.polygons.map(({ box: [west, south, east, north] }) => {
    const shift = 360 * Math.round((longitude - (west + east) / 2) / 360)
    return [west + shift, south, east + shift, north]
  }).filter(([west, south, east, north]) => !['regions', 'countries'].includes(feature.category) || (
    longitude >= west - 15 && longitude <= east + 15 &&
    latitude >= south - 13 && latitude <= north + 13
  ))
  const extentX = Math.max(0, ...nearby.map(([west, , east]) => Math.max(longitude - west, east - longitude)))
  const extentY = Math.max(0, ...nearby.map(([, south, , north]) => Math.max(latitude - south, north - latitude)))
  const spanX = Math.max(0, ...nearby.map(([west, , east]) => east - west))
  const spanY = Math.max(0, ...nearby.map(([, south, , north]) => north - south))
  return {
    longitude, latitude, spanX, spanY, category: feature.category, polygons: feature.polygons,
    extentX: Math.min(extentX, 180),
    extentY: Math.min(extentY, 90),
  }
}

function comparisonFrame(target, wrong) {
  const guessLongitude = wrong.longitude + 360 * Math.round((target.longitude - wrong.longitude) / 360)
  const west = Math.min(target.longitude - target.extentX, guessLongitude - wrong.extentX)
  const east = Math.max(target.longitude + target.extentX, guessLongitude + wrong.extentX)
  const south = Math.min(target.latitude - target.extentY, wrong.latitude - wrong.extentY)
  const north = Math.max(target.latitude + target.extentY, wrong.latitude + wrong.extentY)
  return { longitude: (west + east) / 2, latitude: (south + north) / 2, width: east - west, height: north - south }
}

export function paintMap(container, geography, country, showName, view, guess, onActivity) {
  const target = mapCountry(geography, country)
  const wrong = guess && mapCountry(geography, guess)
  const viewKey = guess ? `${country.id}:${guess.id}` : country.id
  const subject = country.category ? 'place' : 'country'
  let description = `Map with one ${subject} highlighted`
  if (guess) description = country.category
    ? `Map showing the answer ${country.name} and the guess ${guess.name} in red`
    : `Map showing ${country.name} in green and ${guess.name} in red`
  else if (showName) description = `Map highlighting ${country.name}`
  createMap(container, geography, { target, wrong, description, view, viewKey, onActivity })
}

export function paintExploreMap(container, geography, { onPick, onFrame, onActivity, layers }) {
  return createMap(container, geography, {
    description: 'Interactive world map',
    view: {}, viewKey: 'explore', onPick, onFrame, onActivity, initialLayers: layers,
  })
}

function createMap(container, geography, { target, wrong, description, view, viewKey, onActivity, onPick, onFrame, initialLayers }) {
  const exploring = !target
  const comparison = wrong && comparisonFrame(target, wrong)
  const aspect = mapAspect
  const worldWidth = 360 * aspect
  const fullLongitude = target?.spanX > 359 || wrong?.spanX > 359
  const focused = Boolean(container.closest('.map-focus'))
  const focusLabel = focused ? 'Exit focus mode' : 'Focus mode'

  container.innerHTML = `
    <canvas id="interactive-map" class="map-canvas" role="img" aria-describedby="map-help" tabindex="0"></canvas>
    <div class="map-resize" role="separator" aria-label="Map height" aria-orientation="horizontal"
      aria-controls="interactive-map" aria-describedby="map-resize-help" tabindex="0">
      <span aria-hidden="true"></span>
    </div>
    <span class="sr-only" id="map-help">Drag or use arrow keys to pan. Pinch or use plus and minus to zoom.${exploring ? ' Tap a place to pin it. Press and hold to preview its name.' : ''}</span>
    <span class="sr-only" id="map-resize-help">Drag vertically or use the up and down arrow keys. Press Home or double-click to reset.</span>
    <div class="map-tools" role="group" aria-label="Map controls">
      ${zoomButton('in', 'Zoom in', 'plus')}
      ${zoomButton('out', 'Zoom out', 'minus')}
      ${zoomButton('reset', 'Reset map view', 'reset')}
      <button type="button" class="map-button" data-action="toggle-map-focus" aria-label="${focusLabel}"
        aria-pressed="${focused}" title="${focusLabel}">
        <svg class="icon" aria-hidden="true"><use href="#i-${focused ? 'exit-fullscreen' : 'fullscreen'}"/></svg>
      </button>
    </div>`

  const canvas = container.querySelector('.map-canvas')
  canvas.setAttribute('aria-label', description)
  const context = canvas.getContext('2d', { alpha: false })
  if (!context) throw new Error('Map canvas unavailable')
  const style = getComputedStyle(canvas)
  const water = style.getPropertyValue('--map-water').trim()
  const land = style.getPropertyValue('--map-land').trim()
  const highlight = style.getPropertyValue('--map-highlight').trim()
  const waterHighlight = style.getPropertyValue('--map-water-highlight').trim()
  const outline = style.getPropertyValue('--map-outline').trim()
  const wrongColor = style.getPropertyValue('--map-wrong').trim()
  const layerColors = Object.fromEntries(overlayLayers.map(category => [
    category, style.getPropertyValue(`--map-layer-${category}`).trim(),
  ]))
  const colorFor = area => ['countries', 'regions', 'states'].includes(area.category) ? highlight : waterHighlight
  let layers = target ? [{ area: target, color: colorFor(target) }] : []
  if (wrong) layers.unshift({ area: wrong, color: wrongColor })
  let enabled = new Set(initialLayers ?? ['countries', ...(target?.category === 'states' ? ['states'] : [])])
  const overlayPolygons = Object.fromEntries(Object.entries(geography.overlays ?? {}).map(([key, areas]) => [
    key, areas.flatMap(area => area.polygons),
  ]))
  const byLayer = {}
  if (onPick) {
    for (const entry of geography.features) {
      const { category } = entry[1]
      if (category !== 'countries' && category !== 'regions') (byLayer[category] ??= []).push(entry)
    }
    byLayer.countries = geography.baseLand
    byLayer.regions = geography.regionOverlays
    for (const [category, entries] of Object.entries(byLayer)) byLayer[category] = entries.slice().reverse()
  }
  const controls = container.querySelector('.map-tools')
  const zoomIn = controls.querySelector('[data-map-action="in"]')
  const zoomOut = controls.querySelector('[data-map-action="out"]')
  const maxZoom = exploring ? 64 : 8
  let width, height, baseHeight, minZoom, initial
  let controlsBox
  let frame
  let hasDrawn = false

  function report(kind, details = {}) {
    onActivity?.({
      kind, zoom: view.zoom, longitude: view.x / aspect, latitude: -view.y,
      width, height, ...details,
    })
  }

  function draw() {
    frame = undefined
    if (!canvas.isConnected || !width || !height) return
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2)
    const pixelWidth = Math.round(width * pixelRatio)
    const pixelHeight = Math.round(height * pixelRatio)
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight

    const scaleY = height / baseHeight * view.zoom
    const scaleX = scaleY * aspect
    const originX = width / 2 - view.x * scaleY
    const originY = height / 2 - view.y * scaleY
    const west = -originX / scaleX
    const east = (width - originX) / scaleX
    const south = (originY - height) / scaleY
    const north = originY / scaleY
    const clipWorld = east - west > 360
    const drawWest = clipWorld ? view.x / aspect - 180 : west
    const drawEast = clipWorld ? view.x / aspect + 180 : east
    const viewport = { west: drawWest, east: drawEast, south, north, scaleX, scaleY }
    const firstWrap = Math.floor((drawWest + 180) / 360)
    const lastWrap = Math.floor((drawEast + 180) / 360)
    const overview = scaleY < 7

    context.resetTransform()
    context.fillStyle = water
    context.fillRect(0, 0, pixelWidth, pixelHeight)
    if (clipWorld) {
      context.save()
      context.beginPath()
      context.rect((width - 360 * scaleX) * pixelRatio / 2, 0, 360 * scaleX * pixelRatio, pixelHeight)
      context.clip()
    }
    context.strokeStyle = outline
    context.lineJoin = 'round'
    const lineWidth = (overview ? 0.65 : 0.9) / (scaleY * Math.sqrt(aspect))

    for (let wrap = firstWrap; wrap <= lastWrap; wrap++) {
      const offsetX = originX + wrap * worldWidth * scaleY
      context.setTransform(scaleX * pixelRatio, 0, 0, scaleY * pixelRatio, offsetX * pixelRatio, originY * pixelRatio)
      context.lineWidth = lineWidth
      for (const category of marineLayers) {
        if (!enabled.has(category)) continue
        context.fillStyle = layerColors[category]
        drawLand(context, overlayPolygons[category], viewport, wrap, overview, category !== 'oceans')
      }
      for (const { area, color } of layers) {
        if (!marineLayers.includes(area.category)) continue
        context.fillStyle = color
        drawLand(context, area.polygons, viewport, wrap, overview, area.category !== 'oceans')
      }
      context.fillStyle = land
      drawLand(context, geography.polygons, viewport, wrap, overview, enabled.has('countries'))
      for (const category of ['regions', 'states', 'lakes']) {
        if (!enabled.has(category)) continue
        context.fillStyle = layerColors[category]
        drawLand(context, overlayPolygons[category], viewport, wrap, overview)
      }
      for (const { area, color } of layers) {
        if (marineLayers.includes(area.category)) continue
        context.fillStyle = color
        drawLand(context, area.polygons, viewport, wrap, overview)
      }

      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0)
      context.lineWidth = 1.5
      for (const { area, color } of layers) {
        if (Math.max(area.spanX * scaleX, area.spanY * scaleY) >= 11) continue
        const x = offsetX + area.longitude * scaleX
        const y = originY - area.latitude * scaleY
        if (x < -5 || x > width + 5 || y < -5 || y > height + 5) continue
        context.beginPath()
        context.arc(x, y, 4.5, 0, 2 * Math.PI)
        context.fillStyle = color
        context.fill()
        context.stroke()
      }
    }
    if (clipWorld) context.restore()

    zoomIn.disabled = view.zoom >= maxZoom
    zoomOut.disabled = view.zoom <= minZoom
    onFrame?.({ width, height, scaleX, scaleY, originX, originY, controlsBox })
    if (!hasDrawn) {
      hasDrawn = true
      report('ready')
    }
  }

  function update() {
    const verticalLimit = Math.max(0, 90 - baseHeight / view.zoom / 2)
    view.y = Math.max(-verticalLimit, Math.min(verticalLimit, view.y))
    view.x = wrapCoordinate(view.x, worldWidth)
    frame ??= requestAnimationFrame(draw)
  }

  function resize() {
    width = canvas.clientWidth
    height = canvas.clientHeight
    if (!width || !height) return
    updateResizeValue()
    if (onFrame) {
      const canvasRect = canvas.getBoundingClientRect()
      const controlsRect = controls.getBoundingClientRect()
      controlsBox = {
        x: controlsRect.x - canvasRect.x, y: controlsRect.y - canvasRect.y,
        width: controlsRect.width, height: controlsRect.height,
      }
    }
    const ratio = width / height
    const worldHeight = 1.025 * Math.max(180, worldWidth / ratio)
    if (exploring) {
      baseHeight = worldHeight
      minZoom = 1
      const zoom = compactMaps.matches ? Math.max(1, Math.min(2.15, baseHeight / 255)) : 1
      initial = { x: 0, y: 0, zoom }
    } else if (fullLongitude) {
      baseHeight = worldHeight
      minZoom = 1
      const center = comparison ? (target.spanX > 359 ? wrong : target) : null
      initial = { x: (center?.longitude ?? 0) * aspect, y: 0, zoom: 1 }
    } else {
      const minimum = target.category === 'lakes' ? 2 : 10
      baseHeight = Math.min(worldHeight, 2 * Math.max(minimum, target.extentY * 1.48, target.extentX * aspect / ratio * 1.48))
      minZoom = Math.min(1, Math.max(baseHeight * ratio / worldWidth, baseHeight / 180))
      initial = { x: target.longitude * aspect, y: -target.latitude, zoom: 1 }
    }
    if (comparison && !fullLongitude) {
      const fitHeight = Math.min(worldHeight, 1.16 * Math.max(comparison.height, comparison.width * aspect / ratio))
      minZoom = Math.min(minZoom, baseHeight / Math.min(worldHeight, fitHeight * 1.14))
      initial = {
        x: comparison.longitude * aspect, y: -comparison.latitude, zoom: Math.min(1, baseHeight / fitHeight),
      }
    }
    if (view.country !== viewKey) Object.assign(view, { ...initial, country: viewKey })
    view.zoom = Math.max(minZoom, view.zoom)
    update()
  }

  function zoomBy(factor, from, to = from) {
    const nextZoom = Math.max(minZoom, Math.min(maxZoom, view.zoom * factor))
    if (from) {
      const oldUnits = baseHeight / (height * view.zoom)
      const newUnits = baseHeight / (height * nextZoom)
      view.x += (from.x - width / 2) * oldUnits - (to.x - width / 2) * newUnits
      view.y += (from.y - height / 2) * oldUnits - (to.y - height / 2) * newUnits
    }
    view.zoom = nextZoom
    update()
  }

  function reset() {
    Object.assign(view, initial)
    update()
  }

  function hasPoint(feature, longitude, latitude, overview = false) {
    return feature.polygons.some(({ box: [west, south, east, north], path, overview: simplified }) =>
      longitude >= west && longitude <= east && latitude >= south && latitude <= north &&
      context.isPointInPath(overview ? simplified : path, longitude, -latitude, 'evenodd'))
  }

  function explorePlace(id, longitude, latitude) {
    return { id, longitude, latitude, ...(geography.unitsByCountry.has(id) ? { wholeCountry: true } : {}) }
  }

  function pick(point, pin, source = 'map') {
    const units = baseHeight / (height * view.zoom)
    const x = (point.x - width / 2) * units
    if (Math.abs(x) > worldWidth / 2) return
    const longitude = wrapCoordinate((view.x + x) / aspect, 360)
    const latitude = -view.y - (point.y - height / 2) * units
    if (Math.abs(latitude) > 90) return
    const overview = 1 / units < 7
    context.save()
    context.resetTransform()
    try {
      const hit = category => (byLayer[category] ?? []).find(([, feature]) => hasPoint(feature, longitude, latitude, overview))
      let place
      for (const category of landLayers) {
        if (!enabled.has(category)) continue
        place = hit(category)
        if (place) break
      }
      if (!place && !enabled.has('countries') && hit('countries')) return
      if (!place) {
        const candidates = landLayers.filter(category => enabled.has(category)).flatMap(category => byLayer[category] ?? [])
        const radii = source.startsWith('touch_') ? [4, 8, 12] : [2]
        for (const radius of radii) {
          const tolerance = radius * units
          context.lineWidth = 2 * tolerance
          place = candidates.find(([, feature]) => feature.polygons.some(({ box: [west, south, east, north], path, overview: simplified }) =>
            longitude >= west - tolerance && longitude <= east + tolerance &&
            latitude >= south - tolerance && latitude <= north + tolerance &&
            context.isPointInStroke(overview ? simplified : path, longitude, -latitude)))
          if (place) break
        }
      }
      place ??= (enabled.has('seas') && hit('seas')) || (enabled.has('oceans') && hit('oceans'))
      if (place) onPick(explorePlace(place[0], longitude, latitude), pin, source)
    } finally {
      context.restore()
    }
  }

  const pointers = new Map()
  const holdDelay = 450
  const pointFor = event => ({ x: event.offsetX, y: event.offsetY })
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)
  const touchClick = event => event.pointerType === 'touch' || event.sourceCapabilities?.firesTouchEvents
  let gestureStart
  let tapStart
  let moved = false
  let pinched = false
  let holdTimer
  let held = false
  let lastTouch = -Infinity
  let handledTouchEnd
  let wheelTimer
  let wheelEvents = 0
  function gesture() {
    const [first, second] = pointers.values()
    if (!second) return { center: first, distance: 0 }
    return {
      center: { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 },
      distance: Math.hypot(first.x - second.x, first.y - second.y),
    }
  }

  canvas.addEventListener('pointerdown', event => {
    if (event.button !== 0 || pointers.size >= 2) return
    const point = pointFor(event)
    const touch = event.pointerType === 'touch'
    if (touch) {
      lastTouch = performance.now()
      handledTouchEnd = undefined
    }
    if (!pointers.size) {
      gestureStart = performance.now()
      tapStart = point
      moved = false
      held = false
      report('gesture_started', { pointerType: event.pointerType })
      if (touch && onPick) {
        holdTimer = setTimeout(() => {
          if (!canvas.isConnected) return
          held = true
          pick(tapStart, false, 'touch_hold')
        }, holdDelay)
      }
    } else {
      clearTimeout(holdTimer)
      pinched = true
      moved = true
    }
    pointers.set(event.pointerId, point)
    canvas.setPointerCapture(event.pointerId)
    canvas.classList.add('is-panning')
  })
  canvas.addEventListener('pointermove', event => {
    if (!pointers.has(event.pointerId)) return
    const point = pointFor(event)
    if (onPick && !moved) {
      const touch = event.pointerType === 'touch'
      moved = distance(point, tapStart) > (touch ? 10 : 5)
      if (moved) clearTimeout(holdTimer)
      if (touch && !moved) return
    }
    const before = gesture()
    pointers.set(event.pointerId, point)
    const after = gesture()
    const factor = before.distance > 0 && after.distance > 0 ? after.distance / before.distance : 1
    zoomBy(factor, before.center, after.center)
  })
  if (onPick) {
    canvas.addEventListener('pointercancel', event => {
      clearTimeout(holdTimer)
      if (event.pointerType === 'touch' && pointers.has(event.pointerId)) {
        handledTouchEnd = { point: pointers.get(event.pointerId), time: performance.now() }
      }
    })
    canvas.addEventListener('pointerup', event => {
      if (!pointers.has(event.pointerId)) return
      clearTimeout(holdTimer)
      const touch = event.pointerType === 'touch'
      const point = pointFor(event)
      if (touch) {
        lastTouch = performance.now()
        handledTouchEnd = { point, time: lastTouch }
      }
      if (event.button !== 0 || held || moved || distance(point, tapStart) > (touch ? 10 : 5)) return
      if (!touch) pick(point, false)
      else if (performance.now() - gestureStart >= holdDelay) pick(tapStart, false, 'touch_hold')
      else pick(tapStart, true, 'touch_tap')
    })
    canvas.addEventListener('click', event => {
      if (!touchClick(event) || pointers.size) return
      const point = pointFor(event)
      const now = performance.now()
      if (handledTouchEnd && now - handledTouchEnd.time < 700 && distance(point, handledTouchEnd.point) <= 20) return
      lastTouch = now
      pick(point, true, 'touch_tap')
    })
    canvas.addEventListener('contextmenu', event => {
      event.preventDefault()
      if (performance.now() - lastTouch <= 750) return
      if (touchClick(event)) {
        if (!pointers.size) pick(pointFor(event), false, 'touch_hold')
      } else if (event.button === 2) pick(pointFor(event), true, 'right_click')
    })
  }
  canvas.addEventListener('lostpointercapture', event => {
    if (!pointers.has(event.pointerId)) return
    clearTimeout(holdTimer)
    pointers.delete(event.pointerId)
    if (!pointers.size) {
      canvas.classList.remove('is-panning')
      report('gesture_ended', { pinched, durationMs: Math.round(performance.now() - gestureStart) })
      pinched = false
    }
  })
  canvas.addEventListener('wheel', event => {
    event.preventDefault()
    const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? height : 1
    const factor = Math.exp(-event.deltaY * units * 0.002)
    zoomBy(factor, { x: event.offsetX, y: event.offsetY })
    if (!wheelEvents) report('wheel_started')
    wheelEvents++
    clearTimeout(wheelTimer)
    wheelTimer = setTimeout(() => {
      report('wheel_ended', { wheelEvents })
      wheelEvents = 0
    }, 180)
  }, { passive: false })

  controls.addEventListener('click', event => {
    const action = event.target.closest('[data-map-action]')?.dataset.mapAction
    if (action === 'in') zoomBy(1.4)
    else if (action === 'out') zoomBy(1 / 1.4)
    else if (action === 'reset') reset()
    else return
    report('control_used', { action })
  })

  canvas.addEventListener('keydown', event => {
    const step = 0.12 * baseHeight / view.zoom
    switch (event.key) {
      case 'ArrowLeft': view.x -= step; break
      case 'ArrowRight': view.x += step; break
      case 'ArrowUp': view.y -= step; break
      case 'ArrowDown': view.y += step; break
      case '+':
      case '=': zoomBy(1.4); break
      case '-': zoomBy(1 / 1.4); break
      case 'Home': reset(); break
      default: return
    }
    event.preventDefault()
    update()
    report('keyboard_used', { key: event.key })
  })

  const updateResizeValue = setupMapResize(
    container, canvas, container.querySelector('.map-resize'), exploring ? 'explore' : 'study',
    details => report('resized', details),
  )
  const observer = new ResizeObserver(() => {
    if (canvas.isConnected) resize()
    else observer.disconnect()
  })
  observer.observe(canvas)
  resize()

  if (exploring) {
    return {
      highlight(ids) {
        layers = ids.map(id => {
          const area = mapCountry(geography, { id })
          return { area, color: colorFor(area) }
        })
        update()
      },
      resolvePin(place) {
        const candidates = geography.unitsByCountry.get(place.id)
        if (!candidates || place.wholeCountry) return place
        context.save()
        context.resetTransform()
        try {
          for (const [id, unit] of candidates) {
            if (hasPoint(unit, place.longitude, place.latitude)) return { ...place, id }
          }
          return place
        } finally {
          context.restore()
        }
      },
      setLayers(selected) {
        enabled = new Set(selected)
        update()
      },
      center(place) {
        const area = mapCountry(geography, place)
        const [anchorLongitude, anchorLatitude] = geography.features.get(place.id).coordinates
        const longitude = place.longitude ?? anchorLongitude
        const latitude = place.latitude ?? anchorLatitude
        const visibleHeight = 3 * Math.max(1, area.extentY, area.extentX * aspect * height / width)
        Object.assign(view, { x: longitude * aspect, y: -latitude, zoom: Math.max(1, Math.min(maxZoom, baseHeight / visibleHeight)) })
        update()
        return explorePlace(place.id, longitude, latitude)
      },
    }
  }
}
