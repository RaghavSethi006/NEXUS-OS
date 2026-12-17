import test from 'node:test'
import assert from 'node:assert/strict'
import { buildSystemInstruction, classifyDeterministic, parseModelPlanJson } from './nlu'
import { exportDocument } from './docExport'
import { EngineStore } from './store'

test('classifyDeterministic routes expanded desktop, media, timer, workspace, and scene commands', () => {
  assert.deepEqual(classifyDeterministic('open calendar'), { intent: 'open_app', app_id: 'calendar' })
  assert.deepEqual(classifyDeterministic('memory fullscreen'), { intent: 'fullscreen_app', app_id: 'memory' })
  assert.deepEqual(classifyDeterministic('float notes'), { intent: 'toggle_floating', app_id: 'notes' })
  assert.deepEqual(classifyDeterministic('pin browser'), { intent: 'toggle_pin', app_id: 'browser' })
  assert.deepEqual(classifyDeterministic('grow clock'), { intent: 'grow_app', app_id: 'clock' })
  assert.deepEqual(classifyDeterministic('shrink notes'), { intent: 'shrink_app', app_id: 'notes' })
  assert.deepEqual(classifyDeterministic('center terminal'), { intent: 'center_app', app_id: 'terminal' })
  assert.deepEqual(classifyDeterministic('show desktop'), { intent: 'show_desktop' })
  assert.deepEqual(classifyDeterministic('undo'), { intent: 'undo_desk' })
  assert.deepEqual(classifyDeterministic('redo'), { intent: 'redo_desk' })
  assert.deepEqual(classifyDeterministic('switch to desktop 2'), { intent: 'switch_workspace', page: 2 })
  assert.deepEqual(classifyDeterministic('new workspace Focus'), { intent: 'new_workspace', name: 'Focus' })
  assert.deepEqual(classifyDeterministic('next workspace'), { intent: 'next_workspace' })
  assert.deepEqual(classifyDeterministic('dark mode'), { intent: 'set_theme', theme: 'dark' })
  assert.deepEqual(classifyDeterministic('play rain'), { intent: 'media_control', action: 'play', track: 'rain' })
  assert.deepEqual(classifyDeterministic('pause music'), { intent: 'media_control', action: 'pause' })
  assert.deepEqual(classifyDeterministic('start 15m timer'), { intent: 'timer_start', minutes: 15, label: undefined })
  assert.deepEqual(classifyDeterministic('focus scene'), { intent: 'device_scene', scene: 'focus' })
  assert.deepEqual(classifyDeterministic('run proactive check'), { intent: 'proactive_scan' })
})

test('parseModelPlanJson extracts structured intents from markdown-fenced JSON replies', () => {
  const { plan, providerUsed } = parseModelPlanJson(
    '```json\n{"intent":"timer_start","minutes":25}\n```',
    'openai:gpt-4o-mini',
  )
  assert.deepEqual(plan, { intent: 'timer_start', minutes: 25 })
  assert.equal(providerUsed, 'openai:gpt-4o-mini')

  const chat = parseModelPlanJson('Just plain conversational text.', 'anthropic:claude-3-5-haiku')
  assert.equal(chat.plan.intent, 'chat_reply')
  assert.equal(chat.providerUsed, 'anthropic:claude-3-5-haiku')
})

test('buildSystemInstruction includes memory context when present', () => {
  const instr = buildSystemInstruction('- Timezone: UTC')
  assert.match(instr, /Timezone: UTC/)
  assert.match(instr, /respond ONLY with a JSON object/i)
})

test('exportDocument generates valid binary and markdown outputs', () => {
  const md = exportDocument({ format: 'md', title: 'Test Brief', body: 'Hello world' })
  assert.equal(md.extension, 'md')
  assert.match(md.buffer.toString('utf8'), /# Test Brief/)

  const pdf = exportDocument({ format: 'pdf', title: 'Test Brief', body: 'Line 1' })
  assert.equal(pdf.buffer.subarray(0, 5).toString('utf8'), '%PDF-')

  const docx = exportDocument({ format: 'docx', title: 'Doc Brief', body: 'Paragraph' })
  assert.equal(docx.buffer.subarray(0, 2).toString('utf8'), 'PK')

  const xlsx = exportDocument({ format: 'xlsx', title: 'Sheet', rows: [['A', 'B'], ['1', '2']] })
  assert.equal(xlsx.buffer.subarray(0, 2).toString('utf8'), 'PK')

  const pptx = exportDocument({ format: 'pptx', title: 'Deck', slides: [{ heading: 'Slide 1', bullets: ['Bullet'] }] })
  assert.equal(pptx.buffer.subarray(0, 2).toString('utf8'), 'PK')
})

test('EngineStore.settingsView detects provider-specific env keys and ollama local defaults', () => {
  const store = new EngineStore()
  const prevProvider = store.getState().settings.model_provider
  const prevKey = store.getState().settings.model_api_key
  const prevOpenAi = process.env.OPENAI_API_KEY
  try {
    process.env.OPENAI_API_KEY = 'sk-test-env-key'
    store.updateSettings({ model_provider: 'openai', model_api_key: '' })
    const view = store.settingsView()
    assert.equal(view.has_model_api_key, true)
    assert.equal(view.model_available, true)

    store.updateSettings({ model_provider: 'ollama', model_base_url: 'http://127.0.0.1:11434' })
    const ollamaView = store.settingsView()
    assert.equal(ollamaView.model_available, true)
  } finally {
    if (prevOpenAi === undefined) delete process.env.OPENAI_API_KEY
    else process.env.OPENAI_API_KEY = prevOpenAi
    store.updateSettings({ model_provider: prevProvider, model_api_key: prevKey })
  }
})
