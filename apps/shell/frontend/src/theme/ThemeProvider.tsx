import { createContext, useContext, useEffect, useLayoutEffect, useState, type ReactNode } from 'react'

export type Theme = 'light' | 'dark'
/** What the user picked. 'system' follows the OS setting. */
export type ThemeChoice = Theme | 'system'
/**
 * Motion preference. 'system' follows the OS reduce setting; 'reduced' and
 * 'full' are manual overrides (the Settings Appearance section's switches).
 */
export type MotionChoice = 'system' | 'reduced' | 'full'
export type TintChoice = 'default' | 'sage' | 'warm' | 'slate'
export type ContrastChoice = 'normal' | 'high'
export type TransparencyChoice = 'normal' | 'reduced'

interface ThemeContextValue {
  theme: Theme
  choice: ThemeChoice
  setTheme: (choice: ThemeChoice) => void
  motion: MotionChoice
  setMotion: (choice: MotionChoice) => void
  tint: TintChoice
  setTint: (choice: TintChoice) => void
  contrast: ContrastChoice
  setContrast: (choice: ContrastChoice) => void
  transparency: TransparencyChoice
  setTransparency: (choice: TransparencyChoice) => void
  pageTints: Record<string, TintChoice>
  setPageTint: (pageId: string, next: TintChoice | null) => void
  effectiveTintForPage: (pageId: string | null) => TintChoice
  /** The effective reduce answer: the override, or the OS setting. */
  reduced: boolean
}

const STORAGE_KEY = 'nexus-theme'
const MOTION_KEY = 'nexus-motion'
const TINT_KEY = 'nexus-tint'
const CONTRAST_KEY = 'nexus-contrast'
const TRANSPARENCY_KEY = 'nexus-transparency'
const PAGE_TINTS_KEY = 'nexus-page-tints-v1'
const DARK_QUERY = '(prefers-color-scheme: dark)'
const REDUCE_QUERY = '(prefers-reduced-motion: reduce)'

const systemTheme = (): Theme => (window.matchMedia(DARK_QUERY).matches ? 'dark' : 'light')
const systemReduced = (): boolean => window.matchMedia(REDUCE_QUERY).matches

function savedChoice(): ThemeChoice {
  try {
    const v = localStorage.getItem(STORAGE_KEY)
    return v === 'light' || v === 'dark' ? v : 'system'
  } catch {
    return 'system'
  }
}

function savedMotion(): MotionChoice {
  try {
    const v = localStorage.getItem(MOTION_KEY)
    return v === 'reduced' || v === 'full' ? v : 'system'
  } catch {
    return 'system'
  }
}

function savedTint(): TintChoice {
  try {
    const v = localStorage.getItem(TINT_KEY)
    return v === 'sage' || v === 'warm' || v === 'slate' ? v : 'default'
  } catch {
    return 'default'
  }
}

function savedContrast(): ContrastChoice {
  try {
    return localStorage.getItem(CONTRAST_KEY) === 'high' ? 'high' : 'normal'
  } catch {
    return 'normal'
  }
}

function savedTransparency(): TransparencyChoice {
  try {
    return localStorage.getItem(TRANSPARENCY_KEY) === 'reduced' ? 'reduced' : 'normal'
  } catch {
    return 'normal'
  }
}

function savedPageTints(): Record<string, TintChoice> {
  try {
    const raw = localStorage.getItem(PAGE_TINTS_KEY)
    const parsed = raw ? (JSON.parse(raw) as Record<string, string>) : {}
    const out: Record<string, TintChoice> = {}
    for (const [k, v] of Object.entries(parsed)) {
      if (v === 'sage' || v === 'warm' || v === 'slate' || v === 'default') out[k] = v
    }
    return out
  } catch {
    return {}
  }
}

const ThemeContext = createContext<ThemeContextValue | null>(null)
/** Exported for `useReducedMotion`, which reads the override when a provider is present. */
export { ThemeContext }

/** Follows the system settings until the user picks, then remembers that choice. */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [choice, setChoice] = useState<ThemeChoice>(savedChoice)
  const [system, setSystem] = useState<Theme>(systemTheme)
  const [motion, setMotionState] = useState<MotionChoice>(savedMotion)
  const [tint, setTintState] = useState<TintChoice>(savedTint)
  const [contrast, setContrastState] = useState<ContrastChoice>(savedContrast)
  const [transparency, setTransparencyState] = useState<TransparencyChoice>(savedTransparency)
  const [pageTints, setPageTintsState] = useState<Record<string, TintChoice>>(savedPageTints)
  const [systemReducedNow, setSystemReducedNow] = useState(systemReduced)

  useEffect(() => {
    const dark = window.matchMedia(DARK_QUERY)
    const onDark = () => setSystem(dark.matches ? 'dark' : 'light')
    dark.addEventListener('change', onDark)
    const reduce = window.matchMedia(REDUCE_QUERY)
    const onReduce = () => setSystemReducedNow(reduce.matches)
    reduce.addEventListener('change', onReduce)
    return () => {
      dark.removeEventListener('change', onDark)
      reduce.removeEventListener('change', onReduce)
    }
  }, [])

  const theme = choice === 'system' ? system : choice
  const reduced = motion === 'reduced' ? true : motion === 'full' ? false : systemReducedNow

  // Before paint, so a dark-mode user never sees a light flash.
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
    if (tint === 'default') delete document.documentElement.dataset.tint
    else document.documentElement.dataset.tint = tint
    if (contrast === 'normal') delete document.documentElement.dataset.contrast
    else document.documentElement.dataset.contrast = contrast
    if (transparency === 'normal') delete document.documentElement.dataset.transparency
    else document.documentElement.dataset.transparency = transparency
  }, [theme, tint, contrast, transparency])

  const setTheme = (next: ThemeChoice) => {
    setChoice(next)
    try {
      if (next === 'system') localStorage.removeItem(STORAGE_KEY)
      else localStorage.setItem(STORAGE_KEY, next)
    } catch {
      /* storage unavailable; the choice lasts for this visit only */
    }
  }

  const setMotion = (next: MotionChoice) => {
    setMotionState(next)
    try {
      if (next === 'system') localStorage.removeItem(MOTION_KEY)
      else localStorage.setItem(MOTION_KEY, next)
    } catch {
      /* storage unavailable */
    }
  }

  const setTint = (next: TintChoice) => {
    setTintState(next)
    try {
      if (next === 'default') localStorage.removeItem(TINT_KEY)
      else localStorage.setItem(TINT_KEY, next)
    } catch {
      /* storage unavailable */
    }
  }

  const setContrast = (next: ContrastChoice) => {
    setContrastState(next)
    try {
      if (next === 'normal') localStorage.removeItem(CONTRAST_KEY)
      else localStorage.setItem(CONTRAST_KEY, next)
    } catch {
      /* storage unavailable */
    }
  }

  const setTransparency = (next: TransparencyChoice) => {
    setTransparencyState(next)
    try {
      if (next === 'normal') localStorage.removeItem(TRANSPARENCY_KEY)
      else localStorage.setItem(TRANSPARENCY_KEY, next)
    } catch {
      /* storage unavailable */
    }
  }

  const setPageTint = (pageId: string, next: TintChoice | null) => {
    setPageTintsState((prev) => {
      const updated = { ...prev }
      if (!next) delete updated[pageId]
      else updated[pageId] = next
      try {
        localStorage.setItem(PAGE_TINTS_KEY, JSON.stringify(updated))
      } catch {
        /* ignore */
      }
      return updated
    })
  }

  const effectiveTintForPage = (pageId: string | null): TintChoice => {
    if (pageId && pageTints[pageId]) return pageTints[pageId]
    return tint
  }

  return (
    <ThemeContext.Provider
      value={{
        theme,
        choice,
        setTheme,
        motion,
        setMotion,
        tint,
        setTint,
        contrast,
        setContrast,
        transparency,
        setTransparency,
        pageTints,
        setPageTint,
        effectiveTintForPage,
        reduced,
      }}
    >
      {children}
    </ThemeContext.Provider>
  )
}

export function useTheme() {
  const ctx = useContext(ThemeContext)
  if (!ctx) throw new Error('useTheme must be used inside <ThemeProvider>')
  return ctx
}
