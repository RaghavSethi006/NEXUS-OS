// A minimal typed shell event bus. #56 uses it to carry the roster aggregate to
// the orb without coupling the avatar to a widget. #45 can later widen it to a
// full engine-event bus; the contract here stays deliberately small.

import type { AgentStatus } from '@/types/agentEvents'

export type RosterDressing = 'quiet' | 'working' | 'error'

export interface RosterAggregate {
  dressing: RosterDressing
  counts: Record<AgentStatus, number>
}

let last: RosterAggregate | null = null
const listeners = new Set<(aggregate: RosterAggregate) => void>()

/** Publish the current roster aggregate. Only roster sources call this. */
export function publishRosterAggregate(next: RosterAggregate): void {
  last = next
  for (const listener of [...listeners]) listener(next)
}

/** Subscribe to aggregates; a late subscriber gets the last known one immediately. */
export function subscribeRosterAggregate(listener: (aggregate: RosterAggregate) => void): () => void {
  listeners.add(listener)
  if (last) listener(last)
  return () => {
    listeners.delete(listener)
  }
}

export function getRosterAggregate(): RosterAggregate | null {
  return last
}

/** Test-only seam: a fresh test must not inherit another test's last aggregate. */
export function resetRosterAggregate(): void {
  last = null
}

// --- Shared desktop data-change & media/timer command channels (#45) ---

export type ShellDataDomain = 'memory' | 'calendar' | 'files' | 'notifications' | 'devices' | 'mail' | 'tools'

const dataListeners = new Map<ShellDataDomain, Set<() => void>>()

export function emitDataChanged(domain: ShellDataDomain): void {
  const set = dataListeners.get(domain)
  if (!set) return
  for (const listener of [...set]) listener()
}

export function subscribeDataChanged(domain: ShellDataDomain, listener: () => void): () => void {
  let set = dataListeners.get(domain)
  if (!set) {
    set = new Set()
    dataListeners.set(domain, set)
  }
  set.add(listener)
  return () => {
    set?.delete(listener)
  }
}

export interface MediaCommand {
  action: 'play' | 'pause' | 'toggle' | 'next' | 'prev'
  track?: 'drone' | 'rain' | 'brown' | 'binaural'
}

const mediaListeners = new Set<(cmd: MediaCommand) => void>()

export function emitMediaCommand(cmd: MediaCommand): void {
  for (const listener of [...mediaListeners]) listener(cmd)
}

export function subscribeMediaCommand(listener: (cmd: MediaCommand) => void): () => void {
  mediaListeners.add(listener)
  return () => {
    mediaListeners.delete(listener)
  }
}

export interface TimerCommand {
  action: 'start' | 'pause' | 'reset' | 'set'
  ms?: number
}

const timerListeners = new Set<(cmd: TimerCommand) => void>()

export function emitTimerCommand(cmd: TimerCommand): void {
  for (const listener of [...timerListeners]) listener(cmd)
}

export function subscribeTimerCommand(listener: (cmd: TimerCommand) => void): () => void {
  timerListeners.add(listener)
  return () => {
    timerListeners.delete(listener)
  }
}
