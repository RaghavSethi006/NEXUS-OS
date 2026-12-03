// Shell runtime preferences: Do Not Disturb, master volume, and optional Lock Screen PIN.

const DND_KEY = 'nexus-dnd-v1'
const VOLUME_KEY = 'nexus-master-volume-v1'
const PIN_KEY = 'nexus-lock-pin-v1'

export interface ShellPreferences {
  dnd: boolean
  masterVolume: number
  lockPin: string
}

const listeners = new Set<() => void>()

function readPrefs(): ShellPreferences {
  let dnd = false
  let masterVolume = 0.35
  let lockPin = ''
  try {
    dnd = localStorage.getItem(DND_KEY) === '1'
    const v = Number(localStorage.getItem(VOLUME_KEY))
    if (!Number.isNaN(v) && localStorage.getItem(VOLUME_KEY) !== null) {
      masterVolume = Math.max(0, Math.min(1, v))
    }
    lockPin = localStorage.getItem(PIN_KEY) ?? ''
  } catch {
    /* ignore */
  }
  return { dnd, masterVolume, lockPin }
}

let snapshot = readPrefs()

function emit() {
  snapshot = readPrefs()
  listeners.forEach((l) => l())
}

export function getShellPreferences(): ShellPreferences {
  return snapshot
}

export function subscribeShellPreferences(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function setDndEnabled(next: boolean): void {
  try {
    if (next) localStorage.setItem(DND_KEY, '1')
    else localStorage.removeItem(DND_KEY)
  } catch {
    /* ignore */
  }
  emit()
}

export function setMasterVolume(next: number): void {
  const clamped = Math.max(0, Math.min(1, next))
  try {
    localStorage.setItem(VOLUME_KEY, String(clamped))
  } catch {
    /* ignore */
  }
  emit()
}

export function setLockPin(pin: string): void {
  const clean = pin.trim()
  try {
    if (clean) localStorage.setItem(PIN_KEY, clean)
    else localStorage.removeItem(PIN_KEY)
  } catch {
    /* ignore */
  }
  emit()
}
