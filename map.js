let mapPromise

function bounds(ring) {
  const x = ring.map(point => point[0])
  const y = ring.map(point => point[1])
  return [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)]
}

function polygonPath(rings) {
  return rings.map(ring => 'M' + ring.map(([lon, lat]) => `${lon},${-lat}`).join(' ') + 'Z').join('')
}

export function getGeography() {
  mapPromise ??= fetch(new URL('./assets/geography.json', import.meta.url))
    .then(response => {
      if (!response.ok) throw new Error('Unable to load map data')
      return response.json()
    })
    .then(data => {
      const features = new Map(data.map(([id, coordinates, polygons]) => [
        id, { coordinates, boxes: polygons.map(rings => bounds(rings[0])), path: polygons.map(polygonPath).join('') },
      ]))
      const path = [...features.values()].map(feature => feature.path).join('')
      return { features, path }
    })
    .catch(error => {
      mapPromise = undefined
      throw error
    })
  return mapPromise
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

export function paintMap(container, geography, country, showName, view) {
  const target = geography.features.get(country.id)
  const [longitude, latitude] = focus[country.id] ?? target.coordinates
  const aspect = Math.max(0.42, Math.cos(latitude * Math.PI / 180))
  const worldWidth = 360 * aspect
  const nearby = target.boxes.map(([west, south, east, north]) => {
    const shift = 360 * Math.round((longitude - (west + east) / 2) / 360)
    return [west + shift, south, east + shift, north]
  }).filter(([west, south, east, north]) => (
    longitude >= west - 15 && longitude <= east + 15 &&
    latitude >= south - 13 && latitude <= north + 13
  ))
  const extentX = Math.max(0, ...nearby.map(([west, , east]) => Math.max(longitude - west, east - longitude)))
  const extentY = Math.max(0, ...nearby.map(([, south, , north]) => Math.max(latitude - south, north - latitude)))
  const initial = { x: longitude * aspect, y: -latitude, zoom: 1 }
  const description = showName ? `Map highlighting ${country.name}` : 'Map with one country highlighted in dark green'

  container.innerHTML = `
    <svg class="map-canvas" role="img" aria-label="${description}" aria-describedby="map-help" tabindex="0">
      <defs><g id="practice-map-layer">
        <g transform="scale(${aspect},1)">
          <path class="map-neighbors" fill-rule="evenodd" d="${geography.path}"/>
          <path class="map-highlight" fill-rule="evenodd" d="${target.path}"/>
        </g>
        <circle class="map-point" cx="${initial.x}" cy="${initial.y}"/>
      </g></defs>
      <use href="#practice-map-layer" x="${-worldWidth}"/>
      <use href="#practice-map-layer"/>
      <use href="#practice-map-layer" x="${worldWidth}"/>
    </svg>
    <span class="sr-only" id="map-help">Drag or use arrow keys to pan. Use plus and minus to zoom.</span>
    <div class="map-tools" role="group" aria-label="Map controls">
      ${zoomButton('in', 'Zoom in', 'plus')}
      ${zoomButton('out', 'Zoom out', 'minus')}
      ${zoomButton('reset', 'Reset map view', 'reset')}
    </div>`

  const canvas = container.querySelector('.map-canvas')
  const marker = container.querySelector('.map-point')
  const ratio = canvas.clientWidth / canvas.clientHeight || 1.9
  const baseHeight = 2 * Math.max(7, extentY * 1.14, extentX * aspect / ratio * 1.13)
  const baseWidth = baseHeight * ratio
  const minZoom = Math.min(1, Math.max(baseWidth / worldWidth, baseHeight / 180))
  const maxZoom = 8
  const largest = Math.max(0, ...nearby.map(([west, south, east, north]) => (
    Math.max((east - west) * aspect, north - south)
  )))
  if (view.country !== country.id) Object.assign(view, { ...initial, country: country.id })

  const controls = container.querySelector('.map-tools')
  const zoomIn = controls.querySelector('[data-map-action="in"]')
  const zoomOut = controls.querySelector('[data-map-action="out"]')

  function update() {
    const width = baseWidth / view.zoom
    const height = baseHeight / view.zoom
    const verticalLimit = Math.max(0, 90 - height / 2)
    view.y = Math.max(-verticalLimit, Math.min(verticalLimit, view.y))
    view.x -= worldWidth * Math.floor((view.x + worldWidth / 2) / worldWidth)
    canvas.setAttribute('viewBox', `${view.x - width / 2} ${view.y - height / 2} ${width} ${height}`)
    marker.setAttribute('r', largest / height * canvas.clientHeight < 11 ? height * 0.013 : 0)
    zoomIn.disabled = view.zoom >= maxZoom
    zoomOut.disabled = view.zoom <= minZoom
  }

  function zoomBy(factor, from, to = from) {
    const nextZoom = Math.max(minZoom, Math.min(maxZoom, view.zoom * factor))
    if (from) {
      const matrix = canvas.getScreenCTM().inverse()
      const anchor = new DOMPoint(from.x, from.y).matrixTransform(matrix)
      const destination = new DOMPoint(to.x, to.y).matrixTransform(matrix)
      const scale = view.zoom / nextZoom
      view.x = anchor.x + (view.x - destination.x) * scale
      view.y = anchor.y + (view.y - destination.y) * scale
    }
    view.zoom = nextZoom
    update()
  }

  function reset() {
    Object.assign(view, initial)
    update()
  }

  const pointers = new Map()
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
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    canvas.setPointerCapture(event.pointerId)
    canvas.classList.add('is-panning')
  })
  canvas.addEventListener('pointermove', event => {
    if (!pointers.has(event.pointerId)) return
    const before = gesture()
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    const after = gesture()
    const factor = before.distance > 0 && after.distance > 0 ? after.distance / before.distance : 1
    zoomBy(factor, before.center, after.center)
  })
  canvas.addEventListener('lostpointercapture', event => {
    pointers.delete(event.pointerId)
    if (!pointers.size) canvas.classList.remove('is-panning')
  })
  canvas.addEventListener('wheel', event => {
    event.preventDefault()
    const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1
    const factor = Math.exp(-event.deltaY * units * 0.002)
    zoomBy(factor, { x: event.clientX, y: event.clientY })
  }, { passive: false })

  controls.addEventListener('click', event => {
    const action = event.target.closest('[data-map-action]')?.dataset.mapAction
    if (action === 'in') zoomBy(1.4)
    else if (action === 'out') zoomBy(1 / 1.4)
    else if (action === 'reset') reset()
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
      case '0': reset(); break
      default: return
    }
    event.preventDefault()
    update()
  })

  update()
}
