import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

export type InfoTooltipContent = {
  /** The question the widget answers. */
  answers: string
  /** The planning decision it supports. */
  decides: string
  /** Optional plain-words note on the equation behind the number (KPI tiles). */
  equation?: string
}

type InfoTooltipProps = InfoTooltipContent & {
  /** Accessible name of the ⓘ button, e.g. "What is this for? Access %". */
  buttonLabel: string
  answersLabel: string
  decidesLabel: string
  className?: string
}

const MAX_WIDTH = 280
const GAP = 6
const VIEWPORT_MARGIN = 8

// Only one tooltip is open at a time: opening one closes the previous one.
let closeOpenTooltip: (() => void) | null = null

/**
 * A small ⓘ button that explains what a widget is for — the question it
 * answers and the decision it helps make. Opens on hover, focus, click or
 * tap; closes with Escape, a click outside, or moving away (unless it was
 * opened by a click). The panel is fixed-positioned in a portal, kept inside
 * the viewport, so card overflow never clips it.
 */
export function InfoTooltip({ answers, decides, equation, buttonLabel, answersLabel, decidesLabel, className = '' }: InfoTooltipProps) {
  const tooltipId = useId()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  // Opened by click/tap (or keyboard): stays open until Escape / outside click / second click.
  const [pinned, setPinned] = useState(false)
  // Set while Escape hands focus back to the button, so that focus doesn't reopen it.
  const skipFocusOpen = useRef(false)

  const close = useCallback(() => {
    setOpen(false)
    setPinned(false)
  }, [])

  const show = useCallback(() => {
    if (closeOpenTooltip && closeOpenTooltip !== close) closeOpenTooltip()
    closeOpenTooltip = close
    setOpen(true)
  }, [close])

  useEffect(
    () => () => {
      if (closeOpenTooltip === close) closeOpenTooltip = null
    },
    [close],
  )

  // Escape and outside clicks while open.
  useEffect(() => {
    if (!open) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        close()
        skipFocusOpen.current = true
        buttonRef.current?.focus()
        skipFocusOpen.current = false
      }
    }
    function onPointerDown(event: Event) {
      const target = event.target as Node
      if (buttonRef.current?.contains(target) || panelRef.current?.contains(target)) return
      close()
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('touchstart', onPointerDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('touchstart', onPointerDown)
    }
  }, [open, close])

  // Below the button (above if there's no room), clamped to the viewport.
  // Written straight to the panel's style, before paint (useLayoutEffect).
  const place = useCallback(() => {
    const button = buttonRef.current
    const panel = panelRef.current
    if (!button || !panel) return
    const b = button.getBoundingClientRect()
    const width = panel.offsetWidth
    const height = panel.offsetHeight
    const left = Math.min(Math.max(VIEWPORT_MARGIN, b.left + b.width / 2 - width / 2), window.innerWidth - width - VIEWPORT_MARGIN)
    const below = b.bottom + GAP
    const top = below + height + VIEWPORT_MARGIN > window.innerHeight && b.top - GAP - height >= VIEWPORT_MARGIN ? b.top - GAP - height : below
    panel.style.top = `${top}px`
    panel.style.left = `${Math.max(VIEWPORT_MARGIN, left)}px`
  }, [])

  useLayoutEffect(() => {
    if (!open) return
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open, place])

  return (
    <span className={`inline-flex flex-none ${className}`} onMouseEnter={show} onMouseLeave={() => !pinned && close()}>
      <button
        ref={buttonRef}
        type="button"
        aria-label={buttonLabel}
        aria-describedby={tooltipId}
        aria-expanded={open}
        onClick={() => {
          if (pinned) {
            close()
          } else {
            show()
            setPinned(true)
          }
        }}
        onFocus={(event) => {
          // Keyboard focus shows it; a mouse click is handled by onClick.
          if (!skipFocusOpen.current && event.currentTarget.matches(':focus-visible')) show()
        }}
        onBlur={(event) => {
          // Focus moving elsewhere (Tab away) closes it, opened by hover or click.
          if (event.relatedTarget && !panelRef.current?.contains(event.relatedTarget as Node)) close()
        }}
        className="inline-flex h-[18px] w-[18px] items-center justify-center rounded-full text-slate transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-green-600"
      >
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <circle cx="8" cy="8" r="6.75" stroke="currentColor" strokeWidth="1.3" />
          <circle cx="8" cy="5" r="0.9" fill="currentColor" />
          <path d="M8 7.3v4.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      </button>
      {createPortal(
        <div
          ref={panelRef}
          id={tooltipId}
          role="tooltip"
          hidden={!open}
          style={{ maxWidth: MAX_WIDTH }}
          className="fixed z-[1300] w-max rounded-lg border border-line bg-white px-3 py-2.5 text-left text-[12px] font-normal leading-[1.45] text-ink shadow-card"
        >
          <p>
            <span className="font-semibold">{answersLabel}</span> {answers}
          </p>
          <p className="mt-1">
            <span className="font-semibold">{decidesLabel}</span> {decides}
          </p>
          {equation && (
            <p className="mt-1.5 border-t border-line pt-1.5 text-slate">{equation}</p>
          )}
        </div>,
        document.body,
      )}
    </span>
  )
}
