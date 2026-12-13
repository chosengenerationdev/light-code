import { App, applyAccent, StrategyEditor } from '@light-code/ui'
import { AppInbox } from './appInbox.js'
import { openCodeSuggestions } from './openCodeSuggestions.js'
import { createRoot } from 'react-dom/client'
import { HttpTransport, type StatusLevel } from './transport.js'

const rootElement = document.getElementById('root')
if (rootElement === null) throw new Error('Light Code: no #root element to mount into.')

const status = document.getElementById('status')
const setStatus = (text: string, level: StatusLevel = 'error'): void => {
  if (status === null) return
  /*
   * Hidden when all is well: a permanent banner reading "connected" is noise.
   *
   * The level decides the colour, rather than the text being compared to a magic string. It used
   * to be `text === 'connected'`, with one error style for everything else — so the polling
   * fallback, which is a *working* state, announced itself in red and was reported as a fault.
   * Degraded and broken must not look the same.
   */
  status.textContent = level === 'ok' ? '' : text
  status.style.display = level === 'ok' ? 'none' : 'block'
  status.className = level
}

/*
 * The theme is applied here, from the settings message, before React renders anything it can.
 *
 * `prefers-color-scheme` follows the *browser's* appearance setting rather than the operating
 * system's, so a corporate Edge pinned to light shows a light UI on a dark Windows with no way
 * to change it. An explicit choice overrides that; "system" removes the attribute and hands the
 * decision back to the browser.
 *
 * Mirrored into localStorage so a reload paints correctly on the first frame instead of
 * flashing light while the socket connects — the flash is small and it looks like a bug.
 */
/*
 * The editor's theme, when the page sits inside one that says (the JetBrains plugin calls
 * `__lightCodeIdeTheme` at load and on every theme change). "System" then means the IDE's theme:
 * JCEF's own `prefers-color-scheme` stays light under a dark PyCharm, which was reported as the
 * panel ignoring dark mode. An explicit Light or Dark in Appearance still wins.
 */
let ideTheme: 'light' | 'dark' | undefined
let chosenTheme: string | undefined
;(window as unknown as { __lightCodeIdeTheme?: (theme: string) => void }).__lightCodeIdeTheme = (theme: string): void => {
  ideTheme = theme === 'dark' ? 'dark' : theme === 'light' ? 'light' : undefined
  applyTheme(chosenTheme)
}

const applyTheme = (theme: string | undefined): void => {
  chosenTheme = theme
  const root = document.documentElement
  if (theme !== 'light' && theme !== 'dark' && ideTheme !== undefined) {
    root.dataset.theme = ideTheme
    try {
      localStorage.removeItem('lightcode.theme')
    } catch {
      /* as below */
    }
  } else if (theme === 'light' || theme === 'dark') {
    root.dataset.theme = theme
    try {
      localStorage.setItem('lightcode.theme', theme)
    } catch {
      // A browser with storage blocked still themes correctly, one frame later.
    }
  } else {
    delete root.dataset.theme
    try {
      localStorage.removeItem('lightcode.theme')
    } catch {
      /* as above */
    }
  }
}

try {
  applyTheme(localStorage.getItem('lightcode.theme') ?? undefined)
} catch {
  // Private windows and locked-down policies both throw here. Not a reason to fail to start.
}

/**
 * Takes the starting screen down once the panel has everything it is built from.
 *
 * ## Why more than one reply
 *
 * It waited for `settings` alone, and was reported gone while the saved providers still were not
 * there — which is the exact thing it was added to prevent. `settings` carries the theme, the mode
 * and the approvals; the provider list is a *separate* reply, and the chat header cannot render a
 * model selector without it. Showing the chat between the two is showing an unfinished panel, so
 * both are waited for.
 *
 * Named rather than counted, so adding a third is a deliberate line here rather than a number
 * somebody has to work out the meaning of.
 *
 * ## Why it always comes down anyway
 *
 * A starting screen that can stick makes the product unreachable, which is worse than one that
 * lifts early: at least then you can see the panel and whatever the banner says about why it is
 * empty. So the timer stays, and it is the backstop for a reply that never arrives at all.
 */
const booting = document.getElementById('booting')
const bootingDetail = document.getElementById('booting-detail')
const finishBooting = (): void => booting?.classList.add('done')
const BOOTING_GIVE_UP_MS = 10_000
const bootingTimer = setTimeout(finishBooting, BOOTING_GIVE_UP_MS)

/** Every reply the panel needs before it is worth showing. Emptied as each arrives. */
const awaiting = new Set(['settings', 'profiles'])

const transport = new HttpTransport((text, level) => {
  setStatus(text, level)
  // The banner is the honest detail line while starting: it is already saying what is happening.
  if (bootingDetail !== null && level !== 'ok') bootingDetail.textContent = text
})
/**
 * Tells Light Code Fire Code, when this page is one of its panes, what the agent is doing.
 *
 * Fire Code shows a dot per codebase — working, waiting for you, finished — and only puts an idle
 * codebase to sleep. It cannot see inside the frame, so the page says. Only a state word crosses -
 * never conversation text, never a path - except the one text Fire Code asks for: a commit message
 * for its commit dialog, which the person reads and edits there. Sent to the embedding origin alone, which the CSP's `frame-ancestors`
 * has already restricted to what the operator allowed.
 */
const embedder = ((): string | undefined => {
  if (window.parent === window) return undefined
  const ancestors = (window.location as Location & { ancestorOrigins?: DOMStringList }).ancestorOrigins
  return ancestors !== undefined && ancestors.length > 0 ? ancestors[0] : undefined
})()
let agentState: 'idle' | 'busy' | 'attention' = 'idle'
/** What a waiting chat waits for - one fixed word, never text: approval, form or question. */
let waitingFor: 'approval' | 'form' | 'question' | undefined
const reportState = (next: typeof agentState, finished = false, reason?: 'approval' | 'form' | 'question'): void => {
  if (embedder === undefined || (next === agentState && !finished && reason === waitingFor)) return
  agentState = next
  waitingFor = next === 'attention' ? reason : undefined
  window.parent.postMessage({ source: 'light-code', state: next, finished, ...(waitingFor !== undefined ? { reason: waitingFor } : {}) }, embedder)
}
/*
 * Fire Code's own shortcuts, passed up. Keystrokes in a frame never reach the page around it, and focus
 * is almost always here, in the composer — so without this Ctrl+B and Ctrl+K would work only after
 * clicking the sidebar. Only these combinations, which the chat itself does not use. Ctrl+T and
 * Ctrl+W open and close a chat tab.
 */
if (embedder !== undefined) {
  window.addEventListener(
    'keydown',
    (event) => {
      if (!event.ctrlKey || event.altKey || event.metaKey) return
      const key = event.key.toLowerCase()
      const shortcut =
        key === 'b' || key === 'k' || key === 'n' || key === 't' || key === 'w' || key === 'm' || key === ',' || /^[1-9]$/.test(key) || key === 'tab'
          ? `${event.shiftKey ? 'shift+' : ''}${key}`
          : undefined
      if (shortcut === undefined) return
      event.preventDefault()
      window.parent.postMessage({ source: 'light-code', shortcut }, embedder)
    },
    true,
  )
}

/*
 * Fire Code's theme and accent colour, which every pane follows while it runs there.
 *
 * Applied by rewriting the `settings` message on its way in rather than by saving anything: the
 * config may be linked to the VS Code extension's, and a window's appearance has no business
 * changing that file. The panel is told who sets them (`appearanceFrom`) so it names Fire Code instead
 * of offering a picker whose choice would be overridden. Role colours are left alone.
 */
let sunAppearance: { theme: 'system' | 'light' | 'dark'; accent: string; own: boolean; font: { family?: string; codeFamily?: string; size?: number } } | undefined
let lastSettings: unknown
if (embedder !== undefined) {
  transport.setIncomingFilter((message) => {
    const incoming = message as { type?: string } | null
    if (incoming?.type !== 'settings') return message
    lastSettings = message
    if (sunAppearance === undefined) return { ...incoming, savesFiles: true }
    return {
      ...incoming,
      choosesTheme: false,
      // Fire Code opens a Windows Save dialog for the panel's Save buttons (below), so it can save files.
      savesFiles: true,
      theme: sunAppearance.theme,
      accentColor: sunAppearance.accent,
      appearanceFrom: 'Fire Code',
      accentInherited: !sunAppearance.own,
      // Fire Code's fonts, for every chat - not this codebase's config, which may be the VS Code extension's.
      font: sunAppearance.font,
    }
  })
  /*
   * An accent picked in this panel is this codebase's own, and Fire Code keeps it - not the config file,
   * which may be the VS Code extension's and would then change VS Code's accent too.
   */
  transport.setOutgoingFilter((message) => {
    const outgoing = message as { type?: string; value?: unknown } | null
    if (outgoing?.type === 'setAccentColor' && typeof outgoing.value === 'string') {
      window.parent.postMessage({ source: 'light-code', accent: outgoing.value }, embedder)
      return true
    }
    /*
     * Fonts are Fire Code's, for every chat (asked for: "if this setup is done for one chat, it should be reflecting in
     * all the chats"), and like the accent never written to the config, which may be the VS Code extension's.
     */
    if (outgoing?.type === 'setFont') {
      const font = message as { family?: unknown; codeFamily?: unknown; size?: unknown }
      window.parent.postMessage(
        {
          source: 'light-code',
          font: {
            ...('family' in font ? { family: font.family } : {}),
            ...('codeFamily' in font ? { codeFamily: font.codeFamily } : {}),
            ...('size' in font ? { size: font.size } : {}),
          },
        },
        embedder,
      )
      return true
    }
    if (outgoing?.type === 'inheritAccentColor') {
      window.parent.postMessage({ source: 'light-code', accent: null }, embedder)
      return true
    }
    /*
     * Browse. This host has no dialog of its own (a server cannot open one on your screen), so every
     * Browse button did nothing in Fire Code. Fire Code can: the request goes to it, and the chosen
     * path comes back below exactly as the host would have sent it.
     */
    /*
     * Save a file the panel made (a diagram). A download link does nothing in Fire Code's window, so
     * Fire Code opens a Windows Save dialog and writes it; the answer comes back below as `fileSaved`.
     */
    if (outgoing?.type === 'saveFile') {
      const request = message as { requestId?: unknown; name?: unknown; base64?: unknown }
      window.parent.postMessage({ source: 'light-code', save: { requestId: request.requestId, name: request.name, base64: request.base64 } }, embedder)
      return true
    }
    if (outgoing?.type === 'browseForPath') {
      const request = message as { purpose?: unknown; kind?: unknown; extensions?: unknown }
      window.parent.postMessage({ source: 'light-code', pick: { purpose: request.purpose, kind: request.kind, extensions: request.extensions } }, embedder)
      return true
    }
    return false
  })
  window.addEventListener('message', (event) => {
    if (event.origin !== embedder || event.source !== window.parent) return
    const data = event.data as {
      source?: string
      ask?: unknown
      op?: unknown
      message?: unknown
      text?: unknown
      id?: unknown
      kind?: unknown
      query?: unknown
      strategy?: unknown
      picks?: unknown
      image?: unknown
      mediaType?: unknown
      web?: { id?: unknown; model?: unknown } | null
      appearance?: { theme?: unknown; accent?: unknown; own?: unknown; font?: unknown; palette?: unknown }
      picked?: { purpose?: unknown; path?: unknown }
      saved?: { requestId?: unknown; path?: unknown; error?: unknown }
    } | null
    if (data?.source !== 'sun') return
    if (data.saved !== undefined && typeof data.saved.requestId === 'string') {
      transport.redeliver({
        type: 'fileSaved',
        requestId: data.saved.requestId,
        ...(typeof data.saved.path === 'string' ? { path: data.saved.path } : {}),
        ...(typeof data.saved.error === 'string' ? { error: data.saved.error } : {}),
      })
      return
    }
    if (data.picked !== undefined && typeof data.picked.purpose === 'string' && typeof data.picked.path === 'string') {
      transport.redeliver({ type: 'pathPicked', purpose: data.picked.purpose, path: data.picked.path })
      return
    }
    /*
     * Fire Code's + : the tab being left is asked for the strategy it uses, and the new tab is handed it once its page is
     * up (asked for: "clicking + didnt carry the selected strategy"). Each tab is its own agent, so the strategy travels
     * through the window rather than through a file.
     */
    if (data.ask === 'shareStrategy') {
      const off = transport.onMessage((message) => {
        const incoming = message as { type?: string; active?: unknown; skillToolPicks?: unknown }
        if (incoming.type !== 'strategies') return
        off()
        window.parent.postMessage({ source: 'light-code', carryStrategy: incoming.active ?? null, carryPicks: incoming.skillToolPicks ?? null }, embedder)
      })
      transport.post({ type: 'requestStrategies' })
      return
    }
    // The agentic workspace's settings: "New strategy" opens the Strategy window in this (the master) chat.
    if (data.ask === 'openStrategy') {
      transport.redeliver({ type: 'showStrategyEditor' })
      return
    }
    if (data.ask === 'useStrategy') {
      if (data.strategy !== null && typeof data.strategy === 'object') transport.post({ type: 'useStrategy', strategy: data.strategy })
      // The decision model's skill-and-tool picks, if the chat it came from had them on.
      if (data.picks === 'skills' || data.picks === 'tools' || data.picks === 'both') transport.post({ type: 'setChatSkillToolPicks', value: data.picks })
      return
    }
    /*
     * Fire Open Code: a picture pasted into OpenCode's terminal. This chat's host saves it and says what to paste into
     * OpenCode - its path, which OpenCode attaches when its model can see pictures, or a line naming the file for
     * `look_at_image` when it cannot (the vision model reads it). The answer goes back to the window to paste.
     */
    if (data.ask === 'opencodePasteImage' && typeof data.image === 'string' && typeof data.mediaType === 'string') {
      // Given to OpenCode's web page rather than its terminal: with the model that page shows.
      const web = typeof data.web?.id === 'string' ? { id: data.web.id, ...(typeof data.web.model === 'string' ? { model: data.web.model.slice(0, 200) } : {}) } : undefined
      const requestId = `paste-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
      const off = transport.onMessage((message) => {
        const incoming = message as { type?: string; requestId?: unknown; text?: unknown; error?: unknown; native?: unknown }
        if (incoming.type !== 'opencodePastedImage' || incoming.requestId !== requestId) return
        off()
        window.parent.postMessage(
          { source: 'light-code', opencodePaste: typeof incoming.text === 'string' ? incoming.text : '', opencodePasteError: typeof incoming.error === 'string' ? incoming.error : undefined, ...(web === undefined ? {} : { opencodePasteFor: web.id, native: incoming.native === true }) },
          embedder,
        )
      })
      transport.post({ type: 'opencodePasteImage', requestId, data: data.image, mediaType: data.mediaType, ...(web === undefined ? {} : { web: { ...(web.model === undefined ? {} : { model: web.model }) } }) })
      return
    }
    /*
     * Fire Open Code: `#` or `@` typed in OpenCode's web page. The same lists this page's own message box uses: the
     * specialists set up, or the other codebases and the files in one. This codebase's own files are left out -
     * OpenCode lists those itself.
     */
    if (data.ask === 'opencodeSuggest' && typeof data.id === 'string' && typeof data.query === 'string' && (data.kind === '#' || data.kind === '@')) {
      const { id, kind, query } = data as unknown as { id: string; kind: '#' | '@'; query: string }
      const off = transport.onMessage((message) => {
        const items = openCodeSuggestions(message as Parameters<typeof openCodeSuggestions>[0], kind, query)
        if (items === undefined) return
        off()
        clearTimeout(giveUp)
        window.parent.postMessage({ source: 'light-code', opencodeSuggestions: { id, items } }, embedder)
      })
      const giveUp = setTimeout(off, 20_000)
      transport.post(kind === '#' ? { type: 'requestAgents' } : { type: 'requestMentionCandidates', query })
      return
    }
    /*
     * Fire Open Code's buttons over OpenCode: a new conversation for this chat, a handoff into one, and the Strategy
     * window (a window of its own, which the host asks Fire Code to open).
     */
    // Fire Open Code's Files button: the Files list, in this page (App.tsx `lc-show-files`).
    if (data.ask === 'showFiles') {
      window.dispatchEvent(new CustomEvent('lc-show-files'))
      return
    }
    if (data.ask === 'openCodeNewSession' || data.ask === 'openCodeHandoff' || data.ask === 'cancelHandoff' || data.ask === 'openStrategyWindow') {
      transport.post({ type: data.ask })
      return
    }
    // Fire Code's commit dialog asks this codebase's agent for a message; the answer goes back below.
    if (data.ask === 'commitMessage') {
      transport.post({ type: 'suggestCommitMessage' })
      return
    }
    // Fire Code's "Start a chat" from a monitoring alert: the alert's context, put in the box to send. Read in both
    // shapes: Fire Code before 0.75.0 sent it nested (`ask: { ask: 'prefill', text }`), which matched nothing here.
    const nested = typeof data.ask === 'object' && data.ask !== null ? (data.ask as { ask?: unknown; text?: unknown }) : undefined
    const prefill = data.ask === 'prefill' ? data.text : nested?.ask === 'prefill' ? nested.text : undefined
    if (typeof prefill === 'string') {
      deliverToApp({ type: 'prefillComposer', text: prefill.slice(0, 20_000) })
      return
    }
    // Fire Code's instructions dialog: the standing instructions are a skill only this host can find.
    if (data.ask === 'openStandingSkill') {
      transport.post({ type: 'openStandingSkill' })
      return
    }
    // Fire Code's git buttons for a JupyterHub codebase: git runs on the hub, through this host.
    if (data.ask === 'hubGit' && (data.op === 'status' || data.op === 'commit' || data.op === 'pull')) {
      transport.post({
        type: 'hubGit',
        op: data.op,
        ...(typeof data.message === 'string' ? { message: data.message.slice(0, 5000) } : {}),
      })
      return
    }
    if (data.appearance === undefined) return
    const { theme, accent } = data.appearance
    if ((theme !== 'system' && theme !== 'light' && theme !== 'dark') || typeof accent !== 'string') return
    if (!/^#[0-9a-f]{6}$/i.test(accent)) return
    const rawFont = (data.appearance.font ?? {}) as { family?: unknown; codeFamily?: unknown; size?: unknown }
    const font = {
      ...(typeof rawFont.family === 'string' && rawFont.family !== '' ? { family: rawFont.family.slice(0, 100) } : {}),
      ...(typeof rawFont.codeFamily === 'string' && rawFont.codeFamily !== '' ? { codeFamily: rawFont.codeFamily.slice(0, 100) } : {}),
      ...(typeof rawFont.size === 'number' && rawFont.size >= 9 && rawFont.size <= 24 ? { size: rawFont.size } : {}),
    }
    sunAppearance = { theme, accent, own: data.appearance.own === true, font }
    // Fire Open Code's panel: OpenCode's greys in dark (client.css `[data-palette='opencode']`).
    if (data.appearance.palette === 'opencode' || data.appearance.palette === 'opencode1') document.documentElement.dataset.palette = data.appearance.palette
    else delete document.documentElement.dataset.palette
    applyTheme(theme)
    if (lastSettings !== undefined) transport.redeliver(lastSettings)
  })
  // Asks for the appearance at once, so it is in hand before the first settings reply arrives.
  // A flow chart needs room: while the Strategy window is open, Fire Code gives this page the whole window.
  // Fire Open Code: a file mentioned from the Files list goes into OpenCode's own box, not this page's.
  window.addEventListener('lc-opencode-mention', (event) => {
    const path = (event as CustomEvent<unknown>).detail
    if (typeof path === 'string' && path.length > 0 && path.length < 4000 && embedder !== undefined) {
      window.parent.postMessage({ source: 'light-code', opencodeMention: path }, embedder)
    }
  })
  window.addEventListener('lc-strategy-window', (event) => {
    window.parent.postMessage({ source: 'light-code', strategyWindow: (event as CustomEvent<boolean>).detail === true }, embedder)
  })
  window.parent.postMessage({ source: 'light-code', ready: true }, embedder)
}

/**
 * Fire Open Code's Strategy window: this page opened on its own, in a window Fire Code made for it (`?view=strategy`),
 * drawn in the window's mode and accent, which Fire Code puts in the address. Its Close and "Ask the agent why" go to
 * Fire Code through the window's own channel (wry's `ipc`), which closes it or puts the question in OpenCode's box.
 */
const strategyView = window.parent === window && new URLSearchParams(window.location.search).get('view') === 'strategy'
function windowIpc(text: string): void {
  ;(window as unknown as { ipc?: { postMessage(message: string): void } }).ipc?.postMessage(text)
}
if (strategyView) {
  const asked = new URLSearchParams(window.location.search)
  const scheme = asked.get('scheme')
  if (scheme === 'light' || scheme === 'dark') applyTheme(scheme)
  if (asked.get('palette') === 'opencode') document.documentElement.dataset.palette = 'opencode'
  const accent = asked.get('accent')
  if (accent !== null && /^#[0-9a-f]{6}$/i.test(accent)) applyAccent(accent)
  document.title = 'Strategy'
}

/** Messages for the chat app that arrive before it is listening - see `appInbox.ts`. */
const appInbox = new AppInbox(transport)
function deliverToApp(message: unknown): void {
  appInbox.deliver(message)
}

const BUSY_MESSAGES = new Set(['textChunk', 'reasoningChunk', 'toolCall', 'toolResult', 'chart', 'diagram'])

transport.onMessage((message) => {
  const incoming = message as { type?: string; theme?: string }
  // A commit message the agent wrote, for Fire Code's commit dialog - text the person asked for and
  // will read before committing, sent only to the embedding window.
  if (incoming.type === 'commitMessageSuggestion' && embedder !== undefined) {
    const answer = message as { text?: string; error?: string }
    window.parent.postMessage({ source: 'light-code', commitMessage: answer.text ?? null, ...(answer.error !== undefined ? { error: answer.error } : {}) }, embedder)
  }
  // Git on the hub, for Fire Code's sidebar and commit dialog - counts and a sentence, to the embedder only.
  if (incoming.type === 'hubGitResult' && embedder !== undefined) {
    const result = message as { op: string; ok: boolean; text: string; counts?: unknown }
    window.parent.postMessage({ source: 'light-code', hubGit: { op: result.op, ok: result.ok, text: result.text, counts: result.counts ?? null } }, embedder)
  }
  // Fire Open Code: the Anti Hallucinator said something. Only that it did - the text stays in this page's panel.
  if (incoming.type === 'observerNote' && embedder !== undefined) window.parent.postMessage({ source: 'light-code', observerNote: true }, embedder)
  // Fire Open Code: a handoff's progress, shown on the tab over OpenCode - the panel need not be open to see it.
  if (incoming.type === 'handoffProgress' && embedder !== undefined) {
    const progress = message as { phase: string; written?: number; message?: string }
    window.parent.postMessage({ source: 'light-code', handoff: { phase: progress.phase, written: progress.written ?? 0, message: progress.message ?? '' } }, embedder)
  }
  if (incoming.type !== undefined) {
    if (BUSY_MESSAGES.has(incoming.type)) reportState('busy')
    else if (incoming.type === 'approvalRequest') reportState('attention', false, 'approval')
    else if (incoming.type === 'formRequest') reportState('attention', false, 'form')
    // A turn that ended by asking you something is waiting for your answer, not finished.
    else if (incoming.type === 'done' && (message as { awaitingAnswer?: boolean }).awaitingAnswer === true)
      reportState('attention', true, 'question')
    else if (incoming.type === 'done' || incoming.type === 'error') reportState('idle', agentState !== 'idle')
    // Fire Open Code: the agent is OpenCode, whose session the host follows. Its reply is this chat being busy -
    // which is what Fire Code's badges, notifications and the agentic queue's "is the master chat free" read.
    else if (incoming.type === 'openCode') {
      const status = (message as { session?: { status?: string } }).session?.status
      if (status === 'busy' || status === 'retry') reportState('busy')
      else if (status === 'idle' && agentState === 'busy') reportState('idle', true)
    }
  }
  // The Strategy window keeps the mode Fire Code gave it, not this codebase's saved one.
  if (incoming.type === 'settings' && !strategyView) applyTheme(incoming.theme)
  if (incoming.type === undefined || !awaiting.delete(incoming.type)) return

  if (bootingDetail !== null && awaiting.size > 0) {
    // Says what is still outstanding rather than sitting on one sentence for the whole wait.
    bootingDetail.textContent = `waiting for ${[...awaiting].join(', ')}`
  }
  if (awaiting.size === 0) {
    clearTimeout(bootingTimer)
    finishBooting()
  }
})

/*
 * A fresh launch link for a page already open differs only after the `#`, and changing only that part
 * of an address does not reload a page - so a page stuck on "that link has already been used" stayed
 * stuck when its fresh link arrived. It reloads itself instead, and the reload reads the new link.
 */
window.addEventListener('hashchange', () => {
  if (new URLSearchParams(window.location.hash.slice(1)).has('t')) window.location.reload()
})

transport
  .connect()
  .then(() => {
    // Fire Code: this page has its session, so a fresh link need not reload it.
    if (embedder !== undefined) window.parent.postMessage({ source: 'light-code', connected: true }, embedder)
    appInbox.openWhenListening()
    if (strategyView) {
      // Fire Open Code's Strategy window: the chart alone, on this chat's session, beside the chat page.
      clearTimeout(bootingTimer)
      finishBooting()
      createRoot(rootElement).render(
        <StrategyEditor
          transport={transport}
          standalone
          onClose={() => windowIpc('close')}
          onAsk={(text) => windowIpc(JSON.stringify({ ask: text.slice(0, 20_000) }))}
        />,
      )
      return
    }
    createRoot(rootElement).render(<App transport={transport} />)
  })
  .catch((error: unknown) => {
    // Nothing further is coming, so the screen must not sit there: show the panel and the reason.
    clearTimeout(bootingTimer)
    finishBooting()
    setStatus(error instanceof Error ? error.message : String(error), 'error')
  })
