import { useState } from 'react'
import { useToast } from '../lib/Toast'
import { drawRatingCard, drawTop5Card, shareOrDownload, type RatingCardData, type Top5CardItem } from '../lib/shareCard'

type Props =
  | { kind: 'rating'; data: RatingCardData; label?: string }
  | { kind: 'top5'; items: Top5CardItem[]; name: string; label?: string }

/** Makes a shareable image of a rating or a Top 5 and opens the share sheet (or downloads it). */
export default function ShareCardButton(props: Props) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)

  const make = async () => {
    setBusy(true)
    try {
      const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
      const result =
        props.kind === 'rating'
          ? await shareOrDownload(await drawRatingCard(props.data), `${slug(props.data.title)}-rating.png`, `${props.data.title}: ${props.data.rating.toFixed(1)}/10 on AbsoluteCinema`)
          : await shareOrDownload(await drawTop5Card(props.items, props.name), 'my-top-5.png', 'My all-time Top 5 on AbsoluteCinema')
      if (result === 'downloaded') toast('Image saved. Share it anywhere.')
    } catch {
      toast('The image couldn’t be made. Try again.', { tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <button
      type="button"
      onClick={() => void make()}
      disabled={busy}
      className="inline-flex min-h-11 items-center gap-2 rounded-full border border-line px-4 text-sm font-semibold text-ink transition-colors hover:border-ink-muted disabled:cursor-wait disabled:opacity-60"
    >
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v12m0-12l-4 4m4-4l4 4M5 13v6a2 2 0 002 2h10a2 2 0 002-2v-6" />
      </svg>
      {busy ? 'Making image…' : props.label ?? 'Share card'}
    </button>
  )
}
