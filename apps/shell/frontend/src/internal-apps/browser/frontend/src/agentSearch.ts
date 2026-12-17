import { createEngineClient, type EngineClient } from '@/shell/agent/engineClient'
import { searchPageFromResponse } from '@/internal-apps/search-results/agentResponse'
import type { SearchPayload } from './source'

export type SearchConfirmHandler = (message: string) => Promise<boolean> | boolean

export async function agentSearch(
  query: string,
  isCurrent: () => boolean,
  engine: EngineClient = createEngineClient({ baseUrl: '' }),
  onConfirm?: SearchConfirmHandler,
): Promise<SearchPayload> {
  const { run_id } = await engine.startRun(`Search the web for ${query}`)
  const deadline = Date.now() + 120_000
  while (Date.now() < deadline) {
    const run = await engine.getRun(run_id)
    if (!isCurrent()) {
      if (['awaiting_input', 'running', 'received'].includes(run.status)) await engine.cancel(run_id)
      throw new Error('Search closed.')
    }
    if (run.status === 'completed') return searchPageFromResponse(run.response)
    if (run.status === 'failed' || run.status === 'cancelled') {
      const error = run.errors[0]
      throw new Error(error && typeof error === 'object' && 'message' in error
        ? String(error.message) : 'The agent could not complete the search.')
    }
    if (run.status === 'awaiting_input') {
      if (run.interrupt?.kind !== 'confirm') throw new Error(run.interrupt?.message || 'The agent needs more information.')
      const approved = onConfirm ? await onConfirm(run.interrupt.message) : false
      await engine.resume(run_id, approved)
      if (!approved) throw new Error('Search declined.')
    }
    await new Promise(resolve => setTimeout(resolve, 300))
  }
  await engine.cancel(run_id)
  throw new Error('The agent search timed out.')
}
