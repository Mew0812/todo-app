import { useLayoutEffect } from 'react'

// Capture the first tap, before tapping the heading can dismiss the keyboard.
// Only dimensions are read, never task text or account data.
function diagnostics() {
  let last = 0
  let taps = 0
  let snapshot = ''
  function capture(event: PointerEvent) {
    if (!(event.target instanceof Element) || !event.target.closest('.page-tabs [aria-current], .sheet > h2')) {
      taps = 0
      return
    }
    const now = performance.now()
    if (now - last > 700) taps = 0
    last = now
    if (++taps === 1) {
      const vv = window.visualViewport
      const nav = document.querySelector('.page-tabs')?.getBoundingClientRect()
      const panel = document.querySelector<HTMLElement>('.sheet')
      const bottom = panel?.getBoundingClientRect().bottom ?? nav?.bottom ?? 0
      const mode = matchMedia('(display-mode: standalone)').matches ? 'PWA' : 'Browser'
      snapshot = [
        'MyTodo ' + mode,
        'screen: ' + screen.width + ' × ' + screen.height,
        'screen − inner: ' + (screen.height - innerHeight),
        'innerHeight: ' + window.innerHeight,
        'visualViewport.height: ' + vv?.height,
        'offsetTop: ' + vv?.offsetTop + ' / scale: ' + vv?.scale,
        'scrollY: ' + window.scrollY + ' / body: ' + document.body.scrollTop,
        'list: ' + document.querySelector('.page-scroll')?.scrollTop,
        'app height: ' + document.querySelector('.app')?.clientHeight,
        'nav top: ' + (nav?.top ?? '-'),
        (panel ? 'sheet' : 'nav') + ' bottom: ' + bottom,
        'viewport gap: ' + ((vv ? vv.height + vv.offsetTop : innerHeight) - bottom),
        'safe top/bottom: ' + getComputedStyle(document.documentElement).getPropertyValue('--safe-top')
          + ' / ' + getComputedStyle(document.documentElement).getPropertyValue('--safe-bottom'),
        'keyboard: ' + (panel?.style.getPropertyValue('--keyboard') || '-'),
      ].join('\n')
    }
    if (taps === 5) {
      taps = 0
      window.alert(snapshot)
    }
  }
  document.addEventListener('pointerdown', capture, true)
  return () => document.removeEventListener('pointerdown', capture, true)
}

// The list scrolls independently. Only WebKit's focus pan can move the document.
export function useViewport(overlay: boolean) {
  useLayoutEffect(diagnostics, [])
  useLayoutEffect(() => {
    const viewport = window.visualViewport
    let frame = 0
    let settle = 0
    let pressing = false
    function measure() {
      if (document.hidden || (viewport && Math.abs(viewport.scale - 1) > 0.01)) return
      const focused = document.activeElement
      const field = focused instanceof HTMLElement && focused.matches('input, textarea, [contenteditable=true]')
        ? focused : null
      const sheet = field?.closest<HTMLElement>('.sheet')
      const fullHeight = !viewport || viewport.height >= document.documentElement.clientHeight - 1
      if ((!field || fullHeight) && !pressing && window.scrollY !== 0) {
        // The page itself has no scrollable content; leave .page-scroll untouched.
        window.scrollTo(window.scrollX, 0)
      }

      for (const panel of document.querySelectorAll<HTMLElement>('.sheet')) {
        // A blur can precede the tap's click. Don't move the button out from under the finger.
        if (!field && pressing) continue
        const bounds = panel.parentElement!.getBoundingClientRect()
        const active = sheet === panel && viewport
        const inset = active ? Math.max(0, bounds.bottom - viewport.offsetTop - viewport.height) : 0
        panel.style.setProperty('--keyboard', inset + 'px')
        panel.style.setProperty('--visible-height', (active ? viewport.height : bounds.height) + 'px')
        if (!field || sheet !== panel || !inset) continue
        const body = panel.querySelector<HTMLElement>('.sheet-body')!
        const rect = field.getBoundingClientRect()
        const area = body.getBoundingClientRect()
        const bottom = Math.min(area.bottom, bounds.bottom - inset)
        const top = Math.max(area.top, viewport?.offsetTop ?? 0)
        if (rect.bottom > bottom) body.scrollTop += rect.bottom - bottom
        else if (rect.top < top) body.scrollTop -= top - rect.top
      }
    }
    function schedule() {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(measure)
    }
    function settleAfterChange() {
      schedule()
      // Some iOS versions update geometry after the last viewport event.
      clearTimeout(settle)
      settle = window.setTimeout(schedule, 450)
    }
    function down() { pressing = true }
    function release() { pressing = false; settleAfterChange() }
    const events = ['resize', 'pageshow', 'focusin', 'focusout', 'orientationchange']
    for (const name of events) window.addEventListener(name, settleAfterChange)
    window.addEventListener('scroll', schedule)
    viewport?.addEventListener('resize', settleAfterChange)
    viewport?.addEventListener('scroll', settleAfterChange)
    document.addEventListener('visibilitychange', release)
    if (overlay) {
      document.addEventListener('pointerdown', down, true)
      document.addEventListener('pointerup', release, true)
      document.addEventListener('pointercancel', release, true)
    }
    settleAfterChange()
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(settle)
      for (const name of events) window.removeEventListener(name, settleAfterChange)
      window.removeEventListener('scroll', schedule)
      viewport?.removeEventListener('resize', settleAfterChange)
      viewport?.removeEventListener('scroll', settleAfterChange)
      document.removeEventListener('visibilitychange', release)
      document.removeEventListener('pointerdown', down, true)
      document.removeEventListener('pointerup', release, true)
      document.removeEventListener('pointercancel', release, true)
    }
  }, [overlay])
}
