import {
  classifyHandLandmarks,
  GestureDebouncer,
  type GestureName,
  type Landmark,
  type WristSample,
} from './gestureClassifier'

export type GestureDesktopAction =
  | 'none'
  | 'next_desktop'
  | 'prev_desktop'
  | 'open_spotlight'
  | 'tidy_desk'
  | 'show_overview'

export type GestureBindingsMap = Record<GestureName, GestureDesktopAction>

export interface VisionState {
  active: boolean
  loading: boolean
  gesture: GestureName | null
  confidence: number
  lastAction: string | null
  error: string | null
  landmarks: Landmark[]
}

const BINDINGS_KEY = 'nexus-gesture-bindings-v1'

export const DEFAULT_GESTURE_BINDINGS: GestureBindingsMap = {
  swipe_left: 'next_desktop',
  swipe_right: 'prev_desktop',
  open_palm: 'open_spotlight',
  closed_fist: 'tidy_desk',
  pinch: 'show_overview',
  point: 'none',
}

function loadBindings(): GestureBindingsMap {
  try {
    const raw = localStorage.getItem(BINDINGS_KEY)
    if (!raw) return { ...DEFAULT_GESTURE_BINDINGS }
    return { ...DEFAULT_GESTURE_BINDINGS, ...(JSON.parse(raw) as Partial<GestureBindingsMap>) }
  } catch {
    return { ...DEFAULT_GESTURE_BINDINGS }
  }
}

let bindings: GestureBindingsMap = loadBindings()

let state: VisionState = {
  active: false,
  loading: false,
  gesture: null,
  confidence: 0,
  lastAction: null,
  error: null,
  landmarks: [],
}

const stateListeners = new Set<() => void>()
const actionListeners = new Set<(gesture: GestureName, action: GestureDesktopAction) => void>()

function emitState(patch: Partial<VisionState>) {
  state = { ...state, ...patch }
  stateListeners.forEach((l) => l())
}

export function getVisionState(): VisionState {
  return state
}

export function subscribeVision(listener: () => void): () => void {
  stateListeners.add(listener)
  return () => stateListeners.delete(listener)
}

export function subscribeGestureAction(
  listener: (gesture: GestureName, action: GestureDesktopAction) => void,
): () => void {
  actionListeners.add(listener)
  return () => actionListeners.delete(listener)
}

export function getGestureBindings(): GestureBindingsMap {
  return { ...bindings }
}

export function setGestureBinding(gesture: GestureName, action: GestureDesktopAction): void {
  bindings = { ...bindings, [gesture]: action }
  try {
    localStorage.setItem(BINDINGS_KEY, JSON.stringify(bindings))
  } catch {
    /* ignore */
  }
  stateListeners.forEach((l) => l())
}

export function triggerGesture(gesture: GestureName, confidence = 0.99): void {
  const action = bindings[gesture] ?? 'none'
  emitState({ gesture, confidence, lastAction: `${gesture} → ${action}` })
  if (action !== 'none') {
    actionListeners.forEach((l) => l(gesture, action))
  }
}

let activeStream: MediaStream | null = null
let rafId = 0
let landmarkerRef: { detectForVideo: (v: HTMLVideoElement, ts: number) => { landmarks?: Landmark[][] }; close?: () => void } | null =
  null
const debouncer = new GestureDebouncer(1200)
const wristHistory: WristSample[] = []

export function stopVisionCamera(): void {
  if (rafId) cancelAnimationFrame(rafId)
  rafId = 0
  if (activeStream) {
    for (const track of activeStream.getTracks()) track.stop()
    activeStream = null
  }
  wristHistory.length = 0
  debouncer.reset()
  emitState({ active: false, loading: false, gesture: null, confidence: 0, landmarks: [] })
}

export async function startVisionCamera(
  videoEl: HTMLVideoElement,
  canvasEl?: HTMLCanvasElement | null,
): Promise<boolean> {
  stopVisionCamera()
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    emitState({ error: 'x camera API unavailable in this browser', loading: false, active: false })
    return false
  }

  emitState({ loading: true, error: null })
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 320 }, height: { ideal: 240 } },
      audio: false,
    })
    activeStream = stream
    videoEl.srcObject = stream
    await videoEl.play()

    if (!landmarkerRef) {
      const vision = await import('@mediapipe/tasks-vision')
      const fileset = await vision.FilesetResolver.forVisionTasks(
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.0/wasm',
      )
      landmarkerRef = await vision.HandLandmarker.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath:
            'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
          delegate: 'GPU',
        },
        runningMode: 'VIDEO',
        numHands: 1,
      })
    }

    emitState({ active: true, loading: false, error: null })

    const loop = () => {
      if (!activeStream || videoEl.paused || videoEl.ended) return
      const ts = performance.now()
      try {
        if (videoEl.readyState >= 2 && landmarkerRef) {
          const result = landmarkerRef.detectForVideo(videoEl, ts)
          const hand = result.landmarks?.[0] ?? []
          if (hand.length >= 21) {
            wristHistory.push({ x: hand[0].x, ts })
            while (wristHistory.length > 0 && ts - wristHistory[0].ts > 650) wristHistory.shift()
            const classified = classifyHandLandmarks(hand, wristHistory)
            emitState({
              landmarks: hand,
              gesture: classified.gesture,
              confidence: classified.confidence,
            })
            if (debouncer.shouldFire(classified.gesture)) {
              triggerGesture(classified.gesture, classified.confidence)
            }
          } else {
            emitState({ landmarks: [], gesture: null, confidence: 0 })
          }

          if (canvasEl) {
            const ctx = canvasEl.getContext('2d')
            if (ctx) {
              canvasEl.width = videoEl.videoWidth || 320
              canvasEl.height = videoEl.videoHeight || 240
              ctx.clearRect(0, 0, canvasEl.width, canvasEl.height)
              ctx.fillStyle = '#74b8ad'
              for (const pt of hand) {
                ctx.beginPath()
                ctx.arc(pt.x * canvasEl.width, pt.y * canvasEl.height, 3, 0, Math.PI * 2)
                ctx.fill()
              }
            }
          }
        }
      } catch {
        /* ignore single frame errors */
      }
      rafId = requestAnimationFrame(loop)
    }
    rafId = requestAnimationFrame(loop)
    return true
  } catch (err) {
    stopVisionCamera()
    emitState({
      error: `x ${err instanceof Error ? err.message : 'camera or MediaPipe initialization failed'}`,
      active: false,
      loading: false,
    })
    return false
  }
}

export function initVision() {
  return {
    enabled: state.active,
    startCamera: startVisionCamera,
    stopCamera: stopVisionCamera,
  }
}
