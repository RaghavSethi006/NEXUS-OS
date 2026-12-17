// Interactive behavior for the Nexus OS Product Showcase Website

const SHOWCASE_STAGES = [
  {
    id: 'paper-main',
    kicker: '01 · paper',
    shortName: 'Main Desktop',
    title: 'Warm Paper · Core Desktop',
    eyebrow: 'Desktop 1 · Warm Paper (#f5f4f0) · Ctrl+1',
    copy:
      'Eleven foundational widgets tiled on a 6x4 fixed grid with zero overlap: live vector Clock, Web Browser, persistent Notes, App Gallery, Pomodoro Timer, Window Manager, File Explorer, System Monitor, Calendar, Settings, and Terminal.',
    image: './assets/01-desktop-main-paper.png',
    alt: 'Nexus OS Warm Paper light desktop running 11 tiled applications cleanly',
    styleLabel: 'Warm Paper / Teal',
    surfaceTokens: ['#f5f4f0', '#fdfcfa', '#26261f', '#2f6b62'],
    commandHint: 'status / help / open notes',
  },
  {
    id: 'dark-workspace',
    kicker: '02 · night ink',
    shortName: 'Workspace Dark',
    title: 'Night Ink · Workspace Suite',
    eyebrow: 'Desktop 2 · Night Ink (#0f0f0e) · Ctrl+2',
    copy:
      'Dedicated workspace page in Night Ink theme showcasing Document Studio, threaded Mail client, 3D projection Globe, live Weather forecast, Devices smart-home & companion bridge, Notification Center, Clipboard Vault, Music synthesizer, and Calc.',
    image: './assets/02-desktop-workspace-dark.png',
    alt: 'Nexus OS Night Ink dark theme on Workspace virtual desktop with Documents, Mail, and 3D Globe',
    styleLabel: 'Night Ink / Soft Teal',
    surfaceTokens: ['#0f0f0e', '#181816', '#e8e6df', '#74b8ad'],
    commandHint: 'Mod+2 / switch theme dark',
  },
  {
    id: 'sage-agents',
    kicker: '03 · sage tint',
    shortName: 'Agents & Lab',
    title: 'Sage Tint · Agents, Policies & Memory',
    eyebrow: 'Desktop 3 · Sage Tint (#eef2ee) · Ctrl+3',
    copy:
      'Botanical sage-tinted third desktop built for multi-agent supervision: live Agent Roster (pause, resume, cancel, retry), Tool Permission policies (auto-approve vs human approval gate), M1-M5 Memory Vault, Search Results, Article Reader, Video Player, and Hand-Gesture Vision.',
    image: './assets/03-desktop-agents-sage.png',
    alt: 'Nexus OS Sage tint desktop displaying Agents Manager, Tool Permissions, Memory Vault, Search Results, Reader, Video, and Vision',
    styleLabel: 'Sage Botanical Tint',
    surfaceTokens: ['#eef2ee', '#fdfcfa', '#26261f', '#2f6b62'],
    commandHint: 'Mod+3 / pause agent / approve',
  },
  {
    id: 'warm-spotlight',
    kicker: '04 · spotlight',
    shortName: 'Spotlight Command',
    title: 'Warm Parchment · Frosted Spotlight Launcher',
    eyebrow: 'Natural-Language Palette · Ctrl+K',
    copy:
      'One frosted command sheet unifies deterministic app launching, grid preset resizing (1x1, 2x1, 2x2, full), voice requests, and backend agent intents behind a single keyboard chord.',
    image: './assets/04-spotlight-warm.png',
    alt: 'Nexus OS Spotlight launcher open over Warm Parchment desktop showing quick window controls',
    styleLabel: 'Warm Parchment / Frosted Glass',
    surfaceTokens: ['#f6efe4', '#fdfcfa', '#26261f', '#2f6b62'],
    commandHint: 'Ctrl+K -> type query -> Enter',
  },
  {
    id: 'dark-overview',
    kicker: '05 · overview',
    shortName: 'Workspace Overview',
    title: 'Night Ink · Multi-Desktop Overview Grid',
    eyebrow: 'Task View Modal · Ctrl+Shift+O',
    copy:
      'Inspect every open application across all virtual desktops side-by-side. Create new workspaces, rename pages, jump to any window, or transfer tiles between desktops in a single keystroke.',
    image: './assets/05-overview-dark.png',
    alt: 'Nexus OS dark mode multi-desktop overview listing all 27 windows across three desktops',
    styleLabel: 'Night Ink / Overview Scrim',
    surfaceTokens: ['#0f0f0e', '#1f1f1c', '#e8e6df', '#74b8ad'],
    commandHint: 'Ctrl+Shift+O / + new desktop',
  },
  {
    id: 'slate-documents',
    kicker: '06 · high contrast',
    shortName: 'Doc Studio HC',
    title: 'Slate High-Contrast · Fullscreen Document Studio',
    eyebrow: 'Fullscreen Productivity · Slate HC',
    copy:
      'Solid high-contrast borders with opaque surfaces for distraction-free authoring. Edit rich notes, multi-sheet spreadsheets, or presentation slides and export real binary PDF, DOCX, XLSX, PPTX, or Markdown files locally.',
    image: './assets/06-documents-slate-hc.png',
    alt: 'Nexus OS Document Studio open fullscreen in Slate high-contrast dark mode with binary export buttons',
    styleLabel: 'Slate Cobalt / High Contrast',
    surfaceTokens: ['#0d1015', '#181816', '#f9f8f4', '#74b8ad'],
    commandHint: 'export pdf / docx / xlsx / pptx',
  },
  {
    id: 'scratchpad-qs',
    kicker: '07 · chrome',
    shortName: 'Scratchpad & Ctl',
    title: 'Drop-Down Scratchpad & MenuBar Quick Settings',
    eyebrow: 'Overlays · Ctrl+\\ & Quick Settings',
    copy:
      'Drop a transient scratchpad console anywhere with Ctrl+\\ to jot snippets or dispatch direct agent runs, alongside MenuBar Quick Settings for Do Not Disturb, spoken replies, master volume, high contrast, and lock screen.',
    image: './assets/07-scratchpad-quicksettings.png',
    alt: 'Nexus OS drop-down Scratchpad console and MenuBar Quick Settings popover active on Night Ink desktop',
    styleLabel: 'Overlay Console + System Controls',
    surfaceTokens: ['#0f0f0e', '#181816', '#e8e6df', '#74b8ad'],
    commandHint: 'Ctrl+\\ / Quick Settings (ctl)',
  },
];

const APP_DIRECTORY = [
  { id: 'clock', glyph: '(:)', desk: 'Desktop 1 · Main', cat: 'core', role: 'Vector analog face and live local time synced on every minute tick.' },
  { id: 'terminal', glyph: '[>]', desk: 'Desktop 1 · Main', cat: 'core', role: 'Native command shell for opening apps, tidying grids, and querying engine status.' },
  { id: 'files', glyph: '[/]', desk: 'Desktop 1 · Main', cat: 'core', role: 'Dual-root explorer across Workspace artifacts and sample files with live previews.' },
  { id: 'notes', glyph: '[=]', desk: 'Desktop 1 · Main', cat: 'core', role: 'Multi-note markdown scratchpad with instant word count and local persistence.' },
  { id: 'calendar', glyph: '[|]', desk: 'Desktop 1 · Main', cat: 'core', role: 'Monthly grid with backend-synced scheduled events and due reminders.' },
  { id: 'timer', glyph: '[t]', desk: 'Desktop 1 · Main', cat: 'core', role: 'Quick focus countdown intervals (+1m, +5m, +15m) with dock minimize mode.' },
  { id: 'monitor', glyph: '[#]', desk: 'Desktop 1 · Main', cat: 'core', role: 'Live host CPU load, memory pressure, platform metrics, and ASCII bar meters.' },
  { id: 'windows', glyph: '[+]', desk: 'Desktop 1 · Main', cat: 'core', role: 'Direct window controller to resize, float, pin, fullscreen, or close tiles.' },
  { id: 'gallery', glyph: '[:]', desk: 'Desktop 1 · Main', cat: 'core', role: 'Full 27-app index showing open indicators and one-click multi-desktop seeding.' },
  { id: 'settings', glyph: '[*]', desk: 'Desktop 1 · Main', cat: 'core', role: 'Theme, surface tint, accessibility toggles, custom keybindings, and LLM provider routing.' },

  { id: 'documents', glyph: '[d]', desk: 'Desktop 2 · Workspace', cat: 'studio', role: 'Author prose, spreadsheets, and slide decks with real binary PDF/DOCX/XLSX/PPTX export.' },
  { id: 'mail', glyph: '[@m]', desk: 'Desktop 2 · Workspace', cat: 'studio', role: 'Local workspace inbox, search filter, composer, archive, and proactive briefings.' },
  { id: 'calc', glyph: '[±]', desk: 'Desktop 2 · Workspace', cat: 'studio', role: 'Responsive scientific keypad and inline expression evaluator.' },
  { id: 'clipboard', glyph: '[c]', desk: 'Desktop 2 · Workspace', cat: 'studio', role: 'Searchable clipboard snippet vault for instant reuse across widgets.' },
  { id: 'notifications', glyph: '[!]', desk: 'Desktop 2 · Workspace', cat: 'studio', role: 'Alert queue fed by proactive background scans, reminders, and approvals.' },

  { id: 'browser', glyph: '(~)', desk: 'Desktop 1 · Main', cat: 'knowledge', role: 'Web query bar that fetches search hits and routes articles directly into Reader or Results.' },
  { id: 'search-results', glyph: '[?]', desk: 'Desktop 3 · Agents & Lab', cat: 'knowledge', role: 'Structured web search cards and inline image previews routed from the engine.' },
  { id: 'reader', glyph: '[r]', desk: 'Desktop 3 · Agents & Lab', cat: 'knowledge', role: 'Clean distraction-free article, Markdown, and document reader with source citations.' },
  { id: 'globe', glyph: '[o]', desk: 'Desktop 2 · Workspace', cat: 'knowledge', role: 'Interactive vector Earth projection with city timezone lookup and weather hops.' },
  { id: 'weather', glyph: '[w]', desk: 'Desktop 2 · Workspace', cat: 'knowledge', role: 'Real-time temperature, humidity, wind, and condition reports via city resolution.' },

  { id: 'agents', glyph: '[@]', desk: 'Desktop 3 · Agents & Lab', cat: 'agents', role: 'Live supervisor and worker roster with pause, resume, cancel, and retry controls.' },
  { id: 'tools', glyph: '[%]', desk: 'Desktop 3 · Agents & Lab', cat: 'agents', role: 'Per-tool security policy matrix toggling auto-approve vs user confirmation gates.' },
  { id: 'memory', glyph: '[m]', desk: 'Desktop 3 · Agents & Lab', cat: 'agents', role: 'M1-M5 hierarchical memory inspector with proposals queue, identity fields, and export.' },

  { id: 'music', glyph: '[♪]', desk: 'Desktop 2 · Workspace', cat: 'media', role: 'Web Audio harmonic drone and focus synthesizer with live volume and meter output.' },
  { id: 'video', glyph: '(>)', desk: 'Desktop 3 · Agents & Lab', cat: 'media', role: 'Desktop video player supporting local fixtures and transport scrubbing.' },
  { id: 'vision', glyph: '[v]', desk: 'Desktop 3 · Agents & Lab', cat: 'media', role: 'Opt-in MediaPipe hand landmark recognizer mapped to workspace gestures.' },
  { id: 'devices', glyph: '[≈]', desk: 'Desktop 2 · Workspace', cat: 'media', role: 'Smart home lighting scene bridge and Nexus Connect mobile pairing flow.' },
];

(function initWebsite() {
  // Mobile menu drawer toggle
  const menuBtn = document.getElementById('mobile-menu-btn');
  const drawer = document.getElementById('mobile-drawer');
  if (menuBtn && drawer) {
    menuBtn.addEventListener('click', () => {
      const next = !drawer.classList.contains('is-open');
      drawer.classList.toggle('is-open', next);
      menuBtn.setAttribute('aria-expanded', String(next));
      drawer.setAttribute('aria-hidden', String(!next));
    });
    drawer.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => {
        drawer.classList.remove('is-open');
        menuBtn.setAttribute('aria-expanded', 'false');
        drawer.setAttribute('aria-hidden', 'true');
      });
    });
  }

  // Hero Walkthrough Reel (WebM Video vs Animated GIF + Play/Pause)
  const reelVideo = document.getElementById('reel-video');
  const reelGif = document.getElementById('reel-gif');
  const btnWebm = document.getElementById('btn-format-webm');
  const btnGif = document.getElementById('btn-format-gif');
  const btnPlay = document.getElementById('btn-play-toggle');
  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let mode = 'webm';
  if (prefersReduced && reelVideo) {
    reelVideo.pause();
    if (btnPlay) btnPlay.textContent = 'Play';
  }

  function setReelFormat(nextMode) {
    mode = nextMode;
    if (!reelVideo || !reelGif || !btnWebm || !btnGif) return;
    if (nextMode === 'webm') {
      reelVideo.hidden = false;
      reelGif.hidden = true;
      btnWebm.setAttribute('aria-pressed', 'true');
      btnGif.setAttribute('aria-pressed', 'false');
      if (btnPlay) btnPlay.hidden = false;
      if (!prefersReduced) void reelVideo.play().catch(() => {});
    } else {
      reelVideo.pause();
      reelVideo.hidden = true;
      reelGif.hidden = false;
      btnWebm.setAttribute('aria-pressed', 'false');
      btnGif.setAttribute('aria-pressed', 'true');
      if (btnPlay) btnPlay.hidden = true;
    }
  }

  if (btnWebm) btnWebm.addEventListener('click', () => setReelFormat('webm'));
  if (btnGif) btnGif.addEventListener('click', () => setReelFormat('gif'));
  if (btnPlay && reelVideo) {
    btnPlay.addEventListener('click', () => {
      if (reelVideo.paused) {
        void reelVideo.play().catch(() => {});
        btnPlay.textContent = 'Pause';
      } else {
        reelVideo.pause();
        btnPlay.textContent = 'Play';
      }
    });
  }

  // Interactive Stage & Style Gallery
  const tabsHost = document.getElementById('showcase-tabs');
  const stageImg = document.getElementById('stage-image');
  const stageEyebrow = document.getElementById('stage-eyebrow');
  const stageTitle = document.getElementById('stage-title');
  const stageCopy = document.getElementById('stage-copy');
  const stageStyleVal = document.getElementById('stage-style-val');
  const stageCmdVal = document.getElementById('stage-cmd-val');
  const stageSwatches = document.getElementById('stage-swatches');
  const prevBtn = document.getElementById('stage-prev');
  const nextBtn = document.getElementById('stage-next');
  const zoomBtn = document.getElementById('stage-zoom');
  const lightbox = document.getElementById('lightbox-dialog');
  const lightboxImg = document.getElementById('lightbox-img');
  const lightboxLabel = document.getElementById('lightbox-label');
  const lightboxClose = document.getElementById('lightbox-close');

  let activeIdx = 0;

  function renderShowcaseTabs() {
    if (!tabsHost) return;
    tabsHost.innerHTML = '';
    SHOWCASE_STAGES.forEach((item, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'stage-tab';
      btn.role = 'tab';
      btn.id = `stage-tab-${item.id}`;
      btn.setAttribute('aria-selected', String(idx === activeIdx));
      btn.innerHTML = `
        <span class="stage-thumb-wrap">
          <img src="${item.image}" alt="" loading="lazy" />
        </span>
        <span class="stage-tab-meta">
          <span class="stage-tab-kicker">${item.kicker}</span>
          <span class="stage-tab-name">${item.shortName}</span>
        </span>
      `;
      btn.addEventListener('click', () => selectStage(idx));
      tabsHost.appendChild(btn);
    });
  }

  function selectStage(idx) {
    activeIdx = (idx + SHOWCASE_STAGES.length) % SHOWCASE_STAGES.length;
    const item = SHOWCASE_STAGES[activeIdx];
    if (tabsHost) {
      tabsHost.querySelectorAll('.stage-tab').forEach((el, i) => {
        el.setAttribute('aria-selected', String(i === activeIdx));
      });
    }
    if (stageImg) {
      stageImg.src = item.image;
      stageImg.alt = item.alt;
    }
    if (stageEyebrow) stageEyebrow.textContent = item.eyebrow;
    if (stageTitle) stageTitle.textContent = item.title;
    if (stageCopy) stageCopy.textContent = item.copy;
    if (stageStyleVal) stageStyleVal.textContent = item.styleLabel;
    if (stageCmdVal) stageCmdVal.textContent = item.commandHint;
    if (stageSwatches) {
      stageSwatches.innerHTML = '';
      item.surfaceTokens.forEach((hex) => {
        const chip = document.createElement('span');
        chip.className = 'swatch';
        chip.style.backgroundColor = hex;
        chip.title = hex;
        stageSwatches.appendChild(chip);
      });
    }
  }

  if (prevBtn) prevBtn.addEventListener('click', () => selectStage(activeIdx - 1));
  if (nextBtn) nextBtn.addEventListener('click', () => selectStage(activeIdx + 1));
  if (tabsHost) {
    tabsHost.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        selectStage(activeIdx + 1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        selectStage(activeIdx - 1);
      }
    });
  }

  if (zoomBtn && lightbox && lightboxImg && lightboxLabel) {
    zoomBtn.addEventListener('click', () => {
      const current = SHOWCASE_STAGES[activeIdx];
      lightboxImg.src = current.image;
      lightboxImg.alt = current.alt;
      lightboxLabel.textContent = `${current.title} · ${current.eyebrow}`;
      if (typeof lightbox.showModal === 'function') {
        lightbox.showModal();
      }
    });
  }

  if (lightbox && lightboxClose) {
    lightboxClose.addEventListener('click', () => lightbox.close());
    lightbox.addEventListener('click', (e) => {
      if (e.target === lightbox) lightbox.close();
    });
  }

  renderShowcaseTabs();
  selectStage(0);

  // Filterable 27-App Directory
  const catButtons = document.querySelectorAll('[data-app-cat]');
  const appsGrid = document.getElementById('apps-grid');
  const appsCount = document.getElementById('apps-count');

  function renderApps(category) {
    if (!appsGrid) return;
    const filtered = category === 'all'
      ? APP_DIRECTORY
      : APP_DIRECTORY.filter((a) => a.cat === category);
    if (appsCount) {
      appsCount.textContent = `Showing ${filtered.length} of ${APP_DIRECTORY.length}`;
    }
    appsGrid.innerHTML = '';
    filtered.forEach((app) => {
      const card = document.createElement('article');
      card.className = 'app-item';
      card.innerHTML = `
        <div class="app-item-head">
          <span class="app-glyph" aria-hidden="true">${app.glyph}</span>
          <span class="app-desk-tag">${app.desk}</span>
        </div>
        <h3 class="app-name">${app.id.replace('-', ' ')}</h3>
        <p class="app-role">${app.role}</p>
      `;
      appsGrid.appendChild(card);
    });
  }

  catButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const cat = btn.getAttribute('data-app-cat') || 'all';
      catButtons.forEach((b) => b.setAttribute('aria-selected', String(b === btn)));
      renderApps(cat);
    });
  });

  renderApps('all');
})();
