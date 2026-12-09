import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'

export type Theme = 'light' | 'dark'
/** The dark theme comes in two styles: charcoal gray (the default) and green. */
export type DarkStyle = 'gray' | 'green'

const STORAGE_KEY = 'sendoff-theme'
const DARK_STYLE_KEY = 'sendoff-dark-style'

function readStoredTheme(): Theme {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === 'dark' ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

function readStoredDarkStyle(): DarkStyle {
  try {
    return window.localStorage.getItem(DARK_STYLE_KEY) === 'green' ? 'green' : 'gray'
  } catch {
    return 'gray'
  }
}

interface ThemeContextValue {
  theme: Theme
  setTheme: (theme: Theme) => void
  darkStyle: DarkStyle
  setDarkStyle: (style: DarkStyle) => void
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'light',
  setTheme: () => {},
  darkStyle: 'gray',
  setDarkStyle: () => {},
})

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(readStoredTheme)
  const [darkStyle, setDarkStyleState] = useState<DarkStyle>(readStoredDarkStyle)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  useEffect(() => {
    document.documentElement.dataset.darkStyle = darkStyle
  }, [darkStyle])

  const setTheme = useCallback((next: Theme) => {
    setThemeState(next)
    try {
      window.localStorage.setItem(STORAGE_KEY, next)
    } catch {
      // Storage can be unavailable; the theme still applies for this session.
    }
  }, [])

  const setDarkStyle = useCallback((next: DarkStyle) => {
    setDarkStyleState(next)
    try {
      window.localStorage.setItem(DARK_STYLE_KEY, next)
    } catch {
      // Storage can be unavailable; the style still applies for this session.
    }
  }, [])

  const value = useMemo(() => ({ theme, setTheme, darkStyle, setDarkStyle }), [theme, setTheme, darkStyle, setDarkStyle])
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext)
}
