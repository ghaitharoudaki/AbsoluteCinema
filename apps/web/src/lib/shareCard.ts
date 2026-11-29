// Shareable images (1080×1350, Instagram portrait) drawn on a canvas in the browser:
// a single rating, or a Top 5. Then the system share sheet, or a download where sharing files isn't supported.

const W = 1080
const H = 1350
const INK = '#EEF1F8'
const MUTED = '#94A0BC'
const BRAND = '#FF4D6A'
const BG = '#0E1424'
const SURFACE = '#161E33'

function loadPoster(path: string | null, size = 'w500'): Promise<HTMLImageElement | null> {
  if (!path) return Promise.resolve(null)
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous' // TMDB images allow it, so the canvas stays exportable
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = `https://image.tmdb.org/t/p/${size}${path}`
  })
}

async function fontsReady() {
  try {
    await document.fonts.load('900 80px "Big Shoulders Display"')
    await document.fonts.load('600 32px Figtree')
  } catch {
    // Fall back to system fonts.
  }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

/** The site's admission-ticket score badge, with notched sides. */
function ticket(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, size: number) {
  ctx.font = `800 ${size}px "Big Shoulders Display", Impact, sans-serif`
  const w = ctx.measureText(text).width + size * 0.9
  const h = size * 1.25
  ctx.fillStyle = BRAND
  roundRect(ctx, x, y, w, h, size * 0.12)
  ctx.fill()
  ctx.globalCompositeOperation = 'destination-out'
  ctx.beginPath()
  ctx.arc(x, y + h / 2, size * 0.22, 0, Math.PI * 2)
  ctx.arc(x + w, y + h / 2, size * 0.22, 0, Math.PI * 2)
  ctx.fill()
  ctx.globalCompositeOperation = 'source-over'
  ctx.fillStyle = BG
  ctx.textBaseline = 'middle'
  ctx.fillText(text, x + size * 0.45, y + h / 2 + size * 0.04)
  return w
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number) {
  const words = text.split(/\s+/)
  const lines: string[] = []
  let line = ''
  for (const word of words) {
    const test = line ? `${line} ${word}` : word
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line)
      line = word
      if (lines.length === maxLines) break
    } else line = test
  }
  if (lines.length < maxLines && line) lines.push(line)
  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length) lines[maxLines - 1] = lines[maxLines - 1].replace(/\s*\S*$/, '…')
  return lines
}

function frame(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = BG
  ctx.fillRect(0, 0, W, H)
  ctx.font = '900 44px "Big Shoulders Display", Impact, sans-serif'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = INK
  const a = 'ABSOLUTE'
  ctx.fillText(a, 72, H - 72)
  ctx.fillStyle = BRAND
  ctx.fillText('CINEMA', 72 + ctx.measureText(a).width, H - 72)
}

export interface RatingCardData {
  title: string
  year: string | number | null
  posterPath: string | null
  rating: number
  review?: string | null
  mediaType?: string
  username?: string
}

export async function drawRatingCard(data: RatingCardData): Promise<Blob> {
  await fontsReady()
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!
  frame(ctx)
  const poster = await loadPoster(data.posterPath)
  // Blurred poster glow behind everything
  if (poster) {
    ctx.save()
    ctx.filter = 'blur(60px) brightness(0.45)'
    ctx.drawImage(poster, -200, -200, W + 400, H * 0.8)
    ctx.restore()
    ctx.fillStyle = 'rgba(14,20,36,0.55)'
    ctx.fillRect(0, 0, W, H)
  }
  const pw = 520
  const ph = 780
  const px = (W - pw) / 2
  const py = 90
  ctx.save()
  roundRect(ctx, px, py, pw, ph, 28)
  ctx.clip()
  ctx.fillStyle = SURFACE
  ctx.fillRect(px, py, pw, ph)
  if (poster) ctx.drawImage(poster, px, py, pw, ph)
  ctx.restore()

  ctx.textAlign = 'center'
  ctx.fillStyle = INK
  ctx.font = '900 76px "Big Shoulders Display", Impact, sans-serif'
  ctx.textBaseline = 'alphabetic'
  const titleLines = wrap(ctx, data.title.toUpperCase(), W - 160, 2)
  titleLines.forEach((line, i) => ctx.fillText(line, W / 2, py + ph + 100 + i * 76))
  let y = py + ph + 100 + (titleLines.length - 1) * 76 + 50
  ctx.font = '500 30px Figtree, system-ui, sans-serif'
  ctx.fillStyle = MUTED
  ctx.fillText(`${data.year ?? ''}${data.mediaType === 'tv' ? ', series' : ''}`, W / 2, y)
  ctx.textAlign = 'left'
  ctx.font = '800 72px "Big Shoulders Display", Impact, sans-serif'
  const label = data.rating.toFixed(1)
  const tw = ctx.measureText(label).width + 72 * 0.9
  ticket(ctx, (W - tw) / 2, y + 26, label, 72)
  y += 150
  if (data.review) {
    ctx.textAlign = 'center'
    ctx.fillStyle = INK
    ctx.font = 'italic 400 30px Figtree, system-ui, sans-serif'
    wrap(ctx, `“${data.review}”`, W - 200, 2).forEach((line, i) => ctx.fillText(line, W / 2, y + 40 + i * 40))
  }
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not create the image'))), 'image/png'))
}

export interface Top5CardItem {
  title: string
  posterPath: string | null
}

export async function drawTop5Card(items: Top5CardItem[], name: string): Promise<Blob> {
  await fontsReady()
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!
  frame(ctx)
  ctx.fillStyle = INK
  ctx.textBaseline = 'alphabetic'
  ctx.font = '900 110px "Big Shoulders Display", Impact, sans-serif'
  ctx.fillText('MY TOP 5', 72, 170)
  ctx.font = '500 34px Figtree, system-ui, sans-serif'
  ctx.fillStyle = MUTED
  ctx.fillText(`All-time favourites of ${name}`, 72, 225)

  const posters = await Promise.all(items.slice(0, 5).map((it) => loadPoster(it.posterPath, 'w342')))
  // Two big on top, three below.
  const slots = [
    { x: 72, y: 280, w: 450, h: 560 },
    { x: 558, y: 280, w: 450, h: 560 },
    { x: 72, y: 870, w: 290, h: 300 },
    { x: 395, y: 870, w: 290, h: 300 },
    { x: 718, y: 870, w: 290, h: 300 },
  ]
  slots.forEach((slot, i) => {
    const item = items[i]
    ctx.save()
    roundRect(ctx, slot.x, slot.y, slot.w, slot.h, 22)
    ctx.clip()
    ctx.fillStyle = SURFACE
    ctx.fillRect(slot.x, slot.y, slot.w, slot.h)
    const img = posters[i]
    if (img) {
      // Cover-fit
      const scale = Math.max(slot.w / img.width, slot.h / img.height)
      const dw = img.width * scale
      const dh = img.height * scale
      ctx.drawImage(img, slot.x + (slot.w - dw) / 2, slot.y + (slot.h - dh) / 2, dw, dh)
    } else if (item) {
      ctx.fillStyle = MUTED
      ctx.font = '700 28px Figtree, system-ui, sans-serif'
      ctx.fillText(item.title.slice(0, 18), slot.x + 20, slot.y + slot.h / 2)
    }
    ctx.restore()
    ctx.fillStyle = BRAND
    ctx.font = `900 ${i < 2 ? 120 : 84}px "Big Shoulders Display", Impact, sans-serif`
    ctx.shadowColor = 'rgba(0,0,0,0.6)'
    ctx.shadowBlur = 16
    ctx.fillText(String(i + 1), slot.x + 18, slot.y + (i < 2 ? 110 : 80))
    ctx.shadowBlur = 0
  })
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not create the image'))), 'image/png'))
}

/** System share sheet with the image when supported (phones), otherwise a download. */
export async function shareOrDownload(blob: Blob, filename: string, text: string) {
  const file = new File([blob], filename, { type: 'image/png' })
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text })
      return 'shared'
    } catch (error) {
      if ((error as Error).name === 'AbortError') return 'cancelled'
    }
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
  return 'downloaded'
}
