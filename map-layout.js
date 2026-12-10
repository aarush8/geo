const desktopPointer = matchMedia('(pointer: fine)')
export const compactMaps = matchMedia('(any-pointer: coarse) and (max-width: 1100px)')

export function setupMapFocus(main, onChange) {
  const otherControls = document.querySelectorAll('.sidebar, .topbar, .skip-link')
  const viewport = window.visualViewport
  let usedFullscreen = false

  function active() {
    return main.classList.contains('map-focus')
  }

  function fitViewport() {
    const compact = main.classList.contains('mobile-map')
    if ((!active() && !compact) || !viewport) {
      main.style.removeProperty('--focus-viewport-height')
      main.style.removeProperty('--focus-viewport-top')
      document.body.style.removeProperty('--mobile-map-top')
      return
    }
    main.style.setProperty('--focus-viewport-height', `${viewport.height}px`)
    main.style.setProperty('--focus-viewport-top', `${viewport.offsetTop}px`)
    if (compact) document.body.style.setProperty('--mobile-map-top', `${viewport.offsetTop}px`)
  }

  function setActive(enabled) {
    if (enabled === active()) return
    main.classList.toggle('map-focus', enabled)
    document.body.classList.toggle('map-focus-open', enabled)
    for (const control of otherControls) control.inert = enabled
    fitViewport()
    const button = main.querySelector('[data-action="toggle-map-focus"]')
    if (button) {
      const label = enabled ? 'Exit focus mode' : 'Focus mode'
      button.setAttribute('aria-pressed', String(enabled))
      button.setAttribute('aria-label', label)
      button.title = label
      button.querySelector('use').setAttribute('href', enabled ? '#i-exit-fullscreen' : '#i-fullscreen')
    }
    onChange(enabled)
  }

  function exit() {
    setActive(false)
    if (document.fullscreenElement === main) document.exitFullscreen().catch(() => {})
  }

  function toggle() {
    if (main.classList.contains('mobile-map')) return
    if (active()) {
      exit()
      return
    }
    setActive(true)
    if (desktopPointer.matches && document.fullscreenEnabled && !document.fullscreenElement) {
      main.requestFullscreen().catch(() => {})
    }
  }

  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement === main) {
      usedFullscreen = true
      if (active()) fitViewport()
      else exit()
    } else if (usedFullscreen) {
      usedFullscreen = false
      setActive(false)
    }
  })
  document.addEventListener('keydown', event => {
    if (active() && event.key === 'Escape' && !event.defaultPrevented) {
      event.preventDefault()
      exit()
    }
  })
  viewport?.addEventListener('resize', fitViewport)
  viewport?.addEventListener('scroll', fitViewport)

  function layout() {
    const hasMap = Boolean(main.querySelector('.study-map'))
    const compact = hasMap && compactMaps.matches
    main.classList.toggle('mobile-map', compact)
    document.body.classList.toggle('mobile-map-open', compact)
    if (active() && (!hasMap || compact)) exit()
    fitViewport()
  }

  return { toggle, layout }
}

export function setupPopup(popup, trigger) {
  trigger.addEventListener('click', () => popup.showModal())
  popup.addEventListener('close', () => {
    if (trigger.isConnected && trigger.getClientRects().length) trigger.focus({ preventScroll: true })
  })
  popup.addEventListener('click', event => {
    if (event.target !== popup) return
    const { left, top, right, bottom } = popup.getBoundingClientRect()
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) popup.close()
  })
}

export function typeIntoMapInput(event, scope) {
  if (event.defaultPrevented || event.isComposing || event.metaKey ||
      ((event.altKey || event.ctrlKey) && !event.getModifierState('AltGraph')) ||
      [...event.key].length !== 1 || /\s/u.test(event.key)) return
  const target = event.target
  if (target instanceof Element && (target.isContentEditable || target.closest('select, textarea') ||
      (target instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit', 'reset', 'range'].includes(target.type)) ||
      (target.closest('.map-canvas') && ['+', '-', '='].includes(event.key)))) return
  const input = scope.querySelector('input[data-map-input]:enabled')
  if (!input || input.readOnly || input.closest('[hidden], [inert]')) return

  const popup = input.closest('dialog:not([open])')
  if (popup) popup.showModal()
  if (!input.getClientRects().length) return
  input.focus()
  if (document.activeElement !== input) return

  event.preventDefault()
  const start = input.selectionStart
  const end = input.selectionEnd
  if (input.maxLength >= 0 && input.value.length - (end - start) + event.key.length > input.maxLength) return
  input.setRangeText(event.key, start, end, 'end')
  input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: event.key }))
}

export function setupMapResize(container, canvas, handle, mode, onResize) {
  const device = matchMedia('(pointer: coarse)').matches ? 'touch' : 'desktop'
  const key = `meridian-map-height-v1-${mode}-${device}`
  const minimum = 140
  const maximum = () => Math.max(360, Math.round(window.innerHeight * 0.9))
  let drag
  let frame

  function setHeight(height) {
    const value = Math.round(Math.max(minimum, Math.min(maximum(), height)))
    container.style.setProperty('--map-height', `${value}px`)
    return value
  }

  function updateValue() {
    handle.setAttribute('aria-valuemin', minimum)
    handle.setAttribute('aria-valuemax', Math.max(canvas.clientHeight, maximum()))
    handle.setAttribute('aria-valuenow', canvas.clientHeight)
  }

  function commit(height, method) {
    try {
      if (height === null) localStorage.removeItem(key)
      else localStorage.setItem(key, String(height))
    } catch {
      // The map is still resizable when preferences cannot be saved.
    }
    updateValue()
    onResize({ height: canvas.clientHeight, method })
  }

  function reset() {
    container.style.removeProperty('--map-height')
    commit(null, 'reset')
  }

  try {
    const saved = Number(localStorage.getItem(key))
    if (saved > 0) setHeight(saved)
  } catch {
    // Use the default map size when stored preferences are unavailable.
  }

  handle.addEventListener('pointerdown', event => {
    if (event.button !== 0 || drag) return
    const height = canvas.clientHeight
    drag = {
      id: event.pointerId, y: event.clientY, height, pending: height,
      previousSize: container.style.getPropertyValue('--map-height'),
    }
    handle.setPointerCapture(event.pointerId)
    handle.classList.add('is-resizing')
  })
  handle.addEventListener('pointermove', event => {
    if (event.pointerId !== drag?.id) return
    drag.pending = drag.height + event.clientY - drag.y
    frame ??= requestAnimationFrame(() => {
      frame = undefined
      if (drag) setHeight(drag.pending)
    })
  })
  handle.addEventListener('pointerup', event => {
    if (event.pointerId === drag?.id) drag.pending = drag.height + event.clientY - drag.y
  })
  handle.addEventListener('lostpointercapture', event => {
    if (event.pointerId !== drag?.id) return
    cancelAnimationFrame(frame)
    frame = undefined
    if (drag.pending !== drag.height) commit(setHeight(drag.pending), 'drag')
    else if (drag.previousSize) container.style.setProperty('--map-height', drag.previousSize)
    else container.style.removeProperty('--map-height')
    drag = undefined
    handle.classList.remove('is-resizing')
  })
  handle.addEventListener('dblclick', reset)
  handle.addEventListener('keydown', event => {
    const step = event.shiftKey ? 64 : 24
    const height = canvas.clientHeight
    if (event.key === 'Home') reset()
    else if (event.key === 'ArrowUp') commit(setHeight(height - step), 'keyboard')
    else if (event.key === 'ArrowDown') commit(setHeight(height + step), 'keyboard')
    else if (event.key === 'End') commit(setHeight(maximum()), 'keyboard')
    else return
    event.preventDefault()
  })
  updateValue()
  return updateValue
}
