import { useSyncExternalStore } from 'react'
import { getVisionState, subscribeVision } from '@/vision'

export function useGesture() {
  return useSyncExternalStore(subscribeVision, getVisionState)
}
