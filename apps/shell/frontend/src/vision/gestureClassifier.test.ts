import { describe, expect, it } from 'vitest'
import { classifyHandLandmarks, GestureDebouncer, type Landmark } from './gestureClassifier'

function makeHand(overrides: Record<number, Landmark> = {}): Landmark[] {
  const wrist: Landmark = { x: 0.5, y: 0.85 }
  const pts: Landmark[] = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.6 }))
  pts[0] = wrist
  pts[9] = { x: 0.5, y: 0.55 } // palm = 0.30
  // Thumb & index separated by default
  pts[4] = { x: 0.32, y: 0.55 }
  pts[6] = { x: 0.45, y: 0.52 }
  pts[8] = { x: 0.45, y: 0.30 }
  pts[10] = { x: 0.5, y: 0.50 }
  pts[12] = { x: 0.5, y: 0.28 }
  pts[14] = { x: 0.55, y: 0.52 }
  pts[16] = { x: 0.55, y: 0.30 }
  pts[18] = { x: 0.60, y: 0.56 }
  pts[20] = { x: 0.60, y: 0.36 }
  for (const [idx, lm] of Object.entries(overrides)) {
    pts[Number(idx)] = lm
  }
  return pts
}

describe('classifyHandLandmarks', () => {
  it('classifies open palm when all fingers are extended', () => {
    const res = classifyHandLandmarks(makeHand())
    expect(res.gesture).toBe('open_palm')
    expect(res.confidence).toBeGreaterThan(0.8)
  })

  it('classifies closed fist when all fingers are curled near wrist', () => {
    const fist = makeHand({
      8: { x: 0.45, y: 0.72 },
      12: { x: 0.5, y: 0.72 },
      16: { x: 0.55, y: 0.72 },
      20: { x: 0.6, y: 0.72 },
    })
    expect(classifyHandLandmarks(fist).gesture).toBe('closed_fist')
  })

  it('classifies pinch when thumb tip meets index tip', () => {
    const pinch = makeHand({
      4: { x: 0.45, y: 0.42 },
      8: { x: 0.46, y: 0.43 },
    })
    expect(classifyHandLandmarks(pinch).gesture).toBe('pinch')
  })

  it('classifies point when only index is extended', () => {
    const point = makeHand({
      12: { x: 0.5, y: 0.72 },
      16: { x: 0.55, y: 0.72 },
      20: { x: 0.6, y: 0.72 },
    })
    expect(classifyHandLandmarks(point).gesture).toBe('point')
  })

  it('detects horizontal swipes from wrist velocity', () => {
    const hand = makeHand()
    expect(
      classifyHandLandmarks(hand, [
        { x: 0.75, ts: 100 },
        { x: 0.4, ts: 350 },
      ]).gesture,
    ).toBe('swipe_left')
    expect(
      classifyHandLandmarks(hand, [
        { x: 0.3, ts: 100 },
        { x: 0.65, ts: 350 },
      ]).gesture,
    ).toBe('swipe_right')
  })

  it('debounces rapid duplicate gestures within cooldown', () => {
    const d = new GestureDebouncer(1000)
    expect(d.shouldFire('open_palm', 100)).toBe(true)
    expect(d.shouldFire('open_palm', 500)).toBe(false)
    expect(d.shouldFire('open_palm', 1200)).toBe(true)
  })
})
