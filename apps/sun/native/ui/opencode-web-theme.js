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
  var painted = {}
  var inset = ''
  var muted = false
  function paint() {
    if (current === null) return
    var root = document.documentElement
    // Set before and not now (a font size cleared back to the default): taken off again.
    for (var gone in painted) if (!(gone in current)) root.style.removeProperty(gone)
    painted = {}
    for (var name in current) {
      painted[name] = true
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
        '#root,[class*="--shell-inline-inset"]{padding:0 !important}' +
        '[data-slot="session-chat-panel"]>div{border-radius:0 !important;box-shadow:none !important}' +
        '[data-session-title] .session-header-location,[data-session-title] h1,[data-session-title] .session-header-title-measure{display:none !important}' +
        '[data-session-title]>div{background:transparent !important;pointer-events:none !important}' +
        '[data-session-title] button{pointer-events:auto}' +
        // The strip that faded messages out under that bar: with the bar clear it was a white line across the messages.
        '.session-header-fade{display:none !important}' +
        // What is left of the bar lies over the messages, so its buttons get a ground of their own, as the window's have.
        '[data-session-title] .session-header-actions,[data-session-title] .session-header-title>button{background:var(--v2-background-bg-base) !important;border-radius:8px;box-shadow:0 0 0 1px color-mix(in srgb,var(--v2-text-text-base) 14%,transparent)}' +
        // Its icons stop short of the window's buttons, which lie over the top right corner.
        ':root,[style*="--session-header-inset-end"]{--session-header-inset-end:var(--fire-buttons-inset,260px) !important}' +
        // In a narrow tab (the side panel open) the page has a row of tabs there instead: they stop short too.
        '[data-slot="session-mobile-view-navigation"]{padding-inline-end:calc(var(--fire-buttons-inset,260px) - 22px) !important}' +
        // The whole width of the tab, not a column in the middle; "Focused" in OpenCode's settings still narrows it.
        ':root:not([data-timeline-width="focused"]){--container-session:none !important}' +
        // Names, paths and values stand out as in Fire Code: tinted in the accent. With them, its lines on quotes and tables.
        '[data-component="markdown"] :not(pre)>code{background:color-mix(in srgb,var(--v2-background-bg-accent) 14%,transparent) !important;border-radius:4px;padding:1px 4px !important;-webkit-box-decoration-break:clone;box-decoration-break:clone}' +
        '[data-component="markdown"] blockquote{border-inline-start:2px solid var(--v2-background-bg-accent) !important}' +
        '[data-component="markdown"] thead th{border-bottom:1px solid var(--v2-background-bg-accent) !important}' +
        // Pasted pictures a model cannot see go as a line naming the saved file; their thumbnail is shown with it.
        '.fire-thumbs{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0}' +
        '.fire-thumbs figure{all:unset;display:flex;flex-direction:column;gap:2px;max-width:120px}' +
        '.fire-thumbs img{max-width:120px;max-height:90px;border-radius:6px;object-fit:cover;box-shadow:0 0 0 1px color-mix(in srgb,var(--v2-text-text-base) 18%,transparent)}' +
        '.fire-thumbs figcaption{font-size:11px;color:var(--v2-text-text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
        '#fire-composer-thumbs{position:fixed;z-index:54;margin:0;padding:4px;border-radius:8px;background:var(--fire-raised,var(--v2-background-bg-base));box-shadow:var(--v2-elevation-raised)}' +
        '::highlight(fire-picture-line){color:var(--v2-text-text-muted)}' +
        // The list of specialists and codebases (below), drawn as OpenCode's own list is.
        '#fire-picker{position:fixed;z-index:60;max-height:260px;overflow:auto;box-sizing:border-box;padding:6px;border-radius:12px;background:var(--fire-raised);box-shadow:var(--v2-elevation-raised);font-size:13px;line-height:20px;color:var(--v2-text-text-base)}' +
        '#fire-picker>div{display:flex;gap:8px;padding:4px 8px;border-radius:6px;cursor:pointer;white-space:nowrap}' +
        '#fire-picker>div>b{font-weight:530;color:var(--v2-text-text-accent);flex-shrink:0}' +
        '#fire-picker>div>span{color:var(--v2-text-text-muted);overflow:hidden;text-overflow:ellipsis}' +
        '#fire-picker>div[aria-selected="true"],#fire-picker>div:hover{background:var(--v2-overlay-simple-overlay-hover)}' +
        // OpenCode styles every button (size, padding, rounding); `all:unset` keeps the bar small whatever it says.
        '#fire-picture{position:fixed;z-index:55;display:flex;gap:2px;padding:2px;border-radius:6px;background:var(--v2-background-bg-base);box-shadow:0 0 0 1px color-mix(in srgb,var(--v2-text-text-base) 14%,transparent);opacity:.92}' +
        '#fire-picture button{all:unset;box-sizing:border-box;font:500 11px/16px system-ui,sans-serif;padding:1px 7px;border-radius:4px;cursor:pointer;white-space:nowrap;color:var(--v2-text-text-muted,var(--v2-text-text-base))}' +
        '#fire-picture button:hover{color:var(--v2-text-text-accent);background:color-mix(in srgb,var(--v2-text-text-base) 10%,transparent)}' +
        '#fire-picture button:focus-visible{outline:1px solid var(--v2-text-text-accent)}' +
        ':root[data-fire-picker="alone"] [data-component="composer-suggestions"]{display:none !important}' +
        ':root[data-fire-picker="over"] [data-component="composer-suggestions"] [data-active]{background:transparent !important}' +
        '::highlight(fire-mention){color:var(--v2-text-text-accent);background-color:color-mix(in srgb,var(--v2-background-bg-accent) 14%,transparent)}',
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
  var KEPT = ['settings.v3', 'opencode.global.dat:language', 'fire-open-code:thumbs']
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
  var pendingThumbs = {}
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
        var small = pendingThumbs[id]
        delete pendingThumbs[id]
        if (!answer.native && typeof answer.text === 'string' && small) {
          // Kept before the line is typed, so the box shows the picture as soon as the line is in it.
          Promise.resolve(small).then(function (src) {
            if (src !== undefined) pathsIn(answer.text).forEach(function (p) { keepThumb(p, src) })
            resolve(answer)
            soon()
          })
          return
        }
        resolve(answer)
      }
      var reader = new FileReader()
      reader.onerror = function () {
        if (asking[id]) asking[id]({ native: true })
      }
      reader.onload = function () {
        var url = String(reader.result)
        // Its thumbnail, kept once the host names the saved file (below).
        pendingThumbs[id] = thumbnail(url)
        window.parent.postMessage({ fireOpenCodePicture: { id: id, image: url.slice(url.indexOf(',') + 1), mediaType: file.type, model: shownModel() } }, WINDOW_ORIGIN)
      }
      reader.readAsDataURL(file)
    })
  }
  /*
   * Thumbnails of pictures a model cannot see (asked for: "can we do it with small thumbnail of image? like how it used
   * to be"). The box still gets the line naming the saved file - that is what the vision model reads - and the page
   * shows the picture beside it, in the box and in the conversation. Kept with the page's other preferences
   * (`KEPT`), so they survive OpenCode starting again on another port; the newest 40 and at most ~180,000 characters.
   */
  var THUMBS_KEY = 'fire-open-code:thumbs'
  var LINE = /\[pasted picture: ([^\]\n]+?)(?: - [^\]\n]*)?\]/g
  function thumbs() {
    try {
      var stored = JSON.parse(window.localStorage.getItem(THUMBS_KEY) || '[]')
      return Array.isArray(stored) ? stored.filter(function (t) { return t && typeof t.path === 'string' && typeof t.src === 'string' && t.src.indexOf('data:image/jpeg;base64,') === 0 }) : []
    } catch {
      return []
    }
  }
  function thumbFor(path) {
    var all = thumbs()
    for (var i = all.length - 1; i >= 0; i--) if (all[i].path === path) return all[i].src
    return undefined
  }
  function keepThumb(path, src) {
    var all = thumbs().filter(function (t) { return t.path !== path })
    all.push({ path: path, src: src })
    while (all.length > 40 || (all.length > 1 && JSON.stringify(all).length > 180000)) all.shift()
    try {
      window.localStorage.setItem(THUMBS_KEY, JSON.stringify(all))
    } catch {
      /* full: shown this time only */
    }
  }
  function thumbnail(url) {
    return new Promise(function (resolve) {
      var image = new Image()
      image.onerror = function () { resolve(undefined) }
      image.onload = function () {
        var scale = Math.min(1, 160 / Math.max(image.naturalWidth || 1, image.naturalHeight || 1))
        var canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
        var context = canvas.getContext('2d')
        context.fillStyle = '#ffffff'
        context.fillRect(0, 0, canvas.width, canvas.height)
        context.drawImage(image, 0, 0, canvas.width, canvas.height)
        resolve(canvas.toDataURL('image/jpeg', 0.72))
      }
      image.src = url
    })
  }
  function figure(path) {
    var src = thumbFor(path)
    if (src === undefined) return null
    var box = document.createElement('figure')
    var image = document.createElement('img')
    image.src = src
    image.alt = 'Pasted picture'
    image.title = path
    var caption = document.createElement('figcaption')
    caption.textContent = path.split(/[\\/]/).pop()
    box.append(image, caption)
    return box
  }
  function pathsIn(text) {
    var found = []
    LINE.lastIndex = 0
    for (var match = LINE.exec(text); match !== null; match = LINE.exec(text)) found.push(match[1].trim())
    return found
  }
  /** The conversation: after each block holding a line, its thumbnails (added once, again if the page redraws it). */
  var lineRanges = []
  function decorate() {
    var editor = composer()
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: function (node) {
        return node.nodeValue && node.nodeValue.indexOf('[pasted picture: ') !== -1 && !(editor && editor.contains(node)) && !(node.parentElement && node.parentElement.closest('.fire-thumbs,#fire-composer-thumbs')) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP
      },
    })
    lineRanges = []
    for (var node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      var block = node.parentElement && (node.parentElement.closest('p,li,pre,div') || node.parentElement)
      if (!block) continue
      LINE.lastIndex = 0
      for (var match = LINE.exec(node.nodeValue); match !== null; match = LINE.exec(node.nodeValue)) {
        var range = new Range()
        range.setStart(node, match.index)
        range.setEnd(node, match.index + match[0].length)
        lineRanges.push(range)
      }
      var paths = pathsIn(node.nodeValue).filter(function (p) { return thumbFor(p) !== undefined })
      if (paths.length === 0) continue
      var key = paths.join('|')
      var next = block.nextElementSibling
      if (next && next.classList.contains('fire-thumbs') && next.dataset.paths === key) continue
      var strip = document.createElement('div')
      strip.className = 'fire-thumbs'
      strip.dataset.paths = key
      paths.forEach(function (p) {
        var f = figure(p)
        if (f) strip.append(f)
      })
      block.after(strip)
    }
    // The line itself is muted where it is shown, so the picture reads as the content.
    try {
      if (window.CSS && CSS.highlights && typeof Highlight === 'function') CSS.highlights.set('fire-picture-line', new Highlight(...lineRanges))
    } catch {
      /* no highlights here: the line shows as it is */
    }
    composerThumbs()
  }
  /** The box: the pictures its text names, above it while it is being written. */
  function composerThumbs() {
    var editor = composer()
    var strip = document.getElementById('fire-composer-thumbs')
    var paths = editor ? pathsIn(editor.textContent || '').filter(function (p) { return thumbFor(p) !== undefined }) : []
    if (paths.length === 0) {
      if (strip) strip.remove()
      return
    }
    var key = paths.join('|')
    if (!strip || strip.dataset.paths !== key) {
      if (strip) strip.remove()
      strip = document.createElement('div')
      strip.id = 'fire-composer-thumbs'
      strip.className = 'fire-thumbs'
      strip.dataset.paths = key
      paths.forEach(function (p) {
        var f = figure(p)
        if (f) strip.append(f)
      })
      document.body.append(strip)
    }
    var at = editor.getBoundingClientRect()
    strip.style.left = Math.max(8, at.left) + 'px'
    strip.style.top = Math.max(8, at.top - strip.offsetHeight - 8) + 'px'
  }
  var decorating = 0
  function soon() {
    if (decorating) return
    decorating = setTimeout(function () {
      decorating = 0
      if (thumbs().length > 0 || document.getElementById('fire-composer-thumbs')) decorate()
    }, 300)
  }
  function watchPictures() {
    if (!document.body) return
    new MutationObserver(soon).observe(document.body, { childList: true, subtree: true, characterData: true })
    window.addEventListener('input', soon, true)
    window.addEventListener('resize', soon)
    soon()
  }
  if (document.body) watchPictures()
  else document.addEventListener('DOMContentLoaded', watchPictures)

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

  /*
   * `#` lists the specialists and `@` the other codebases (then `@codebase-2:` the files in one), as Fire Code's own box
   * does: OpenCode knows neither, so typing them worked and offered nothing. The window asks the chat's host. With `@`
   * OpenCode shows a list of its own too - this codebase's files and skills - and ours stands above it: the arrow keys
   * move between the two. Nothing here changes what is sent; a chosen name is typed into the box.
   */
  var picker = null
  var token = null
  var items = []
  var active = -1
  var askedFor = ''
  var dismissed = ''
  var asks = {}
  var askTimer
  var placeTimer
  var known = { '#': [], '@': [] }
  function composer() {
    return document.querySelector('[data-component="composer-editor"]')
  }
  /** The `#word` or `@word` the caret stands at the end of, in the composer. */
  function tokenAtCaret() {
    var box = composer()
    var selection = document.getSelection()
    if (!box || !selection || !selection.isCollapsed || selection.rangeCount === 0) return null
    var node = selection.anchorNode
    if (!node || node.nodeType !== 3 || !box.contains(node)) return null
    var before = node.data.slice(0, selection.anchorOffset)
    var found = /(?:^|[\s(\u200b])(#[\w-]*|@[^\s@#]*)$/.exec(before)
    return found === null ? null : { node: node, start: before.length - found[1].length, end: before.length, kind: found[1][0], query: found[1].slice(1) }
  }
  function theirs() {
    var list = document.querySelector('[data-component="composer-suggestions"]')
    return list && list.querySelector('[role="option"]') && getComputedStyle(list).display !== 'none' ? list : null
  }
  function inCodebase() {
    return token !== null && token.kind === '@' && /^[\w.-]+:/.test(token.query)
  }
  function closePicker() {
    clearTimeout(askTimer)
    clearInterval(placeTimer)
    if (picker !== null) picker.remove()
    picker = null
    items = []
    active = -1
    askedFor = ''
    document.documentElement.removeAttribute('data-fire-picker')
  }
  function place() {
    var box = composer()
    if (picker === null || !box) return closePicker()
    var around = theirs() || box.closest('form') || box
    var card = (box.closest('form') || box).getBoundingClientRect()
    picker.style.left = card.left + 'px'
    picker.style.width = card.width + 'px'
    picker.style.bottom = window.innerHeight - around.getBoundingClientRect().top + 8 + 'px'
  }
  function drawPicker() {
    if (items.length === 0) {
      var still = askedFor
      closePicker()
      askedFor = still
      return
    }
    if (picker === null) {
      picker = document.createElement('div')
      picker.id = 'fire-picker'
      picker.setAttribute('role', 'listbox')
      picker.setAttribute('aria-label', 'Fire Code')
      document.body.append(picker)
      clearInterval(placeTimer)
      placeTimer = setInterval(place, 100)
    }
    picker.replaceChildren.apply(
      picker,
      items.map(function (item, i) {
        var row = document.createElement('div')
        row.setAttribute('role', 'option')
        row.setAttribute('aria-selected', String(i === active))
        var name = document.createElement('b')
        name.textContent = item.value
        var note = document.createElement('span')
        note.textContent = item.note || ''
        row.append(name, note)
        // Not a click: the box must keep its caret.
        row.addEventListener('mousedown', function (event) {
          event.preventDefault()
          choose(item)
        })
        return row
      }),
    )
    document.documentElement.setAttribute('data-fire-picker', inCodebase() ? 'alone' : active >= 0 ? 'over' : 'beside')
    var chosen = picker.children[active]
    if (chosen && chosen.scrollIntoView) chosen.scrollIntoView({ block: 'nearest' })
    place()
  }
  function choose(item) {
    var at = tokenAtCaret()
    if (at === null) return closePicker()
    var range = document.createRange()
    range.setStart(at.node, at.start)
    range.setEnd(at.node, at.end)
    var selection = document.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
    closePicker()
    // `@codebase-2:` stays open, for a file in it.
    document.execCommand('insertText', false, item.value + (/:$/.test(item.value) ? '' : ' '))
  }
  function look() {
    var at = tokenAtCaret()
    markNames()
    if (at === null) {
      token = null
      dismissed = ''
      if (picker !== null || askedFor !== '') closePicker()
      return
    }
    token = at
    var key = at.kind + at.query
    if (key === askedFor || key === dismissed) return
    dismissed = ''
    askedFor = key
    clearTimeout(askTimer)
    askTimer = setTimeout(function () {
      var id = 's' + (count += 1)
      asks = {}
      asks[id] = key
      window.parent.postMessage({ fireOpenCodeSuggest: { id: id, kind: at.kind, query: at.query } }, WINDOW_ORIGIN)
    }, 60)
  }
  function suggested(answer) {
    var key = asks[answer.id]
    if (key === undefined || !Array.isArray(answer.items)) return
    delete asks[answer.id]
    var kind = key[0]
    answer.items.forEach(function (item) {
      if ((kind === '#' || /^@[^:]+:$/.test(item.value)) && known[kind].indexOf(item.value) === -1) known[kind].push(item.value)
    })
    markNames()
    if (key !== askedFor || token === null) return
    items = answer.items
    // A bare @ leaves Enter with OpenCode's own list; a name being typed is ours first.
    active = kind === '#' || key.length > 1 ? 0 : -1
    drawPicker()
  }
  /** Names in the box stand out, without touching the box: a painted range, not an element in it. */
  function markNames() {
    if (typeof Highlight === 'undefined' || !window.CSS || !CSS.highlights) return
    var box = composer()
    var ranges = []
    var walker = box && document.createTreeWalker(box, NodeFilter.SHOW_TEXT)
    while (walker && walker.nextNode()) {
      var node = walker.currentNode
      var words = /[#@][^\s#@]+/g
      var found
      while ((found = words.exec(node.data)) !== null) {
        var word = found[0]
        var isOurs = word[0] === '#' ? known['#'].indexOf(word.replace(/[.,;:!?)]+$/, '')) !== -1 : known['@'].some(function (n) { return word.indexOf(n) === 0 })
        if (!isOurs) continue
        var range = document.createRange()
        range.setStart(node, found.index)
        range.setEnd(node, found.index + word.length)
        ranges.push(range)
      }
    }
    CSS.highlights.set('fire-mention', new (Function.prototype.bind.apply(Highlight, [null].concat(ranges)))())
  }
  window.addEventListener('input', function (event) {
    if (event.target instanceof Element && event.target.closest('[data-component="composer-editor"]')) look()
  }, true)
  document.addEventListener('selectionchange', look)
  window.addEventListener('keydown', function (event) {
    if (picker === null || event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return
    var list = theirs()
    var taken = true
    if (event.key === 'ArrowDown') {
      if (active === -1 && list) taken = false
      else if (active === items.length - 1) active = list ? -1 : 0
      else active += 1
    } else if (event.key === 'ArrowUp') {
      if (active === -1) {
        var first = list && list.querySelector('[role="option"]')
        if (first && !first.hasAttribute('data-active')) taken = false
        else active = items.length - 1
      } else if (active > 0) active -= 1
      else if (!list) active = items.length - 1
    } else if ((event.key === 'Enter' || event.key === 'Tab') && !event.shiftKey && active >= 0) {
      event.preventDefault()
      event.stopImmediatePropagation()
      choose(items[active])
      return
    } else if (event.key === 'Escape') {
      dismissed = askedFor
      closePicker()
      taken = list === null
    } else return
    if (!taken) return
    event.preventDefault()
    event.stopImmediatePropagation()
    if (picker !== null) drawPicker()
  }, true)
  window.addEventListener('blur', closePicker)

  /*
   * A chart or diagram the page drew, as a picture to take away: Copy image, PNG, SVG, over its corner while the mouse is
   * on it. The page's drawing is coloured by variables other programs do not read, so each is written out as its colour -
   * the drawing's own light ones, on white, whatever the window's mode: it is going into a document.
   */
  var shown = null
  function standalone(svg) {
    var copy = svg.cloneNode(true)
    var defs = {}
    var style = copy.getAttribute('style') || ''
    style.replace(/(--[\w-]+)\s*:\s*((?:[^;()]|\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\))*)/g, function (all, name, value) {
      defs[name] = value
      return all
    })
    function resolve(text) {
      for (var i = 0; i < 12 && text.indexOf('var(') !== -1; i++) {
        text = text.replace(/var\(\s*(--[\w-]+)\s*(?:,((?:[^()]|\((?:[^()]|\([^()]*\))*\))*))?\)/g, function (all, name, fallback) {
          return defs[name] !== undefined ? defs[name] : fallback !== undefined ? fallback.trim() : 'currentColor'
        })
      }
      return text
    }
    var all = [copy].concat(Array.prototype.slice.call(copy.querySelectorAll('*')))
    all.forEach(function (node) {
      Array.prototype.slice.call(node.attributes).forEach(function (a) {
        var value = a.name === 'style' ? a.value.replace(/--[\w-]+\s*:(?:[^;()]|\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\))*;?/g, '') : a.value
        value = resolve(value)
        if (value !== a.value) node.setAttribute(a.name, value)
      })
      if (node.localName === 'style') node.textContent = resolve(node.textContent)
    })
    var view = (copy.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number)
    var width = view[2] || svg.getBoundingClientRect().width
    var height = view[3] || svg.getBoundingClientRect().height
    var pad = 16
    copy.setAttribute('viewBox', [(view[0] || 0) - pad, (view[1] || 0) - pad, width + pad * 2, height + pad * 2].join(' '))
    copy.setAttribute('width', String(width + pad * 2))
    copy.setAttribute('height', String(height + pad * 2))
    copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
    var ground = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
    ground.setAttribute('x', String((view[0] || 0) - pad))
    ground.setAttribute('y', String((view[1] || 0) - pad))
    ground.setAttribute('width', String(width + pad * 2))
    ground.setAttribute('height', String(height + pad * 2))
    ground.setAttribute('fill', '#ffffff')
    ground.setAttribute('stroke', 'none')
    copy.insertBefore(ground, copy.firstChild)
    var title = svg.querySelector('[class*="-title"]')
    var name = (title ? title.textContent : svg.getAttribute('aria-roledescription') || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
    return { svg: new XMLSerializer().serializeToString(copy), width: width + pad * 2, height: height + pad * 2, name: name || 'diagram' }
  }
  function drawn(picture) {
    return new Promise(function (resolve, reject) {
      var scale = Math.min(2, 16000 / Math.max(picture.width, picture.height))
      var image = new Image()
      image.onerror = function () { reject(new Error('It could not be drawn as a picture.')) }
      image.onload = function () {
        var canvas = document.createElement('canvas')
        canvas.width = Math.round(picture.width * scale)
        canvas.height = Math.round(picture.height * scale)
        canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
        canvas.toBlob(function (blob) {
          if (blob) resolve(blob)
          else reject(new Error('It could not be drawn as a picture.'))
        }, 'image/png')
      }
      image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(picture.svg)
    })
  }
  function takeAway(name, blob) {
    var reader = new FileReader()
    reader.onload = function () {
      var url = String(reader.result)
      window.parent.postMessage({ fireOpenCodeSave: { name: name, base64: url.slice(url.indexOf(',') + 1) } }, WINDOW_ORIGIN)
    }
    reader.readAsDataURL(blob)
  }
  function pictureBar(svg) {
    var bar = document.createElement('div')
    bar.id = 'fire-picture'
    function add(label, title, work) {
      var button = document.createElement('button')
      button.type = 'button'
      button.textContent = label
      button.title = title
      button.addEventListener('click', function () {
        button.textContent = '\u2026'
        Promise.resolve()
          .then(function () { return work(standalone(svg)) })
          .then(function (said) { button.textContent = said || label }, function () { button.textContent = 'Failed' })
          .then(function () { setTimeout(function () { button.textContent = label }, 1500) })
      })
      bar.append(button)
    }
    add('Copy image', 'Copy as a picture, to paste into Word, Outlook, Teams or a slide', function (picture) {
      return navigator.clipboard.write([new ClipboardItem({ 'image/png': drawn(picture) })]).then(function () { return 'Copied' })
    })
    add('PNG', 'Save as a PNG picture', function (picture) {
      return drawn(picture).then(function (blob) { takeAway(picture.name + '.png', blob) })
    })
    add('SVG', 'Save as SVG, which stays sharp at any size', function (picture) {
      takeAway(picture.name + '.svg', new Blob([picture.svg], { type: 'image/svg+xml' }))
    })
    return bar
  }
  function hidePicture() {
    if (shown !== null) shown.bar.remove()
    shown = null
  }
  window.addEventListener('pointerover', function (event) {
    var over = event.target instanceof Element ? event.target : null
    if (over === null || (shown !== null && shown.bar.contains(over))) return
    var block = over.closest('[data-component="markdown-code"]')
    var svg = block && block.querySelector(':scope > [data-component="markdown-mermaid"] > svg')
    if (shown !== null && svg === shown.svg) return
    hidePicture()
    if (!svg) return
    var rect = block.getBoundingClientRect()
    shown = { svg: svg, bar: pictureBar(svg) }
    shown.bar.style.left = rect.left + 8 + 'px'
    // Under the window's own buttons when the top of a tall chart is scrolled away.
    shown.bar.style.top = Math.max(rect.top + 8, 60) + 'px'
    document.body.append(shown.bar)
  })
  window.addEventListener('scroll', hidePicture, true)

  document.addEventListener('DOMContentLoaded', paint)
  window.addEventListener('load', paint)

  /*
   * The window's font choice (Settings -> Appearance in any chat). OpenCode sizes its text in pixels and its spacing
   * in rem, so changing the page's base size zoomed the layout and left most text as it was (measured on 2.5: 76 rules
   * at 13px, spacing .25rem). Text alone grows instead: every font-size and line-height given in pixels in the page's
   * own stylesheets is scaled by size / 13 (13 is Fire Code's default), from the value as OpenCode wrote it - so a
   * change back restores it exactly. Sheets loaded later (OpenCode loads parts as they are opened) are scaled as they
   * arrive. The families go where its own font settings are read.
   */
  var textScale = 1
  var TEXT_PROPS = /^(font-size|line-height|--font-size[a-z0-9-]*|--line-height[a-z0-9-]*|--[a-z0-9-]*-font-size)$/
  var originals = new WeakMap()
  var scaledSheets = new WeakMap()
  function scaledValue(value, scale) {
    var m = /^\s*(-?[0-9.]+)px\s*$/.exec(value)
    if (m === null) return null
    var px = parseFloat(m[1]) * scale
    return (Math.round(px * 100) / 100) + 'px'
  }
  function scaleStyle(style) {
    var kept = originals.get(style)
    if (kept === undefined) {
      kept = null
      for (var i = 0; i < style.length; i++) {
        var name = style[i]
        if (!TEXT_PROPS.test(name)) continue
        var value = style.getPropertyValue(name)
        if (scaledValue(value, 1) === null) continue
        if (kept === null) kept = {}
        kept[name] = [value.trim(), style.getPropertyPriority(name)]
      }
      originals.set(style, kept)
    }
    if (kept === null) return
    for (var prop in kept) {
      var to = textScale === 1 ? kept[prop][0] : scaledValue(kept[prop][0], textScale)
      if (to !== null && style.getPropertyValue(prop).trim() !== to) style.setProperty(prop, to, kept[prop][1])
    }
  }
  function scaleRules(rules) {
    for (var i = 0; i < rules.length; i++) {
      var rule = rules[i]
      if (rule.style) scaleStyle(rule.style)
      if (rule.cssRules) scaleRules(rule.cssRules)
    }
  }
  function scaleText() {
    var sheets = document.styleSheets
    for (var i = 0; i < sheets.length; i++) {
      var sheet = sheets[i]
      if (scaledSheets.get(sheet) === textScale) continue
      try {
        scaleRules(sheet.cssRules)
        scaledSheets.set(sheet, textScale)
      } catch {
        /* a sheet whose rules cannot be read (not yet loaded): taken when it loads */
      }
    }
  }
  try {
    new MutationObserver(function (changes) {
      for (var c = 0; c < changes.length; c++) {
        var added = changes[c].addedNodes
        for (var n = 0; n < added.length; n++) {
          if (added[n].tagName === 'LINK' || added[n].tagName === 'STYLE') return scaleText()
        }
      }
    }).observe(document.documentElement, { childList: true, subtree: true })
    document.addEventListener('load', function (event) {
      if (event.target && (event.target.tagName === 'LINK' || event.target.tagName === 'STYLE')) scaleText()
    }, true)
  } catch {
    /* no observer: sheets present when the size was chosen are scaled */
  }
  function fontName(value) {
    return typeof value === 'string' ? value.replace(/["\\;{}<>]/g, '').trim().slice(0, 100) : ''
  }
  function fontVars(font, vars) {
    if (font === null || typeof font !== 'object') {
      textScale = 1
      return
    }
    textScale = typeof font.size === 'number' && font.size >= 9 && font.size <= 24 ? font.size / 13 : 1
    var sans = fontName(font.family)
    if (sans.length > 0) {
      vars['--oc-font-sans'] = '"' + sans + '", system-ui, sans-serif'
      vars['--font-family'] = vars['--oc-font-sans']
    }
    var mono = fontName(font.codeFamily)
    if (mono.length > 0) {
      vars['--oc-font-mono'] = '"' + mono + '", ui-monospace, Consolas, monospace'
      vars['--mono-font-family'] = vars['--oc-font-mono']
    }
  }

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
      // One ground for the page and the window (shell.css): OpenCode's own dark grey, its near-black edges included.
      '--v2-background-bg-base': scheme === 'dark' ? '#161616' : '#ffffff',
      '--v2-background-bg-deep': scheme === 'dark' ? '#161616' : '#fafafa',
      // A list over it, as OpenCode raises its own.
      '--fire-raised': scheme === 'dark' ? '#242424' : '#ffffff',
      '--v2-background-bg-accent': accent,
      '--v2-text-text-accent': text,
      '--v2-text-text-accent-hover': hover,
      '--v2-text-text-code-accent': text,
      '--v2-text-text-code-path': text,
      '--v2-icon-icon-accent': text,
      '--v2-icon-icon-accent-hover': hover,
    }
    // The width the window's buttons cover at the top right (opencode.js), so OpenCode's own icons stop short of it.
    fontVars(theme.font, vars)
    // Not measured this time (the tab not laid out): the last measurement stands.
    if (typeof theme.inset === 'number' && theme.inset > 0 && theme.inset < 2000) inset = Math.round(theme.inset) + 'px'
    if (inset !== '') vars['--fire-buttons-inset'] = inset
    current = vars
    paint()
    scaleText()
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
    if (data && data.fireOpenCodeSuggestions) suggested(data.fireOpenCodeSuggestions)
    // The Strategy window's "Ask the agent why": the question goes into the box, for the person to send.
    if (data && typeof data.fireOpenCodePrefill === 'string') {
      var box = composer()
      if (box) {
        box.focus()
        document.execCommand('insertText', false, data.fireOpenCodePrefill.slice(0, 20000))
      }
    }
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
