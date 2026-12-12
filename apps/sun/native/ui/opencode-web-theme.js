/*
 * Fire Open Code: OpenCode's web page in a tab takes the window's light/dark mode and accent. Run by WebView2 in every
 * frame as it is created (main.rs, Fire Open Code only), it does nothing unless this is a frame on 127.0.0.1 that
 * opencode.js named `fire-open-code-theme:{...}` - the tab's OpenCode web page and nothing else. It writes the mode
 * into the page's own settings before the page reads them, colours its accent, and follows later changes the window
 * posts (only from the window's own origin). It also fits the page to a tab (no title bar, no margins, no second name),
 * keeps Enter sending the message, mutes its sounds when asked, and hands the page's own preferences to the window:
 * each tab's server has a new address at every start, and a page's storage belongs to its address, so without that
 * every preference chosen in OpenCode's settings was forgotten.
 */
;(function () {
  var TAG = 'fire-open-code-theme:'
  var WINDOW_ORIGIN = 'http://sun.localhost'
  try {
    if (window.top === window || location.hostname !== '127.0.0.1') return
    if (typeof window.name !== 'string' || window.name.indexOf(TAG) !== 0) return
  } catch {
    return
  }

  var hex = function (value) {
    return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
  }
  var mix = function (value, toWhite, amount) {
    var t = toWhite ? 255 : 0
    var out = '#'
    for (var i = 1; i < 7; i += 2) {
      var c = parseInt(value.slice(i, i + 2), 16)
      out += ('0' + Math.round(c + (t - c) * amount).toString(16)).slice(-2)
    }
    return out
  }

  /*
   * The accent goes on the root element itself, marked important: an inline important value outranks the theme the
   * page applies. The page rewrites that element's style after it starts (its fonts), so it is put back whenever the
   * style changes - only when a value differs, so this never loops.
   */
  var current = null
  var muted = false
  function paint() {
    if (current === null) return
    var root = document.documentElement
    for (var name in current) {
      if (root.style.getPropertyValue(name) !== current[name] || root.style.getPropertyPriority(name) !== 'important') {
        root.style.setProperty(name, current[name], 'important')
      }
    }
  }
  try {
    new MutationObserver(paint).observe(document.documentElement, { attributes: true, attributeFilter: ['style'] })
  } catch {
    /* no observer: the accent holds until the page rewrites the style */
  }
  /*
   * No conversation tabs inside the page: each Fire Open Code chat tab is one OpenCode conversation, so OpenCode's own
   * title bar (Home, Search sessions, Automations, its conversation tabs, New session) would switch the conversation out
   * from under the chat. Nor the folder and conversation name above the messages - the window already names both - nor
   * the margins that made the page a card with a gap around it. A constructed stylesheet, which the page's start-up
   * does not replace as it does its head.
   */
  try {
    var sheet = new CSSStyleSheet()
    sheet.replaceSync(
      'header[data-slot="titlebar-v2"]{display:none !important}' +
        ':root{--shell-top-inset:0px;--shell-inline-inset:0px;--shell-bottom-inset:0px}' +
        '[style*="--shell-top-inset"]{--shell-top-inset:0px !important}' +
        '#root{padding:0 !important}' +
        '[data-slot="session-chat-panel"]>div{border-radius:0 !important;box-shadow:none !important}' +
        '[data-session-title] .session-header-location,[data-session-title] h1,[data-session-title] .session-header-title-measure{display:none !important}' +
        '[data-session-title]>div{background:transparent !important;pointer-events:none !important}' +
        '[data-session-title] button{pointer-events:auto}' +
        // Its icons stop short of the window's buttons, which lie over the top right corner.
        ':root,[style*="--session-header-inset-end"]{--session-header-inset-end:214px !important}' +
        // The whole width of the tab, not a column in the middle; "Focused" in OpenCode's settings still narrows it.
        ':root:not([data-timeline-width="focused"]){--container-session:none !important}' +
        // Names, paths and values stand out as in Fire Code: tinted in the accent. With them, its lines on quotes and tables.
        '[data-component="markdown"] :not(pre)>code{background:color-mix(in srgb,var(--v2-background-bg-accent) 14%,transparent) !important;border-radius:4px;padding:1px 4px !important;-webkit-box-decoration-break:clone;box-decoration-break:clone}' +
        '[data-component="markdown"] blockquote{border-inline-start:2px solid var(--v2-background-bg-accent) !important}' +
        '[data-component="markdown"] thead th{border-bottom:1px solid var(--v2-background-bg-accent) !important}',
    )
    document.adoptedStyleSheets = document.adoptedStyleSheets.concat([sheet])
  } catch {
    /* an older engine: the bar stays */
  }
  /*
   * Enter sends, Shift+Enter starts a new line. The page turns this round - Enter for a new line - on a device Windows
   * calls touch-first (a touch laptop, tablet mode, some remote desktops), which it asks with exactly this query. This
   * window always has a keyboard.
   */
  var TOUCH_FIRST = '(hover: none) and (pointer: coarse)'
  var realMatchMedia = window.matchMedia.bind(window)
  window.matchMedia = function (query) {
    return realMatchMedia(query === TOUCH_FIRST ? 'not all' : query)
  }
  // And if a plain Enter still reaches the box as a new line (an input method that reports the key its own way), it is
  // sent on as Enter. Shift+Enter arrives as insertLineBreak and is left alone.
  var resending = false
  window.addEventListener(
    'beforeinput',
    function (event) {
      if (event.inputType !== 'insertParagraph' || event.isComposing || resending) return
      var box = event.target instanceof Element ? event.target.closest('[data-component="composer-editor"]') : null
      if (box === null) return
      event.preventDefault()
      event.stopImmediatePropagation()
      resending = true
      try {
        box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true, cancelable: true }))
      } finally {
        resending = false
      }
    },
    true,
  )

  // Muted: the page's sound effects only (an Audio it never puts in the document), not a video someone plays.
  var play = HTMLMediaElement.prototype.play
  HTMLMediaElement.prototype.play = function () {
    if (muted && this instanceof HTMLAudioElement && !this.isConnected) return Promise.resolve()
    return play.apply(this, arguments)
  }

  // The page's own preferences, kept by the window for every tab and the next start.
  var KEPT = ['settings.v3', 'opencode.global.dat:language']
  var setItem = Storage.prototype.setItem
  Storage.prototype.setItem = function (key, value) {
    setItem.apply(this, arguments)
    if (this === window.localStorage && KEPT.indexOf(key) !== -1) {
      window.parent.postMessage({ fireOpenCodeKept: { key: key, value: String(value) } }, WINDOW_ORIGIN)
    }
  }
  function restore(kept) {
    if (kept === null || typeof kept !== 'object') return
    KEPT.forEach(function (key) {
      var value = kept[key]
      if (typeof value !== 'string') return
      try {
        JSON.parse(value)
        setItem.call(window.localStorage, key, value)
      } catch {
        /* not something the page wrote: it starts with its defaults */
      }
    })
  }

  /** OpenCode's own settings page, on its sounds and notifications: opened by its shortcut, as a person would. */
  function openSettings() {
    ;(document.activeElement || document.body).dispatchEvent(
      new KeyboardEvent('keydown', { key: ',', code: 'Comma', keyCode: 188, ctrlKey: true, bubbles: true, cancelable: true }),
    )
    var tries = 0
    var timer = setInterval(function () {
      tries += 1
      var buttons = location.pathname.indexOf('/settings') === 0 ? document.querySelectorAll('button,a') : []
      for (var i = 0; i < buttons.length; i++) {
        if (buttons[i].textContent.trim() === 'Notifications') {
          buttons[i].click()
          clearInterval(timer)
          return
        }
      }
      if (tries > 20) clearInterval(timer)
    }, 100)
  }

  /*
   * Pictures pasted, dropped or attached: held back while the window is asked whether the model on the composer's button
   * can see them. If it can, the same event is given to the page again and OpenCode attaches them; if not, each is saved
   * by Fire Code and the box gets a line naming it, for the vision model to read. No answer in time: OpenCode has it.
   */
  var WAIT = 12000
  var LIMIT = 20 * 1024 * 1024
  var asking = {}
  var count = 0
  var again = false
  function pictures(files) {
    return Array.prototype.filter.call(files || [], function (f) {
      return /^image\/(png|jpe?g|gif|webp|bmp)$/i.test(f.type)
    })
  }
  function shownModel() {
    var button = document.querySelector('[data-action="composer-model"]')
    var name = button && (button.querySelector('bdi') || button)
    return name ? name.textContent.trim() : ''
  }
  function ask(file) {
    return new Promise(function (resolve) {
      var id = 'p' + (count += 1) + '-' + Math.random().toString(36).slice(2)
      var timer = setTimeout(function () {
        delete asking[id]
        resolve({ native: true })
      }, WAIT)
      asking[id] = function (answer) {
        clearTimeout(timer)
        delete asking[id]
        resolve(answer)
      }
      var reader = new FileReader()
      reader.onerror = function () {
        if (asking[id]) asking[id]({ native: true })
      }
      reader.onload = function () {
        var url = String(reader.result)
        window.parent.postMessage({ fireOpenCodePicture: { id: id, image: url.slice(url.indexOf(',') + 1), mediaType: file.type, model: shownModel() } }, WINDOW_ORIGIN)
      }
      reader.readAsDataURL(file)
    })
  }
  function type(lines) {
    var box = document.querySelector('[data-component="composer-editor"]')
    if (!box) return
    box.focus()
    document.execCommand('insertText', false, lines.join(' ') + ' ')
  }
  /** Holds `event`, asks about its pictures, then types their lines, or runs `replay` for the page to take them. */
  function hold(event, found, replay) {
    event.preventDefault()
    event.stopImmediatePropagation()
    Promise.all(found.map(ask)).then(function (answers) {
      var lines = answers.filter(function (a) { return !a.native && a.text }).map(function (a) { return a.text })
      if (lines.length > 0) type(lines)
      if (!answers.some(function (a) { return a.native })) return
      again = true
      try {
        replay()
      } finally {
        again = false
      }
    })
  }
  function carried(files) {
    var data = new DataTransfer()
    Array.prototype.forEach.call(files, function (f) { data.items.add(f) })
    return data
  }
  function takes(files) {
    var found = pictures(files)
    // Other files with them, or one too large to send across: OpenCode's own handling.
    return !again && found.length > 0 && found.length === files.length && found.every(function (f) { return f.size <= LIMIT }) ? found : undefined
  }
  window.addEventListener('paste', function (event) {
    var found = event.clipboardData && takes(event.clipboardData.files)
    if (!found) return
    var target = event.target
    hold(event, found, function () {
      target.dispatchEvent(new ClipboardEvent('paste', { clipboardData: carried(found), bubbles: true, cancelable: true }))
    })
  }, true)
  window.addEventListener('drop', function (event) {
    var found = event.dataTransfer && takes(event.dataTransfer.files)
    if (!found) return
    var target = event.target
    hold(event, found, function () {
      target.dispatchEvent(new DragEvent('drop', { dataTransfer: carried(found), bubbles: true, cancelable: true }))
    })
    // The page puts its "drop here" cover away on a drop it never sees.
    target.dispatchEvent(new DragEvent('dragleave', { bubbles: true, cancelable: true }))
  }, true)
  window.addEventListener('change', function (event) {
    var input = event.target
    if (!(input instanceof HTMLInputElement) || input.type !== 'file') return
    var found = takes(input.files)
    if (!found) return
    hold(event, found, function () {
      input.files = carried(found).files
      input.dispatchEvent(new Event('change', { bubbles: true }))
    })
  }, true)

  document.addEventListener('DOMContentLoaded', paint)
  window.addEventListener('load', paint)

  function apply(theme) {
    if (theme === null || typeof theme !== 'object') return
    var scheme = theme.scheme === 'dark' ? 'dark' : 'light'
    var accent = hex(theme.accent) ? theme.accent.toLowerCase() : '#3b5cf6'
    muted = theme.muted === true
    try {
      var was = localStorage.getItem('opencode-color-scheme')
      localStorage.setItem('opencode-color-scheme', scheme)
      localStorage.setItem('opencode-theme-id', 'oc-2')
      // A running page follows its mode being changed in another window of it: say it as that would be said.
      if (was !== scheme) window.dispatchEvent(new StorageEvent('storage', { key: 'opencode-color-scheme', oldValue: was, newValue: scheme, storageArea: localStorage }))
    } catch {
      /* storage refused: the page keeps its own mode */
    }
    // Text and icons need more contrast on dark, as OpenCode's own theme does (a lighter step of its accent there).
    var text = scheme === 'dark' ? mix(accent, true, 0.35) : accent
    var hover = scheme === 'dark' ? mix(accent, true, 0.5) : mix(accent, false, 0.15)
    var vars = {
      '--v2-background-bg-accent': accent,
      '--v2-text-text-accent': text,
      '--v2-text-text-accent-hover': hover,
      '--v2-text-text-code-accent': text,
      '--v2-text-text-code-path': text,
      '--v2-icon-icon-accent': text,
      '--v2-icon-icon-accent-hover': hover,
    }
    current = vars
    paint()
  }

  try {
    var first = JSON.parse(window.name.slice(TAG.length))
    restore(first.kept)
    apply(first)
  } catch {
    /* a name we did not write */
  }
  window.addEventListener('message', function (event) {
    if (event.origin !== WINDOW_ORIGIN || event.source !== window.parent) return
    var data = event.data
    if (data && data.fireOpenCodeSettings === true) openSettings()
    if (data && data.fireOpenCodePicture && asking[data.fireOpenCodePicture.id]) asking[data.fireOpenCodePicture.id](data.fireOpenCodePicture)
    if (data && data.fireOpenCodeTheme) {
      try {
        window.name = TAG + JSON.stringify(data.fireOpenCodeTheme)
      } catch {
        /* keep the old name */
      }
      apply(data.fireOpenCodeTheme)
    }
  })
})()
