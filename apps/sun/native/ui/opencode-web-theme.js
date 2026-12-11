/*
 * Fire Open Code: OpenCode's web page in a tab takes the window's light/dark mode and accent. Run by WebView2 in every
 * frame as it is created (main.rs, Fire Open Code only), it does nothing unless this is a frame on 127.0.0.1 that
 * opencode.js named `fire-open-code-theme:{...}` - the tab's OpenCode web page and nothing else. It writes the mode
 * into the page's own settings before the page reads them, colours its accent, and follows later changes the window
 * posts (only from the window's own origin), and hides the page's own conversation tabs. A change of mode reopens the page (opencode.js): it reads its mode once.
 */
;(function () {
  var TAG = 'fire-open-code-theme:'
  var WINDOW_ORIGIN = 'http://sun.localhost'
  try {
    if (window.top === window || location.hostname !== '127.0.0.1') return
    if (typeof window.name !== 'string' || window.name.indexOf(TAG) !== 0) return
  } catch (e) {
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
  } catch (e) {
    /* no observer: the accent holds until the page rewrites the style */
  }
  /*
   * No conversation tabs inside the page: each Fire Open Code chat tab is one OpenCode conversation, so OpenCode's own
   * title bar (Home, Search sessions, Automations, its conversation tabs, New session) would switch the conversation out
   * from under the chat. A constructed stylesheet, which the page's start-up does not replace as it does its head.
   */
  try {
    var sheet = new CSSStyleSheet()
    sheet.replaceSync('header[data-slot="titlebar-v2"]{display:none !important}')
    document.adoptedStyleSheets = document.adoptedStyleSheets.concat([sheet])
  } catch (e) {
    /* an older engine: the bar stays */
  }
  document.addEventListener('DOMContentLoaded', paint)
  window.addEventListener('load', paint)

  function apply(theme) {
    if (theme === null || typeof theme !== 'object') return
    var scheme = theme.scheme === 'dark' ? 'dark' : 'light'
    var accent = hex(theme.accent) ? theme.accent.toLowerCase() : '#3b5cf6'
    try {
      localStorage.setItem('opencode-color-scheme', scheme)
      localStorage.setItem('opencode-theme-id', 'oc-2')
    } catch (e) {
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
      '--v2-icon-icon-accent': text,
      '--v2-icon-icon-accent-hover': hover,
    }
    current = vars
    paint()
  }

  try {
    apply(JSON.parse(window.name.slice(TAG.length)))
  } catch (e) {
    /* a name we did not write */
  }
  window.addEventListener('message', function (event) {
    if (event.origin !== WINDOW_ORIGIN || event.source !== window.parent) return
    var data = event.data
    if (data && data.fireOpenCodeTheme) {
      try {
        window.name = TAG + JSON.stringify(data.fireOpenCodeTheme)
      } catch (e) {
        /* keep the old name */
      }
      apply(data.fireOpenCodeTheme)
    }
  })
})()
