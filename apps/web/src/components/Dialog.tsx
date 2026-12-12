import { useEffect, useId, useRef, type ReactNode } from 'react'

interface DialogProps {
  onClose: () => void
  /** Accessible name; rendered visually only when `showTitle` is true. */
  title: string
  showTitle?: boolean
  children: ReactNode
  size?: 'md' | 'lg'
  /** Top-align for search dialogs so results have room to grow downward. */
  align?: 'center' | 'top'
  /** Render without the surface panel (children supply their own). */
  bare?: boolean
  /**
   * The content ends in a sticky footer that pads itself for the home indicator,
   * so the sheet must not add its own safe-area padding underneath it.
   */
  pinnedFooter?: boolean
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * Shared modal shell: backdrop click and Escape close it, focus moves in on
 * open, Tab stays inside it, focus returns to the trigger on close, and page
 * scroll is locked meanwhile.
 */
export default function Dialog({
  onClose,
  title,
  showTitle = false,
  children,
  size = 'md',
  align = 'center',
  bare = false,
  pinnedFooter = false,
}: DialogProps) {
  const panelRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  const titleId = useId()

  useEffect(() => {
    closeRef.current = onClose
  }, [onClose])

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null
    const panel = panelRef.current
    // On touch screens focusing a field pops the keyboard over the dialog, so focus the panel instead.
    // Fields that really want the keyboard (search) use their own autoFocus.
    const touch = window.matchMedia('(pointer: coarse)').matches
    const firstField = touch ? null : panel?.querySelector<HTMLElement>('input, textarea, select')
    ;(firstField ?? panel)?.focus({ preventScroll: true })

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        closeRef.current()
        return
      }
      // Keep Tab / Shift+Tab inside the dialog (aria-modal alone doesn't stop the browser).
      if (event.key === 'Tab' && panel) {
        const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
          (el) => el.offsetParent !== null || el === document.activeElement,
        )
        if (items.length === 0) {
          event.preventDefault()
          panel.focus()
          return
        }
        const first = items[0]
        const last = items[items.length - 1]
        const active = document.activeElement
        const outside = !panel.contains(active)
        if (event.shiftKey && (active === first || active === panel || outside)) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && (active === last || outside)) {
          event.preventDefault()
          first.focus()
        }
      }
    }
    document.addEventListener('keydown', onKey)
    const { overflow } = document.body.style
    document.body.style.overflow = 'hidden'

    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
      previouslyFocused?.focus?.()
    }
  }, [])

  return (
    <div
      className={`fixed inset-0 z-50 flex justify-center overflow-y-auto overscroll-contain bg-[rgb(var(--shadow)/0.6)] backdrop-blur-sm ${
        align === 'top'
          ? 'items-start p-3 pt-[calc(env(safe-area-inset-top)+0.75rem)] sm:p-4 sm:pt-[12vh]'
          : // Phones: a bottom sheet within thumb reach. Larger screens: a centred card.
            'items-end p-0 sm:items-center sm:p-4'
      }`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`w-full outline-none focus-visible:outline-none ${size === 'lg' ? 'max-w-2xl' : 'max-w-lg'} ${
          bare
            ? 'animate-dialog-in'
            : align === 'top'
              ? 'animate-dialog-in overflow-hidden rounded-2xl border border-line bg-surface shadow-dialog'
              : `dialog-sheet max-h-[92dvh] overflow-y-auto overscroll-contain rounded-t-2xl border border-line bg-surface shadow-dialog sm:max-h-[90vh] sm:rounded-2xl sm:pb-0 ${
                  pinnedFooter ? '' : 'pb-[env(safe-area-inset-bottom)]'
                }`
        }`}
      >
        <h2 id={titleId} className={showTitle ? 'px-6 pt-6 font-display text-2xl font-extrabold' : 'sr-only'}>
          {title}
        </h2>
        {children}
      </div>
    </div>
  )
}

export function CloseButton({ onClick, label = 'Close' }: { onClick: () => void; label?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="flex size-11 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-raised hover:text-ink"
    >
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
        <path strokeLinecap="round" d="M6 6l12 12M18 6L6 18" />
      </svg>
    </button>
  )
}
