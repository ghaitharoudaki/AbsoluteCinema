import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'

type Theme = 'light' | 'dark'

const ThemeContext = createContext<{ theme: Theme; toggle: () => void }>({
  theme: 'dark',
  toggle: () => {},
})

// Matches --canvas in index.css, so the phone's browser bar blends into the page.
const THEME_COLOR: Record<Theme, string> = { light: '#F4F6FA', dark: '#0E1424' }

const lightQuery = () => window.matchMedia('(prefers-color-scheme: light)')

function savedTheme(): Theme | null {
  try {
    const saved = localStorage.getItem('theme')
    return saved === 'light' || saved === 'dark' ? saved : null
  } catch {
    return null
  }
}

/**
 * Follows the device's light/dark setting until you pick one from the account menu;
 * after that your choice sticks.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(() => savedTheme() ?? (lightQuery().matches ? 'light' : 'dark'))

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[theme])
  }, [theme])

  // No saved choice yet: keep following the system when it switches (e.g. at sunset).
  useEffect(() => {
    const query = lightQuery()
    const onChange = (event: MediaQueryListEvent) => {
      if (!savedTheme()) setTheme(event.matches ? 'light' : 'dark')
    }
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])

  const toggle = () =>
    setTheme((current) => {
      const next = current === 'dark' ? 'light' : 'dark'
      try {
        localStorage.setItem('theme', next)
      } catch {
        /* private mode: the choice lasts for this visit */
      }
      return next
    })

  return <ThemeContext.Provider value={{ theme, toggle }}>{children}</ThemeContext.Provider>
}

export const useTheme = () => useContext(ThemeContext)
