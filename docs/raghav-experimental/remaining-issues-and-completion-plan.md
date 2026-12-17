# Nexus OS — Remaining Issues Audit & End-to-End Completion Plan

> **Audit Basis:** Cross-referenced against `/docs/ISSUES.md`, `/docs/memory/contracts.md`, `/docs/agents-manager/roster-widget.md`, `/docs/keyboard-bindings.md`, `/docs/multi-desktop.md`, `/docs/AI-Core/07-api-flow.md`, `/server.ts`, `/server/*`, and `/apps/shell/frontend/src/*`.

---

## Executive Summary

While the core Nexus OS grid window manager, 27 internal apps, Node.js `/api/v1` + WebSocket server, voice/gesture scaffolding, and product website are operational, a deep end-to-end inspection uncovered **seven clusters of live runtime bugs, schema mismatches, disconnected UI controls, and incomplete engine/NLU wiring**. This document catalogs each remaining issue by priority and defines the exact implementation plan and verification gates.

---

## Priority 0 — Critical Contract & Broken User Flows

### P0.1 · Memory Vault Schema & Mutation Error-Handling Mismatch
- **Docs Reference:** `docs/memory/contracts.md`, `docs/ISSUES.md` (#93–#99)
- **Affected Files:**
  - `apps/shell/frontend/src/internal-apps/memory/frontend/src/App.tsx`
  - `server.ts` (`/api/v1/memory/*`)
  - `server/store.ts` (`MemoryItem`, `MemoryProposalRecord`, `MemoryEventRecord`)
- **Root Cause:**
  1. `server/store.ts` returns records with `memory_id`, `proposal_id`, and `status: 'active' | 'forgotten' | 'superseded'`, whereas `MemoryApp` (`App.tsx`) expects `id`, `forgotten: boolean`, and health `recent_events` shaped as `{ id, kind, summary, created_at }` (server returns `{ event_id, action, target_id, detail, ts }`).
  2. Clicking **pin**, **edit**, **forget**, or **approve/reject** in the Memory widget issues requests to `/api/v1/memory/undefined` or `/api/v1/memory/proposals/undefined/approve` -> HTTP 404.
  3. `togglePin`, `saveEdit`, `forgetItem`, `reviewProposal`, `saveIdentityField`, and `rebuildIndex` do not check `res.ok`, causing failed calls to display misleading success notices (`"memory forgotten."`, `"proposal approved."`).
  4. Health `recent_events` render blank badges and descriptions because `ev.kind` and `ev.summary` are undefined.
- **Fix Plan:**
  1. Add a lightweight compatibility serializer in `server.ts` (and normalization in `MemoryApp`) so all memory records include both canonical snake_case (`memory_id`, `proposal_id`, `status`) and normalized UI fields (`id`, `forgotten`), and `/memory/health` returns `{ id, kind, summary, created_at }` alongside `{ event_id, action, target_id, detail, ts }`.
  2. Enforce `if (!res.ok)` HTTP status checking across every fetch call in `MemoryApp`, surfacing real server error messages in `notice` (and styling error notices distinctly).
  3. Listen for live `memory:changed` / agent run completion events so agent-created memories (`remember ...`) appear immediately in the widget.

### P0.2 · Keybindings Initialization, Cross-Component Sync, Conflict Feedback & Editor Focus Guard
- **Docs Reference:** `docs/keyboard-bindings.md`, `docs/ISSUES.md` (#112)
- **Affected Files:**
  - `apps/shell/frontend/src/keybindings.ts`
  - `apps/shell/frontend/src/shell/Desktop.tsx`
  - `apps/shell/frontend/src/internal-apps/settings/frontend/src/App.tsx`
- **Root Cause:**
  1. `createKeybindings(overrides = {})` initializes `currentOverrides = { ...overrides }` without reading `loadOverrides()` from `localStorage` (`nexus-keybindings-v1`), and neither `Desktop.tsx` nor `SettingsApp` calls `kb.reload()`. Rebound shortcuts vanish on reload.
  2. `Desktop.tsx` and `SettingsApp` create isolated `createKeybindings()` instances without a change listener (`subscribe`), so rebinding shortcuts in Settings has zero live effect on the desktop until reload.
  3. In `SettingsApp` `KeyboardSection`: on conflict, `setError(conflict ?? null); setCapturing(null);` runs while the JSX checks `{error && capturing === action.id}`, meaning conflict messages are immediately hidden and **never rendered**.
  4. `Desktop.tsx` hardcodes `Mod+K` (`if (mod && key === 'k')`) and dispatches `kb.dispatch(e, ctx)` **before** checking `isTyping(e.target)`. Inside `<textarea>`/`<input>` (Notes, Documents, Files), `Mod+Z` triggers desktop layout undo instead of text undo unless editor focus is respected, and rebinding Spotlight does not update the `Mod+K` check.
  5. Settings' `KEYS` legend is hardcoded (`['⌘K', 'spotlight']`, etc.) rather than reflecting active keybinding combos, and `KeyboardSection` has no "reset all" button.
- **Fix Plan:**
  1. Hydrate `createKeybindings()` from `loadOverrides()` when no explicit override map is passed (preserving deterministic test injection when overrides are supplied, or exposing `loadStoredOverrides` safely), and add a module-level listener set / `CustomEvent('nexus:keybindings')` so `bind()`, `reset()`, and `resetAll()` notify all live instances (including `Desktop.tsx` and `SettingsApp`).
  2. Fix `SettingsApp` conflict state with `errorState: { actionId: string; message: string } | null`, render errors visibly with accessible styling (`settings.css`), add a **reset all bindings** action, and render the `KEYS` legend dynamically from `kb.comboFor(...)`.
  3. Guard `Desktop.tsx` key handling:
     - Respect user-rebound `spotlight` combo dynamically via `kb.comboFor('spotlight')`.
     - When `isTyping(e.target)`, skip desktop single-key/editor-conflicting chords (`undo`, `redo`, `close-focused` if `Mod+W` etc., and bare character bindings) while still allowing explicit global shell navigation (`spotlight`, `scratchpad`, `lock-screen`, `Mod+1..9` workspace switches).

### P0.3 · Multi-Provider AI Catalog & Model Execution Parity
- **Affected Files:**
  - `server.ts` (`PROVIDER_CATALOG`, `/api/v1/providers`, `/api/v1/providers/models`)
  - `server/nlu.ts` (`planWithConfiguredModel`)
  - `server/store.ts` (`settingsView`)
  - `apps/shell/frontend/src/internal-apps/settings/frontend/src/App.tsx` (`EngineSection`)
- **Root Cause:**
  1. `Settings` UI offers 15 providers (`none`, `ollama`, `lmstudio`, `llamacpp`, `vllm`, `openai`, `anthropic`, `gemini`, `openrouter`, `groq`, `deepseek`, `mistral`, `together`, `xai`, `custom`), whereas `server.ts` `PROVIDER_CATALOG` only defines 7 and `/providers/models` only probes Ollama (not OpenAI-compatible `/models` endpoints).
  2. `server/nlu.ts` `planWithConfiguredModel()` only calls `@google/genai` for Gemini. Choosing OpenAI, Anthropic, Ollama, OpenRouter, Groq, DeepSeek, Mistral, Together, xAI, LM Studio, llama.cpp, vLLM, or Custom silently drops straight to `"Running in deterministic local-NLU mode"`.
  3. `EngineSection` uses static `PROVIDER_DEFAULTS` instead of syncing with `/api/v1/providers` and does not surface `view.notice`.
- **Fix Plan:**
  1. Unify `PROVIDER_CATALOG` across all 15 providers in `server.ts`, fix `settingsView().model_available` for custom local URLs vs cloud keys, and probe `/models` (OpenAI-compatible) + `/api/tags` (Ollama) in `/api/v1/providers/models` with API key Bearer support.
  2. Implement real `fetch`-based planning adapters in `server/nlu.ts` for `openai` protocol (`POST {baseUrl}/chat/completions`), `ollama` protocol (`POST {baseUrl}/api/chat`), and `anthropic` protocol (`POST {baseUrl}/v1/messages`), sharing structured JSON intent parsing & graceful timeout/error reporting (`model_timeout_seconds`).
  3. Display `view.notice` clearly in `EngineSection`.

---

## Priority 1 — Incomplete Integrations & App Seams

### P1.1 · Workspace Files Media Streaming, Folder Creation, Rename & Error Feedback
- **Docs Reference:** `docs/ISSUES.md` (#31, #60)
- **Affected Files:**
  - `server.ts` (`GET /api/v1/files/raw`, `PATCH /api/v1/files/rename`)
  - `apps/shell/frontend/src/internal-apps/files/frontend/src/source.ts`
  - `apps/shell/frontend/src/internal-apps/files/frontend/src/App.tsx`
  - `apps/shell/frontend/src/internal-apps/files/frontend/src/files.css`
- **Root Cause:**
  - `serverFileSource().assetUrl()` returns `''`, breaking previews of images, audio, video, and exported PDF/Office files inside `server://`.
  - No `PATCH /api/v1/files/rename` endpoint exists on the server, and `FilesApp` has no UI for `+ folder` (even though `mkdir` exists), inline rename, delete from file list, or surfacing write/delete errors.
- **Fix Plan:**
  1. Add `GET /api/v1/files/raw?path=...` (with path-traversal validation via `resolveSafeFilePath` and clean MIME types) and `PATCH /api/v1/files/rename` (`{ from, to }`) in `server.ts`.
  2. Wire `assetUrl` to `/api/v1/files/raw?path=...` and add `rename` to `FileSource` (`serverFileSource`).
  3. Add `+ folder` button, inline `rename` button in editor/viewer header, delete action error handling (`try/catch`), and live refresh when Documents saves a file.

### P1.2 · Agents Roster Verbs (`run_now`, Task-Scoped `cancel`, Retry Context) & Resume Dead Branch
- **Docs Reference:** `docs/agents-manager/roster-widget.md`, `docs/AI-Core/07-api-flow.md` (#57, #58)
- **Affected Files:** `server.ts` (`POST /api/v1/agent/runs/:run_id/resume`, `POST /api/v1/agents/:agent_id/:verb`)
- **Root Cause:**
  1. `server.ts` lines 639–641 contain dead unreachable code (`if (run.interrupt === null && !approved ...)` after `run.interrupt = null`). Also, clarify text answers when `interrupt.kind === 'clarify'` need clean handling instead of being cancelled if non-boolean text is supplied.
  2. `verbsFor()` in `roster.ts` exposes `run_now` for `idle` task agents, but `server.ts` returns `409 CONFLICT`.
  3. Cancelling a single worker task on `POST /api/v1/agents/:id/cancel` tears down the whole `RunRecord` (`run.status = 'cancelled'`) instead of cancelling only that task (`role !== 'supervisor'`).
  4. `retry` passes `''` instead of scoped memory lookup context.
- **Fix Plan:**
  1. Support `run_now` on `idle` agents (with policy-locked / tool approval gate check returning `approval_required: true` + `run.interrupt` if approval is required).
  2. Scope `cancel` to the target task agent when `agent.role !== 'supervisor'`; only cancel the run when cancelling a supervisor (and finish remaining sibling tasks cleanly if any).
  3. Fix `resume` for `kind === 'clarify'` vs `'confirm'` cleanly without dead branches.

### P1.3 · Desktop Window Control, NLU Intents & Cross-App Live Event Sync
- **Docs Reference:** `docs/multi-desktop.md`, `docs/ISSUES.md` (#42, #45, #62, #64, #75, #112, #113, #114)
- **Affected Files:**
  - `apps/shell/frontend/src/types/agentEvents.ts`
  - `apps/shell/frontend/src/shell/agent/liveDesktop.ts`
  - `apps/shell/frontend/src/shell/agent/parseCommand.ts`
  - `apps/shell/frontend/src/shell/agent/runCommand.ts`
  - `apps/shell/frontend/src/shell/agent/EngineConnection.tsx`
  - `apps/shell/frontend/src/shell/events/bus.ts` (or shell data bus)
  - `server/nlu.ts`, `server.ts`
  - `apps/shell/frontend/src/internal-apps/calendar/frontend/src/App.tsx`
  - `apps/shell/frontend/src/internal-apps/music/frontend/src/App.tsx`
  - `apps/shell/frontend/src/internal-apps/notifications/frontend/src/App.tsx`
  - `apps/shell/frontend/src/shell/chrome/MenuBar.tsx`
  - `apps/shell/frontend/src/internal-apps/browser/frontend/src/agentSearch.ts`
- **Root Cause & Gaps:**
  1. `liveDesktop.ts` `applyDesktopCommand` only handles basic open/close/minimize/restore/focus/move/resize/snap/fullscreen/tidy/open_all_apps/avatar — it rejects `toggle_floating`, `toggle_pin`, `grow`, `shrink`, `center`, `reset_size`, `show_desktop`, `hide_desktop`, `undo`, `redo`, `switch_workspace`, `new_workspace`, `next_workspace`, `prev_workspace`, `apply_template`, and `close_all`.
  2. `server/nlu.ts` lacks deterministic intents for:
     - Workspace navigation (`switch to desktop 2`, `next desktop`, `new desktop`, `apply template focus`, `show desktop`, `undo`, `redo`, `close all`, `dark/light mode`)
     - Music playback (`play music`, `pause music`, `next track`)
     - Device scenes (`focus scene`, `night scene`, `away scene`)
     - Calendar event creation (`schedule meeting at ... on ...`)
     - Mail composition / opening inbox (`send mail to ...`, `proactive scan`)
     - Timer start (`set timer for 5 minutes`)
  3. **Stale Widgets After Agent Actions:** `CalendarApp` only loads `/reminders` and `/events` on mount; `MemoryApp` never reloads after agent `remember`; `FilesApp` never reloads after Documents "save to files"; `MenuBar` `NotificationBell` polls slowly (10s) and `NotificationsApp` polls slowly (8s).
  4. **`window.confirm` Violation in `agentSearch.ts`:** `apps/shell/frontend/src/internal-apps/browser/frontend/src/agentSearch.ts` line 22 uses `window.confirm(run.interrupt.message)`, violating the iframe runtime constraint and interrupting the non-blocking InterruptPanel architecture.
- **Fix Plan:**
  1. Add typed `UiAction` verbs to `agentEvents.ts`, `liveDesktop.ts`, `server/nlu.ts`, `server.ts`, `parseCommand.ts`, and `runCommand.ts` so every window/workspace/theme/timer/media command works both via the live engine and offline fallback.
  2. Add a lightweight client refresh bus (`emitShellDataChanged('calendar' | 'memory' | 'files' | 'notifications' | 'devices' | 'music')`) triggered by `EngineConnection` (on `run.response` / `ui.command`) and app mutations (`DocumentsApp`, `CalendarApp`, `MemoryApp`, `NotificationsApp`), so all open widgets & MenuBar badges update immediately.
  3. Replace `window.confirm` in `agentSearch.ts` cleanly using non-blocking engine interrupt routing through `agentStore` (surfaced inside the Agent Orb's `InterruptPanel`) so the browser waits cleanly for user resolution or falls back to cancellation if aborted.

### P1.4 · Documents Studio & Terminal Command Completeness
- **Affected Files:**
  - `apps/shell/frontend/src/internal-apps/documents/frontend/src/App.tsx`
  - `apps/shell/frontend/src/internal-apps/documents/frontend/src/documents.css`
  - `apps/shell/frontend/src/internal-apps/terminal/frontend/src/App.tsx`
- **Root Cause:**
  - `DocumentsApp` lacks `+ col` / `- col`, row deletion, slide deletion, and draft persistence across reloads/workspace switches, and doesn't emit `files` change notification after `save to files`.
  - `TerminalApp` lacks CLI access to existing engine endpoints (`reminders`, `remind`, `agenda`, `mail`, `devices`, `scene`, `proactive`, `mkdir`, `rm`, `pages`, `page <n>`).
- **Fix Plan:**
  - Enhance `DocumentsApp` with `+ col`, `- col`, `- row`, slide remove, draft persistence in `localStorage`, and `files` refresh notification on save.
  - Extend `TerminalApp` with `reminders`, `remind <title>`, `agenda`, `mail`, `devices`, `scene <focus|night|away>`, `proactive [scan]`, `mkdir <path>`, `rm <path>`, `pages`, and `page <n|next|prev>`.

---

## Priority 2 — Polish, Guardrails & Verification Matrix

### P2.1 · Clipboard Privacy Guard & Music Remote Control Hook
- **Affected Files:**
  - `apps/shell/frontend/src/internal-apps/clipboard/frontend/src/App.tsx`
  - `apps/shell/frontend/src/internal-apps/music/frontend/src/App.tsx`
- **Fix Plan:**
  - Add an optional `mask secrets` toggle in `ClipboardApp` (skipping or masking API-key/token-looking strings such as `sk-...`, `Bearer ...`, `AIza...` in history).
  - Subscribe `MusicApp` to `nexus:media-command` events so NLU voice/text commands (`play`, `pause`, `next track`, `rain`, `drone`) genuinely control playback when open.

### P2.2 · Documentation Alignment (`docs/ISSUES.md`)
- Update milestone tracking / notes or cross-references cleanly without altering historical references outside scope.

---

## Verification & Acceptance Plan

1. **Automated Unit & Integration Tests:**
   - Update/add Vitest specs for `keybindings.test.ts` (persistence across instances, subscribe notifications), `settings/App.test.tsx` (conflict visibility, reset all, dynamic keys), `files/App.test.tsx` (folder creation, rename), `memory/App.test.tsx` (id normalization, error handling), `documents/App.test.tsx` (cols/rows/slides), and `parseCommand.test.ts` / `liveDesktop.test.ts`.
   - Add Node `tsx --test` verification covering `/api/v1/memory/*` normalized shapes & CRUD, `/api/v1/files/{raw,mkdir,rename}`, `/api/v1/providers` (all 15) + `/api/v1/agents/:id/run_now`, and `/api/v1/agent/runs` new NLU intents.
2. **Build & Typecheck Gates:**
   - `npm --prefix apps/shell/frontend run typecheck`
   - `npm --prefix apps/shell/frontend test`
   - `compile_applet` + `restart_dev_server`
3. **Live Browser Verification (`playwright-cli` at `1440x900`):**
   - Launch `http://localhost:3000`, verify zero console/page errors.
   - Open Memory, test approve proposal, pin, edit, forget, health events rendering.
   - Open Settings -> Keyboard Bindings, test rebind persistence & conflict error display, test AI Engine 15-provider catalog.
   - Open Files, test `+ folder`, `+ file`, inline rename, delete.
   - Open Documents, test Sheet `+ col`/`+ row`, Slides add/remove, `save to files`, verify file appears in Files immediately.
   - Run Spotlight commands (`remind me to verify calendar`, `switch to desktop 2`, `play focus music`), confirm Calendar live updates and multi-desktop/workspace switching works cleanly.
4. **Final Gate:**
   - Clean temporary `.playwright-cli/` artifacts, co-execute `compile_applet` and `lint_applet`.
