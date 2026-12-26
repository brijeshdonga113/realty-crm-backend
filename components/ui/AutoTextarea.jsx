'use client'
import { useRef, useEffect, forwardRef, useCallback } from 'react'

// For browsers without field-sizing, measure a hidden copy. Collapsing the
// focused textarea to measure it can scroll the main page or a nested table
// before the caret moves to the new line.
function resizeToContent(el) {
  if (!el?.isConnected || !el.offsetWidth) return
  const mirror = el.cloneNode(false)
  mirror.removeAttribute('id')
  mirror.removeAttribute('name')
  mirror.removeAttribute('autofocus')
  mirror.setAttribute('aria-hidden', 'true')
  mirror.tabIndex = -1
  Object.assign(mirror.style, {
    position: 'fixed', visibility: 'hidden', pointerEvents: 'none', top: '0', left: '0',
    width: window.getComputedStyle(el).width, height: 'auto', minHeight: '0', transition: 'none',
  })
  mirror.value = el.value
  el.after(mirror)
  const height = mirror.scrollHeight + mirror.offsetHeight - mirror.clientHeight
  mirror.remove()
  el.style.height = `${height}px`
}

const AutoTextarea = forwardRef(function AutoTextarea({ value, onChange, style, ...rest }, externalRef) {
  const internalRef = useRef(null)

  const setRef = useCallback((node) => {
    internalRef.current = node
    if (typeof externalRef === 'function') externalRef(node)
    else if (externalRef) externalRef.current = node
  }, [externalRef])

  useEffect(() => {
    if (window.CSS?.supports('field-sizing', 'content')) return
    const el = internalRef.current
    if (!el) return
    resizeToContent(el)
    if (typeof ResizeObserver === 'undefined') return
    let width = el.offsetWidth
    const observer = new ResizeObserver(() => {
      if (el.offsetWidth === width) return
      width = el.offsetWidth
      resizeToContent(el)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [value])

  return (
    <textarea
      ref={setRef}
      value={value}
      onChange={onChange}
      rows={1}
      enterKeyHint="enter"
      style={{
        fieldSizing: 'content', transitionProperty: 'border-color, box-shadow',
        overflow: 'hidden', overflowAnchor: 'none', minHeight: '2.25rem', ...style,
      }}
      {...rest}
    />
  )
})

export default AutoTextarea
