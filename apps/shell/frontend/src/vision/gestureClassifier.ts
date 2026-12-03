export interface Landmark {
  x: number
  y: number
  z?: number
}

export type GestureName =
  | 'open_palm'
  | 'closed_fist'
  | 'pinch'
  | 'point'
  | 'swipe_left'
  | 'swipe_right'

export interface GestureClassification {
  gesture: GestureName | null
  confidence: number
}

export interface WristSample {
  x: number
  ts: number
}

function dist(a: Landmark, b: Landmark): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

/**
 * Classify 21 MediaPipe hand landmarks into discrete desktop control gestures.
 * Pure function so it runs deterministically in both browser frames and unit tests.
 */
export function classifyHandLandmarks(
  landmarks: readonly Landmark[],
  wristHistory: readonly WristSample[] = [],
): GestureClassification {
  if (landmarks.length < 21) return { gesture: null, confidence: 0 }

  const wrist = landmarks[0]
  const middleMcp = landmarks[9]
  const palm = Math.max(0.04, dist(wrist, middleMcp))

  // Swipe velocity across recent wrist X samples (over ~180–550 ms window).
  if (wristHistory.length >= 2) {
    const oldest = wristHistory[0]
    const newest = wristHistory[wristHistory.length - 1]
    const dt = newest.ts - oldest.ts
    const dx = newest.x - oldest.x
    if (dt >= 120 && dt <= 700 && Math.abs(dx) >= 0.22) {
      return {
        gesture: dx < 0 ? 'swipe_left' : 'swipe_right',
        confidence: Math.min(0.98, 0.72 + Math.abs(dx)),
      }
    }
  }

  // Thumb + index pinch distance normalized by palm span.
  const pinchRatio = dist(landmarks[4], landmarks[8]) / palm
  if (pinchRatio < 0.36) {
    return { gesture: 'pinch', confidence: Math.max(0.7, 1 - pinchRatio) }
  }

  // Finger extension check comparing tip-wrist vs PIP-wrist distance.
  const extended = (tipIdx: number, pipIdx: number) =>
    dist(landmarks[tipIdx], wrist) > dist(landmarks[pipIdx], wrist) * 1.12

  const indexOpen = extended(8, 6)
  const middleOpen = extended(12, 10)
  const ringOpen = extended(16, 14)
  const pinkyOpen = extended(20, 18)
  const openCount = [indexOpen, middleOpen, ringOpen, pinkyOpen].filter(Boolean).length

  if (openCount === 4) {
    return { gesture: 'open_palm', confidence: 0.92 }
  }
  if (openCount === 0) {
    return { gesture: 'closed_fist', confidence: 0.9 }
  }
  if (indexOpen && !middleOpen && !ringOpen && !pinkyOpen) {
    return { gesture: 'point', confidence: 0.86 }
  }

  return { gesture: null, confidence: 0 }
}

/** Prevents rapid re-firing of discrete gestures during continuous webcam tracking. */
export class GestureDebouncer {
  private lastFired = new Map<GestureName, number>()
  private readonly cooldownMs: number

  constructor(cooldownMs = 1100) {
    this.cooldownMs = cooldownMs
  }

  shouldFire(gesture: GestureName | null, now = Date.now()): gesture is GestureName {
    if (!gesture) return false
    const prev = this.lastFired.get(gesture)
    if (prev !== undefined && now - prev < this.cooldownMs) return false
    this.lastFired.set(gesture, now)
    return true
  }

  reset() {
    this.lastFired.clear()
  }
}
