import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'

interface StarRatingProps {
  value: number | null
  onChange: (value: number) => void
  label?: string
}

const STAR_PATH =
  'M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.5l-5.9 3.1 1.3-6.6L2.5 9.4l6.6-.8L12 2.5z'

const MIN = 0.5
const MAX = 10
const STEP = 0.5
const clamp = (n: number) => Math.min(MAX, Math.max(MIN, n))

/**
 * Ten stars in half steps. The whole row is one drag surface (pointer events,
 * so touch, pen and mouse behave the same): press, slide, release to set.
 * The value comes from the finger's position across the row, not from hitting
 * a 14px half-star. − / + step by half a star; arrow keys work too.
 */
export default function StarRating({ value, onChange, label = 'Rating' }: StarRatingProps) {
  const rowRef = useRef<HTMLDivElement>(null)
  const [hover, setHover] = useState<number | null>(null)
  const [dragging, setDragging] = useState(false)
  const display = hover ?? value ?? 0
  const shown = hover ?? value

  const valueAt = (clientX: number) => {
    const rect = rowRef.current!.getBoundingClientRect()
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
    return clamp(Math.ceil(ratio * 20) / 2)
  }

  const handleKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const current = value ?? 0
    const next =
      e.key === 'ArrowRight' || e.key === 'ArrowUp' ? clamp(current + STEP)
      : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? clamp(current - STEP)
      : e.key === 'PageUp' ? clamp(current + 1)
      : e.key === 'PageDown' ? clamp(current - 1)
      : e.key === 'Home' ? MIN
      : e.key === 'End' ? MAX
      : null
    if (next === null) return
    e.preventDefault()
    onChange(next)
  }

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    setDragging(true)
    setHover(valueAt(e.clientX))
  }
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    // Mouse gets a hover preview; touch and pen preview only while pressed.
    if (dragging || e.pointerType === 'mouse') setHover(valueAt(e.clientX))
  }
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging) return
    setDragging(false)
    onChange(valueAt(e.clientX))
    if (e.pointerType !== 'mouse') setHover(null)
  }
  const onPointerCancel = () => {
    setDragging(false)
    setHover(null)
  }

  const step = (delta: number) => onChange(clamp((value ?? 0) + delta))
  const stepButton =
    'flex size-11 shrink-0 items-center justify-center rounded-full border border-line-strong text-ink transition-colors hover:bg-raised disabled:cursor-not-allowed disabled:opacity-40'

  return (
    <div className="flex flex-col gap-3">
      <div
        ref={rowRef}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={MIN}
        aria-valuemax={MAX}
        aria-valuenow={value ?? undefined}
        aria-valuetext={value != null ? `${value.toFixed(1)} out of 10` : 'Not rated'}
        onKeyDown={handleKey}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onPointerLeave={() => {
          if (!dragging) setHover(null)
        }}
        className="flex h-11 w-full max-w-[400px] cursor-pointer touch-none select-none items-center gap-0.5 rounded-lg"
      >
        {Array.from({ length: 10 }, (_, i) => i + 1).map((i) => {
          const fill = Math.max(0, Math.min(1, display - (i - 1)))
          return (
            <span key={i} className="relative aspect-square max-w-10 flex-1">
              <svg viewBox="0 0 24 24" className="absolute inset-0 h-full w-full text-line-strong" fill="currentColor" aria-hidden="true">
                <path d={STAR_PATH} />
              </svg>
              <span className="absolute inset-y-0 left-0 overflow-hidden" style={{ width: `${fill * 100}%` }}>
                <svg viewBox="0 0 24 24" className="absolute inset-y-0 left-0 aspect-square h-full text-brand" fill="currentColor" aria-hidden="true">
                  <path d={STAR_PATH} />
                </svg>
              </span>
            </span>
          )
        })}
      </div>
      <div className="flex items-center gap-3">
        <button
          type="button"
          className={stepButton}
          aria-label="Half a star less"
          disabled={value == null || value <= MIN}
          onClick={() => step(-STEP)}
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2.2} aria-hidden="true">
            <path strokeLinecap="round" d="M6 12h12" />
          </svg>
        </button>
        <span className={`ticket min-w-[4.5rem] justify-center text-xl ${shown != null ? '' : 'ticket-soft'}`} aria-hidden="true">
          {shown != null ? shown.toFixed(1) : '–'}
        </span>
        <button
          type="button"
          className={stepButton}
          aria-label="Half a star more"
          disabled={value != null && value >= MAX}
          onClick={() => step(STEP)}
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2.2} aria-hidden="true">
            <path strokeLinecap="round" d="M6 12h12M12 6v12" />
          </svg>
        </button>
      </div>
    </div>
  )
}
