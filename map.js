let mapPromise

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

export function getGeography() {
  mapPromise ??= fetch(new URL('./assets/geography.json', import.meta.url))
    .then(response => {
      if (!response.ok) throw new Error('Unable to load map data')
      return response.json()
    })
    .then(data => {
      const features = new Map(data.map(([id, coordinates, polygons]) => [
        id, {
          coordinates,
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
      return { features, polygons: [...features.values()].flatMap(feature => feature.polygons) }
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

function drawLand(context, polygons, viewport, wrap, overview) {
  const { west, east, south, north, scaleX, scaleY } = viewport
  const shift = wrap * 360
  for (const polygon of polygons) {
    const [left, bottom, right, top] = polygon.box
    if (right + shift < west || left + shift > east || top < south || bottom > north) continue
    if (Math.max((right - left) * scaleX, (top - bottom) * scaleY) < 0.6) continue
    const path = overview ? polygon.overview : polygon.path
    context.fill(path, 'evenodd')
    context.stroke(path)
  }
}

function mapCountry(geography, country) {
  const feature = geography.features.get(country.id)
  const [longitude, latitude] = focus[country.id] ?? feature.coordinates
  const nearby = feature.polygons.map(({ box: [west, south, east, north] }) => {
    const shift = 360 * Math.round((longitude - (west + east) / 2) / 360)
    return [west + shift, south, east + shift, north]
  }).filter(([west, south, east, north]) => (
    longitude >= west - 15 && longitude <= east + 15 &&
    latitude >= south - 13 && latitude <= north + 13
  ))
  const extentX = Math.max(0, ...nearby.map(([west, , east]) => Math.max(longitude - west, east - longitude)))
  const extentY = Math.max(0, ...nearby.map(([, south, , north]) => Math.max(latitude - south, north - latitude)))
  const spanX = Math.max(0, ...nearby.map(([west, , east]) => east - west))
  const spanY = Math.max(0, ...nearby.map(([, south, , north]) => north - south))
  return { longitude, latitude, extentX, extentY, spanX, spanY, polygons: feature.polygons }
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
  const comparison = wrong && comparisonFrame(target, wrong)
  const aspect = Math.max(0.42, Math.cos((comparison?.latitude ?? target.latitude) * Math.PI / 180))
  const worldWidth = 360 * aspect
  const viewKey = guess ? `${country.id}:${guess.id}` : country.id
  let description = 'Map with one country highlighted in dark green'
  if (guess) description = `Map showing ${country.name} in green and ${guess.name} in red`
  else if (showName) description = `Map highlighting ${country.name}`

  container.innerHTML = `
    <canvas class="map-canvas" role="img" aria-describedby="map-help" tabindex="0"></canvas>
    <span class="sr-only" id="map-help">Drag or use arrow keys to pan. Use plus and minus to zoom.</span>
    <div class="map-tools" role="group" aria-label="Map controls">
      ${zoomButton('in', 'Zoom in', 'plus')}
      ${zoomButton('out', 'Zoom out', 'minus')}
      ${zoomButton('reset', 'Reset map view', 'reset')}
    </div>`

  const canvas = container.querySelector('.map-canvas')
  canvas.setAttribute('aria-label', description)
  const context = canvas.getContext('2d', { alpha: false })
  if (!context) throw new Error('Map canvas unavailable')
  const style = getComputedStyle(canvas)
  const water = style.getPropertyValue('--map-water').trim()
  const land = style.getPropertyValue('--map-land').trim()
  const highlight = style.getPropertyValue('--map-highlight').trim()
  const outline = style.getPropertyValue('--map-outline').trim()
  const wrongColor = style.getPropertyValue('--map-wrong').trim()
  const layers = [{ area: target, color: highlight }]
  if (wrong) layers.unshift({ area: wrong, color: wrongColor })
  const controls = container.querySelector('.map-tools')
  const zoomIn = controls.querySelector('[data-map-action="in"]')
  const zoomOut = controls.querySelector('[data-map-action="out"]')
  const maxZoom = 8
  let width, height, baseHeight, minZoom, initial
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
    const viewport = { west, east, south, north, scaleX, scaleY }
    const firstWrap = Math.floor((west + 180) / 360)
    const lastWrap = Math.floor((east + 180) / 360)
    const overview = scaleY < 7

    context.resetTransform()
    context.fillStyle = water
    context.fillRect(0, 0, pixelWidth, pixelHeight)
    context.strokeStyle = outline
    context.lineJoin = 'round'
    const lineWidth = (overview ? 0.65 : 0.9) / (scaleY * Math.sqrt(aspect))

    for (let wrap = firstWrap; wrap <= lastWrap; wrap++) {
      const offsetX = originX + wrap * worldWidth * scaleY
      context.setTransform(scaleX * pixelRatio, 0, 0, scaleY * pixelRatio, offsetX * pixelRatio, originY * pixelRatio)
      context.lineWidth = lineWidth
      context.fillStyle = land
      drawLand(context, geography.polygons, viewport, wrap, overview)
      for (const { area, color } of layers) {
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

    zoomIn.disabled = view.zoom >= maxZoom
    zoomOut.disabled = view.zoom <= minZoom
    if (!hasDrawn) {
      hasDrawn = true
      report('ready')
    }
  }

  function update() {
    const verticalLimit = Math.max(0, 90 - baseHeight / view.zoom / 2)
    view.y = Math.max(-verticalLimit, Math.min(verticalLimit, view.y))
    view.x -= worldWidth * Math.floor((view.x + worldWidth / 2) / worldWidth)
    frame ??= requestAnimationFrame(draw)
  }

  function resize() {
    width = canvas.clientWidth
    height = canvas.clientHeight
    if (!width || !height) return
    const ratio = width / height
    baseHeight = 2 * Math.max(10, target.extentY * 1.48, target.extentX * aspect / ratio * 1.48)
    minZoom = Math.min(1, Math.max(baseHeight * ratio / worldWidth, baseHeight / 180))
    if (comparison) {
      const fitHeight = Math.min(180, 1.16 * Math.max(comparison.height, comparison.width * aspect / ratio))
      minZoom = Math.min(minZoom, baseHeight / Math.min(180, fitHeight * 1.14))
      initial = {
        x: comparison.longitude * aspect, y: -comparison.latitude, zoom: Math.min(1, baseHeight / fitHeight),
      }
    } else {
      initial = { x: target.longitude * aspect, y: -target.latitude, zoom: 1 }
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

  const pointers = new Map()
  let gestureStart
  let pinched = false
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
    if (!pointers.size) {
      gestureStart = performance.now()
      report('gesture_started', { pointerType: event.pointerType })
    } else pinched = true
    pointers.set(event.pointerId, { x: event.offsetX, y: event.offsetY })
    canvas.setPointerCapture(event.pointerId)
    canvas.classList.add('is-panning')
  })
  canvas.addEventListener('pointermove', event => {
    if (!pointers.has(event.pointerId)) return
    const before = gesture()
    pointers.set(event.pointerId, { x: event.offsetX, y: event.offsetY })
    const after = gesture()
    const factor = before.distance > 0 && after.distance > 0 ? after.distance / before.distance : 1
    zoomBy(factor, before.center, after.center)
  })
  canvas.addEventListener('lostpointercapture', event => {
    if (!pointers.has(event.pointerId)) return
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
      case '0': reset(); break
      default: return
    }
    event.preventDefault()
    update()
    report('keyboard_used', { key: event.key })
  })

  const observer = new ResizeObserver(() => {
    if (canvas.isConnected) resize()
    else observer.disconnect()
  })
  observer.observe(canvas)
  resize()
}
