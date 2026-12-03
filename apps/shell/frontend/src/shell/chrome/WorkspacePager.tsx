import { useDesktopPages } from '@/ui'

interface WorkspacePagerProps {
  overviewOpen: boolean
  onToggleOverview: () => void
}

/** Quiet desktop switcher in the menu bar: click to switch, `+` to add, `⊞` for overview. */
export function WorkspacePager({ overviewOpen, onToggleOverview }: WorkspacePagerProps) {
  const { pages, switchPage, createPage } = useDesktopPages()

  return (
    <nav className="nx-pager" aria-label="virtual desktops">
      {pages.map((page, i) => (
        <button
          key={page.id}
          type="button"
          className="nx-pager-tab nx-press"
          data-active={page.active || undefined}
          onClick={() => switchPage(page.id)}
          title={`${page.name} (${page.windowCount} windows)`}
          aria-current={page.active ? 'page' : undefined}
        >
          <span className="nx-pager-index">{i + 1}</span>
          <span className="nx-pager-name">{page.name}</span>
        </button>
      ))}
      <button
        type="button"
        className="nx-pager-ctl nx-press"
        onClick={() => createPage(`Desktop ${pages.length + 1}`)}
        aria-label="new desktop"
        title="new desktop"
      >
        +
      </button>
      <button
        type="button"
        className="nx-pager-ctl nx-press"
        data-active={overviewOpen || undefined}
        onClick={onToggleOverview}
        aria-label="overview"
        aria-expanded={overviewOpen}
        title="task overview"
      >
        [::]
      </button>
    </nav>
  )
}
