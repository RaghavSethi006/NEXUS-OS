import { useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import type { AppMode, AppProps } from '@/apps/types'
import { sizeDims } from '@/wm/layout'
import { EmptyState, MediaStates } from '@/ui'
import { FILE_GLYPH, classifyFile, formatBytes, formatWhen } from './fileTypes'
import { defaultFileSource, type FileEntry, type FileRoot, type FileSource } from './source'
import { FileViewer } from './viewers'
import { putMedia, showInWidget, type AnyMediaPayload } from '@/apps/mediaInbox'
import { getSharedSpaces, subscribeSharedSpaces } from '@/shell/sharedSpaces'
import { DesktopContext } from '@/wm/desktopStore'
import { emitDataChanged, subscribeDataChanged } from '@/shell/events/bus'
import type { ArticleBlock } from '@/types/agentEvents'
import './files.css'

// The files widget: real directories (the home folder and the engine's
// artifact root inside Tauri, bundled fixture trees in the browser), navigable
// with a breadcrumb bar that can jump between roots, sorted folders first, and
// previewed by type. The 1x1 layout keeps the list and swaps in the viewer on
// selection; larger layouts show both panes.

export function FilesApp(props: AppProps) {
  const [source] = useState(defaultFileSource)
  return <Files {...props} source={source} />
}

export interface FilesProps extends AppProps {
  source: FileSource
}

type Phase = 'loading' | 'ready' | 'error'

function toArticleBlocks(text: string, isMarkdown: boolean): ArticleBlock[] {
  const trimmed = text.trim()
  if (!trimmed) return []
  if (!isMarkdown) return [{ kind: 'paragraph', text }]

  const blocks: ArticleBlock[] = []
  let para: string[] = []
  let list: string[] = []

  const flushPara = () => {
    if (para.length) {
      blocks.push({ kind: 'paragraph', text: para.join(' ') })
      para = []
    }
  }
  const flushList = () => {
    if (list.length) {
      blocks.push({ kind: 'list', items: list })
      list = []
    }
  }

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) {
      flushPara()
      flushList()
      continue
    }
    const heading = /^(#{1,3})\s+(.+)$/.exec(line)
    if (heading) {
      flushPara()
      flushList()
      blocks.push({
        kind: 'heading',
        level: heading[1].length as 1 | 2 | 3,
        text: heading[2].trim(),
      })
      continue
    }
    const item = /^(?:[-*+]\s+|\d+\.\s+)(.+)$/.exec(line)
    if (item) {
      flushPara()
      list.push(item[1].trim())
      continue
    }
    flushList()
    para.push(line)
  }
  flushPara()
  flushList()
  return blocks.length ? blocks : [{ kind: 'paragraph', text }]
}

export function Files({ size, mode, source }: FilesProps) {
  const spaces = useSyncExternalStore(subscribeSharedSpaces, getSharedSpaces)
  // Memoized: roots() may build fresh objects per call, and the home effect
  // keys on the active root's identity. Re-runs when shared spaces change.
  const roots = useMemo(() => source.roots(), [source, spaces])
  const [rootId, setRootId] = useState(roots[0]?.id)
  const [stack, setStack] = useState<string[]>([])
  const [entries, setEntries] = useState<FileEntry[]>([])
  const [selected, setSelected] = useState<FileEntry | null>(null)
  const [phase, setPhase] = useState<Phase>('loading')
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [homeAttempt, setHomeAttempt] = useState(0)
  const [createMode, setCreateMode] = useState<'file' | 'folder' | null>(null)
  const [newName, setNewName] = useState('')
  const [renaming, setRenaming] = useState(false)
  const [renameDraft, setRenameDraft] = useState('')
  const [editingText, setEditingText] = useState<string | null>(null)
  const [saveNote, setSaveNote] = useState<string | null>(null)
  const [opError, setOpError] = useState<string | null>(null)

  const root = roots.find((r) => r.id === rootId) ?? roots[0]
  const current = stack[stack.length - 1]
  const isWritableDir = Boolean(source.writeText && current?.startsWith('server://'))
  const { w, h } = sizeDims(size)
  const compact = w === 1 && h === 1 && mode !== 'fullscreen'

  // Start at the root's home. A failed lookup leaves the stack empty and
  // shows the error. Switching roots re-runs this from scratch.
  useEffect(() => {
    if (!root) return
    let alive = true
    setPhase('loading')
    setError('')
    root
      .home()
      .then((home) => {
        if (alive) setStack([home])
      })
      .catch((e) => {
        if (!alive) return
        setError(messageOf(e))
        setPhase('error')
      })
    return () => {
      alive = false
    }
  }, [root, homeAttempt])

  useEffect(() => {
    return subscribeDataChanged('files', () => setAttempt((n) => n + 1))
  }, [])

  // Read the current folder whenever it changes (or a retry is asked for).
  useEffect(() => {
    if (!current) return
    let alive = true
    setPhase('loading')
    setError('')
    source
      .readDir(current)
      .then((list) => {
        if (!alive) return
        setEntries(sortEntries(list))
        setPhase('ready')
      })
      .catch((e) => {
        if (!alive) return
        setError(messageOf(e))
        setPhase('error')
      })
    return () => {
      alive = false
    }
  }, [source, current, attempt])

  const switchRoot = (id: string) => {
    if (id === rootId) return
    setRootId(id)
    setSelected(null)
    setEntries([])
    setStack([])
    setPhase('loading')
  }

  const go = (index: number) => {
    if (index === stack.length - 1) return
    setStack((s) => s.slice(0, index + 1))
    setSelected(null)
    setEntries([])
    setPhase('loading')
  }

  const up = () => {
    if (stack.length <= 1) return
    setStack((s) => s.slice(0, -1))
    setSelected(null)
    setEntries([])
    setPhase('loading')
  }

  const desktop = useContext(DesktopContext)

  const openInWidget = (appId: 'reader' | 'video', payload: AnyMediaPayload, fallbackEntry?: FileEntry) => {
    if (!desktop) {
      putMedia(payload)
      if (fallbackEntry) setSelected(fallbackEntry)
      return
    }

    const wasFull = desktop.find('files')?.mode === 'fullscreen'
    let reply = showInWidget(payload, desktop)
    if (reply.startsWith('no room')) {
      const state = desktop.getState()
      const candidates = [...state.instances]
        .reverse()
        .filter((it) => !it.exiting && it.mode !== 'minimized' && it.appId !== 'files' && it.appId !== appId)
        .sort((a, b) => (a.id === state.focusedId ? 1 : b.id === state.focusedId ? -1 : 0))
      for (const candidate of candidates) {
        desktop.minimize(candidate.appId)
        reply = showInWidget(payload, desktop)
        if (!reply.startsWith('no room')) break
      }
    }
    if (wasFull && !reply.startsWith('no room')) {
      desktop.fullscreen(appId)
    }
    setSelected(null)
  }

  const enter = async (entry: FileEntry) => {
    if (entry.isDir) {
      setStack((s) => [...s, entry.path])
      setSelected(null)
      setEntries([])
      setPhase('loading')
      return
    }

    const category = classifyFile(entry.name)

    // Images open in the reader widget via assetUrl.
    if (category === 'image') {
      openInWidget('reader', {
        kind: 'image',
        src: source.assetUrl(entry.path),
        alt: entry.name,
        source: entry.name,
      })
      return
    }

    // Videos and audio open in the video widget via assetUrl.
    if (category === 'video' || category === 'audio') {
      openInWidget('video', {
        kind: 'video',
        src: source.assetUrl(entry.path),
        poster: undefined,
        source: entry.name,
      })
      return
    }

    // Text-based documents: editable in live server workspace, or reader widget for fixtures.
    if (['markdown', 'text', 'code', 'csv', 'json', 'xml'].includes(category)) {
      if (source.writeText && entry.path.startsWith('server://')) {
        try {
          const text = await source.readText(entry.path)
          setSelected(entry)
          setEditingText(text)
          setSaveNote(null)
        } catch {
          setSelected(entry)
          setEditingText(null)
        }
        return
      }
      try {
        const text = await source.readText(entry.path)
        openInWidget('reader', {
          kind: 'article',
          title: entry.name,
          blocks: toArticleBlocks(text, category === 'markdown'),
          evidenceRefs: [entry.path],
        })
      } catch {
        setSelected(entry)
      }
      return
    }

    // PDF and Office documents open in the reader/document widget on the desk.
    if (['pdf', 'docx', 'excel', 'pptx'].includes(category)) {
      openInWidget(
        'reader',
        {
          kind: 'document',
          title: entry.name,
          src: source.assetUrl(entry.path),
          path: entry.path,
          docType: category,
          canOpen: source.canOpen,
        },
        entry,
      )
      return
    }

    // Everything else (archives, unknown) falls back to metadata / system opener.
    setSelected(entry)
    if (source.canOpen) {
      void source.openPath(entry.path)
    }
  }

  const retry = () => {
    if (stack.length === 0) setHomeAttempt((n) => n + 1)
    else setAttempt((n) => n + 1)
  }

  const createEntry = async () => {
    const clean = newName.trim().replace(/^\/+/, '')
    if (!clean || !current || !createMode) return
    const prefix = current.endsWith('/') ? current : `${current}/`
    const full = `${prefix}${clean}`
    setOpError(null)
    try {
      if (createMode === 'folder') {
        if (!source.mkdir) return
        await source.mkdir(full)
      } else {
        if (!source.writeText) return
        await source.writeText(full, `# ${clean}\n\n`)
      }
      setNewName('')
      setCreateMode(null)
      setAttempt((n) => n + 1)
      emitDataChanged('files')
    } catch (e) {
      setOpError(messageOf(e))
    }
  }

  const saveEditedFile = async () => {
    if (!selected || editingText === null || !source.writeText) return
    setOpError(null)
    try {
      await source.writeText(selected.path, editingText)
      setSaveNote('saved')
      setAttempt((n) => n + 1)
      emitDataChanged('files')
    } catch (e) {
      setOpError(messageOf(e))
    }
  }

  const renameSelectedFile = async () => {
    if (!selected || !source.rename) return
    const clean = renameDraft.trim().replace(/[\\/]+/g, '')
    if (!clean || clean === selected.name) {
      setRenaming(false)
      return
    }
    const slash = selected.path.lastIndexOf('/')
    const nextPath = slash >= 0 ? `${selected.path.slice(0, slash + 1)}${clean}` : clean
    setOpError(null)
    try {
      await source.rename(selected.path, nextPath)
      setSelected({ ...selected, name: clean, path: nextPath })
      setRenaming(false)
      setSaveNote('renamed')
      setAttempt((n) => n + 1)
      emitDataChanged('files')
    } catch (e) {
      setOpError(messageOf(e))
    }
  }

  const deleteSelectedFile = async () => {
    if (!selected || !source.remove) return
    setOpError(null)
    try {
      await source.remove(selected.path)
      setSelected(null)
      setEditingText(null)
      setRenaming(false)
      setAttempt((n) => n + 1)
      emitDataChanged('files')
    } catch (e) {
      setOpError(messageOf(e))
    }
  }

  const deleteCurrentFolder = async () => {
    if (!current || stack.length <= 1 || !source.remove || !current.startsWith('server://')) return
    setOpError(null)
    try {
      await source.remove(current)
      setStack((s) => s.slice(0, -1))
      setSelected(null)
      setEditingText(null)
      setAttempt((n) => n + 1)
      emitDataChanged('files')
    } catch (e) {
      setOpError(messageOf(e))
    }
  }

  const crumbs = (
    <Crumbs
      stack={stack}
      roots={roots}
      rootId={root?.id}
      fixture={source.kind === 'fixture'}
      writable={isWritableDir}
      canMkdir={Boolean(source.mkdir)}
      canDeleteCurrentFolder={Boolean(isWritableDir && stack.length > 1 && source.remove)}
      onNewFile={() => setCreateMode((v) => (v === 'file' ? null : 'file'))}
      onNewFolder={() => setCreateMode((v) => (v === 'folder' ? null : 'folder'))}
      onDeleteFolder={() => void deleteCurrentFolder()}
      onRoot={switchRoot}
      onGo={go}
      onUp={up}
    />
  )

  if (compact) {
    return (
      <div className="w-files" data-view="tiny">
        {selected ? (
          <>
            <div className="w-files-crumbs">
              <button type="button" className="w-files-up" onClick={() => setSelected(null)}>
                ‹ files
              </button>
              <span className="w-files-path">{selected.name}</span>
            </div>
            <FileViewer file={selected} source={source} mode={mode} />
          </>
        ) : (
          <>
            {crumbs}
            <FolderBody
              phase={phase}
              error={error}
              entries={entries}
              selected={null}
              onEnter={enter}
              onRetry={retry}
              showMeta={false}
              showDates={false}
            />
          </>
        )}
      </div>
    )
  }

  return (
    <div className="w-files" data-view={mode === 'fullscreen' ? 'full' : 'split'}>
      {crumbs}
      {opError && (
        <p className="w-files-note" data-error role="alert">
          {opError}
        </p>
      )}
      {createMode && isWritableDir && (
        <div className="w-files-newrow">
          <input
            aria-label={createMode === 'folder' ? 'new folder name' : 'new file name'}
            className="nx-input w-files-newinput"
            placeholder={createMode === 'folder' ? 'projects' : 'notes.md'}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void createEntry()
              if (e.key === 'Escape') setCreateMode(null)
            }}
          />
          <button type="button" className="w-files-up" onClick={() => void createEntry()}>
            create {createMode}
          </button>
        </div>
      )}
      <div className="w-files-body">
        <div className="w-files-pane">
          <FolderBody
            phase={phase}
            error={error}
            entries={entries}
            selected={selected}
            onEnter={(entry) => {
              setRenaming(false)
              setOpError(null)
              void enter(entry)
            }}
            onRetry={retry}
            showMeta
            showDates={mode === 'fullscreen'}
          />
        </div>
        {selected &&
          (editingText !== null && source.writeText && selected.path.startsWith('server://') ? (
            <div className="w-files-viewer">
              <div className="w-files-viewer-head">
                {renaming ? (
                  <>
                    <input
                      aria-label="rename file"
                      className="nx-input w-files-newinput"
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void renameSelectedFile()
                        if (e.key === 'Escape') setRenaming(false)
                      }}
                    />
                    <button type="button" className="w-files-up" onClick={() => void renameSelectedFile()}>
                      apply
                    </button>
                    <button type="button" className="w-files-up" onClick={() => setRenaming(false)}>
                      cancel
                    </button>
                  </>
                ) : (
                  <>
                    <span className="w-files-viewer-name">{selected.name}</span>
                    <span className="w-files-viewer-meta">{saveNote ?? ''}</span>
                    <button type="button" className="w-files-up" onClick={() => void saveEditedFile()}>
                      save
                    </button>
                    {source.rename && (
                      <button
                        type="button"
                        className="w-files-up"
                        onClick={() => {
                          setRenameDraft(selected.name)
                          setRenaming(true)
                        }}
                      >
                        rename
                      </button>
                    )}
                    <button
                      type="button"
                      className="w-files-up"
                      onClick={() =>
                        openInWidget('reader', {
                          kind: 'article',
                          title: selected.name,
                          blocks: toArticleBlocks(editingText, selected.name.endsWith('.md')),
                          evidenceRefs: [selected.path],
                        })
                      }
                    >
                      reader
                    </button>
                    {source.remove && (
                      <button type="button" className="w-files-up" onClick={() => void deleteSelectedFile()}>
                        delete
                      </button>
                    )}
                  </>
                )}
              </div>
              <textarea
                aria-label={`edit ${selected.name}`}
                className="w-files-editor"
                value={editingText}
                onChange={(e) => {
                  setEditingText(e.target.value)
                  setSaveNote('unsaved')
                }}
              />
            </div>
          ) : (
            <FileViewer file={selected} source={source} mode={mode} />
          ))}
      </div>
    </div>
  )
}

function FolderBody({
  phase,
  error,
  entries,
  selected,
  onEnter,
  onRetry,
  showMeta,
  showDates,
}: {
  phase: Phase
  error: string
  entries: FileEntry[]
  selected: FileEntry | null
  onEnter: (entry: FileEntry) => void
  onRetry: () => void
  showMeta: boolean
  showDates: boolean
}) {
  if (phase === 'loading') return <MediaStates state="loading" className="w-files-state" />
  if (phase === 'error') {
    return <MediaStates state="error" message={error} onRetry={onRetry} className="w-files-state" />
  }
  if (entries.length === 0) return <EmptyState hint="this folder is empty." className="w-files-empty" />

  return (
    <ul className="w-files-list" aria-label="files">
      {entries.map((entry) => {
        const category = classifyFile(entry.name, entry.isDir)
        return (
          <li key={entry.path}>
            <button
              type="button"
              className="w-files-row"
              data-sel={selected?.path === entry.path || undefined}
              onClick={() => onEnter(entry)}
            >
              <span className="w-files-mark" aria-hidden="true">
                {FILE_GLYPH[category]}
              </span>
              <span className="w-files-name">{entry.name}</span>
              {showMeta && !entry.isDir && (
                <span className="w-files-when">
                  {formatBytes(entry.size)}
                  {showDates ? ` · ${formatWhen(entry.modified)}` : ''}
                </span>
              )}
            </button>
          </li>
        )
      })}
    </ul>
  )
}

function Crumbs({
  stack,
  roots,
  rootId,
  fixture,
  writable,
  canMkdir,
  canDeleteCurrentFolder,
  onNewFile,
  onNewFolder,
  onDeleteFolder,
  onRoot,
  onGo,
  onUp,
}: {
  stack: string[]
  roots: readonly FileRoot[]
  rootId: string | undefined
  fixture: boolean
  writable?: boolean
  canMkdir?: boolean
  canDeleteCurrentFolder?: boolean
  onNewFile?: () => void
  onNewFolder?: () => void
  onDeleteFolder?: () => void
  onRoot: (id: string) => void
  onGo: (index: number) => void
  onUp: () => void
}) {
  const active = roots.find((r) => r.id === rootId) ?? roots[0]
  const rootLabel = active?.label ?? ''
  return (
    <nav className="w-files-crumbs" aria-label="folder">
      {roots.length > 1 && (
        <span className="w-files-roots" role="group" aria-label="locations">
          {roots.map((r) => (
            <button
              key={r.id}
              type="button"
              className="w-files-root"
              aria-pressed={r.id === active?.id || undefined}
              title={r.label}
              onClick={() => onRoot(r.id)}
            >
              {r.label}
            </button>
          ))}
        </span>
      )}
      {stack.length > 1 && (
        <button type="button" className="w-files-up" onClick={onUp}>
          ‹ up
        </button>
      )}
      <div className="w-files-path">
        {stack.length === 0 ? (
          <span className="w-files-crumb">{rootLabel}</span>
        ) : (
          stack.map((path, i) => (
            <span key={path} className="w-files-crumb-wrap">
              {i > 0 && (
                <span className="w-files-sep" aria-hidden="true">
                  /
                </span>
              )}
              <button
                type="button"
                className="w-files-crumb"
                aria-current={i === stack.length - 1 ? 'location' : undefined}
                onClick={() => onGo(i)}
              >
                {i === 0 ? rootLabel : lastSegment(path)}
              </button>
            </span>
          ))
        )}
      </div>
      {writable && onNewFile && (
        <button type="button" className="w-files-up" onClick={onNewFile}>
          + file
        </button>
      )}
      {writable && canMkdir && onNewFolder && (
        <button type="button" className="w-files-up" onClick={onNewFolder}>
          + folder
        </button>
      )}
      {writable && canDeleteCurrentFolder && onDeleteFolder && (
        <button type="button" className="w-files-up" onClick={onDeleteFolder}>
          delete folder
        </button>
      )}
      {fixture && <span className="w-files-source">fixture</span>}
    </nav>
  )
}

function sortEntries(entries: FileEntry[]): FileEntry[] {
  return [...entries].sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1
    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
  })
}

function lastSegment(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "couldn't read that folder."
}
