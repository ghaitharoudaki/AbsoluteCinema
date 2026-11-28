// Anime helpers. TMDB has air dates but no filler data, so the filler guide comes from Jikan
// (https://jikan.moe, a free, key-less MyAnimeList API). It's called from the browser (CORS is open)
// and cached in localStorage for a week, to stay well inside Jikan's 60-requests-a-minute limit.

export interface SeasonCount {
  season_number: number
  episode_count: number
}

export interface FillerGuide {
  malId: number
  /** Absolute episode numbers (1 = first episode of season 1). */
  filler: number[]
  recap: number[]
}

/** Episode number counted across all regular seasons (specials excluded), as MyAnimeList numbers them. */
export function absoluteNumber(seasons: SeasonCount[], season: number, episode: number): number | null {
  if (season < 1) return null
  const before = seasons
    .filter((s) => s.season_number >= 1 && s.season_number < season)
    .reduce((sum, s) => sum + s.episode_count, 0)
  return before + episode
}

interface JikanResult {
  mal_id: number
  title: string
  type?: string | null
  episodes?: number | null
  year?: number | null
}

/** Best MyAnimeList entry for a TMDB series: a TV entry whose episode count and start year fit. */
export function pickAnimeMatch(results: JikanResult[], target: { firstSeasonEpisodes: number; totalEpisodes: number; year: number | null }) {
  const tv = results.filter((r) => (r.type ?? 'TV') === 'TV')
  if (tv.length === 0) return null
  const score = (r: JikanResult) => {
    const eps = r.episodes ?? 0
    const fit = Math.min(Math.abs(eps - target.firstSeasonEpisodes), Math.abs(eps - target.totalEpisodes))
    const yearOff = target.year && r.year ? Math.abs(r.year - target.year) : 3
    return fit + yearOff * 20
  }
  return [...tv].sort((a, b) => score(a) - score(b))[0]
}

/** Aired episodes before (season, episode) that aren't ticked yet, in order. Assumes earlier seasons have aired. */
export function earlierUnwatched(seasons: SeasonCount[], watched: Set<string>, season: number, episode: number) {
  const refs: { season: number; episode: number }[] = []
  for (const s of [...seasons].filter((x) => x.season_number >= 1 && x.season_number <= season).sort((a, b) => a.season_number - b.season_number)) {
    const last = s.season_number === season ? episode - 1 : s.episode_count
    for (let e = 1; e <= last; e++) if (!watched.has(`${s.season_number}:${e}`)) refs.push({ season: s.season_number, episode: e })
  }
  return refs
}

const CACHE_TTL = 7 * 24 * 3600 * 1000
const JIKAN = 'https://api.jikan.moe/v4'
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function jikan<T>(path: string): Promise<T> {
  const res = await fetch(`${JIKAN}${path}`)
  if (res.status === 429) {
    // Rate limited: wait a moment and try once more.
    await pause(1200)
    const retry = await fetch(`${JIKAN}${path}`)
    if (!retry.ok) throw new Error(`Jikan ${retry.status}`)
    return retry.json() as Promise<T>
  }
  if (!res.ok) throw new Error(`Jikan ${res.status}`)
  return res.json() as Promise<T>
}

/** Filler and recap episodes for an anime, or null if it isn't on MyAnimeList or Jikan is unavailable. */
export async function loadFillerGuide(tmdbId: number, title: string, seasons: SeasonCount[], year: number | null): Promise<FillerGuide | null> {
  const key = `ac.anime.${tmdbId}`
  try {
    const cached = JSON.parse(localStorage.getItem(key) || 'null') as { at: number; guide: FillerGuide | null } | null
    if (cached && Date.now() - cached.at < CACHE_TTL) return cached.guide
  } catch {
    // Unreadable cache: fetch again.
  }

  const regular = seasons.filter((s) => s.season_number >= 1)
  const target = {
    firstSeasonEpisodes: regular.find((s) => s.season_number === 1)?.episode_count ?? 0,
    totalEpisodes: regular.reduce((sum, s) => sum + s.episode_count, 0),
    year,
  }
  const search = await jikan<{ data: JikanResult[] }>(`/anime?q=${encodeURIComponent(title)}&type=tv&limit=10`)
  const match = pickAnimeMatch(search.data ?? [], target)
  let guide: FillerGuide | null = null
  if (match) {
    const filler: number[] = []
    const recap: number[] = []
    for (let page = 1; page <= 25; page++) {
      if (page > 1) await pause(400)
      const res = await jikan<{ data: { mal_id: number; filler: boolean; recap: boolean }[]; pagination?: { has_next_page?: boolean } }>(
        `/anime/${match.mal_id}/episodes?page=${page}`,
      )
      for (const ep of res.data ?? []) {
        if (ep.filler) filler.push(ep.mal_id)
        if (ep.recap) recap.push(ep.mal_id)
      }
      if (!res.pagination?.has_next_page) break
    }
    guide = { malId: match.mal_id, filler, recap }
  }
  try {
    localStorage.setItem(key, JSON.stringify({ at: Date.now(), guide }))
  } catch {
    // Storage full or blocked: the guide just won't be cached.
  }
  return guide
}
