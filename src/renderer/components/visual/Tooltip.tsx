import { cloneElement, ReactElement, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

const OPEN_DELAY_MS = 400
const CLOSE_DELAY_MS = 120
/** After one tooltip closes, the next opens at once for this long, so browsing a row of icons is quick. */
const BROWSING_MS = 500
const MARGIN = 8

let lastClosedAt = 0

interface Props {
  text: string
  children: ReactElement
}

/** Explains the one control inside it, on hover and on keyboard focus. */
export default function Tooltip({ text, children }: Props) {
  const [open, setOpen] = useState(false)
  const anchorRef = useRef<HTMLSpanElement>(null)
  const bubbleRef = useRef<HTMLDivElement>(null)
  const timer = useRef<number>()
  /** A click focuses its control, which would reopen the tooltip it just closed. */
  const clicked = useRef(false)
  /** A disabled control's tooltip says why, so clicking it must not hide that. */
  const disabled = Boolean(children.props['aria-disabled'])

  const schedule = (next: boolean) => {
    window.clearTimeout(timer.current)
    const browsing = Date.now() - lastClosedAt < BROWSING_MS
    timer.current = window.setTimeout(() => setOpen(next), next ? (browsing ? 0 : OPEN_DELAY_MS) : CLOSE_DELAY_MS)
    if (!next && open) lastClosedAt = Date.now()
  }
  const closeNow = () => {
    window.clearTimeout(timer.current)
    setOpen(false)
  }

  useEffect(() => () => window.clearTimeout(timer.current), [])

  useEffect(() => {
    if (!open) return
    // On window and capturing, so the key closes this tooltip and nothing behind it, such as Settings with unsaved edits.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      event.stopImmediatePropagation()
      event.preventDefault()
    }
    // Only a scroll that moves the control closes the tooltip, not a chat streaming elsewhere.
    const onScroll = (event: Event) => {
      const target = event.target
      if (target === document || (target instanceof Node && target.contains(anchorRef.current))) setOpen(false)
    }
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [open])

  useLayoutEffect(() => {
    const bubble = bubbleRef.current
    const anchor = anchorRef.current?.firstElementChild?.getBoundingClientRect()
    if (!open || !bubble || !anchor) return
    const { width, height } = bubble.getBoundingClientRect()
    const left = anchor.left + anchor.width / 2 - width / 2
    const below = anchor.bottom + MARGIN
    const fitsBelow = below + height <= window.innerHeight - MARGIN
    bubble.style.left = `${Math.max(MARGIN, Math.min(left, window.innerWidth - width - MARGIN))}px`
    bubble.style.top = `${fitsBelow ? below : Math.max(MARGIN, anchor.top - height - MARGIN)}px`
  }, [open, text])

  return (
    <span
      ref={anchorRef}
      className="contents"
      onPointerEnter={() => schedule(true)}
      onPointerLeave={() => {
        clicked.current = false
        schedule(false)
      }}
      onPointerDown={() => {
        if (disabled) return
        clicked.current = true
        closeNow()
      }}
      // A key used on the control, such as Enter to start arranging, hides the tooltip so it covers nothing and keeps no Escape.
      onKeyDownCapture={closeNow}
      onFocus={() => {
        if (!clicked.current) schedule(true)
      }}
      onBlur={() => {
        clicked.current = false
        schedule(false)
      }}
    >
      {/* Always present, because a screen reader reads the control before the tooltip opens. */}
      {cloneElement(children, { 'aria-description': children.props['aria-label'] === text ? undefined : text })}
      {open && createPortal(
        <div
          ref={bubbleRef}
          role="tooltip"
          className="titlebar-no-drag fixed left-0 top-0 z-[100] w-max max-w-64 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs leading-5 text-text shadow-xl"
        >
          {text}
        </div>,
        document.body
      )}
    </span>
  )
}
