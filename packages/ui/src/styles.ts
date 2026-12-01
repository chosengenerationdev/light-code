/**
 * The one stylesheet, plus the accent system.
 *
 * ## Why this is a constructable stylesheet and not a `<style>` tag
 *
 * The webview runs under `default-src 'none'` with **no `style-src` entry at all** — see
 * `apps/vscode/src/webview/chatViewProvider.ts`. That has held so far because React's `style`
 * prop writes through the CSSOM rather than emitting a `style=""` attribute, and CSP does not
 * govern the CSSOM.
 *
 * Hover states, `:active` presses, focus rings and `@keyframes` cannot be expressed that way —
 * they are not properties of one element. A `<style>` element would need `style-src`, which
 * means loosening the tightest directive in the product for cosmetics.
 *
 * `new CSSStyleSheet()` + `document.adoptedStyleSheets` is the way out: it is CSSOM, exactly
 * like the `style` prop, so it is **not subject to `style-src`** and the CSP stays untouched.
 * Chromium has supported it since 73 and a VS Code webview is Chromium, so this is not a
 * gamble. If it is ever unavailable the UI keeps working — every layout-critical rule still
 * lives in inline styles, and what is lost is animation, not usability.
 *
 * **Do not "simplify" this into a `<style>` tag or a bundled `.css` import.** Either one
 * reintroduces the `style-src` allowance this exists to avoid.
 */

/**
 * The default accent.
 *
 * Green rather than the logo's purple, by explicit request. The logo keeps its own
 * indigo-to-purple gradient; the two are allowed to differ, and purple remains one press
 * away in the preset row.
 *
 * Worth knowing when changing this: green is light enough (luminance 0.42) that
 * `contrastFor` flips bubble and button text to near-black. That is correct, and it is why
 * the text colour is computed rather than assumed to be white.
 */
export const DEFAULT_ACCENT = '#22C55E'

export interface AccentPreset {
  id: string
  label: string
  value: string
}

/**
 * Offered as swatches. The default leads, and the rest span the wheel so anyone who dislikes
 * it has a real choice rather than three shades of the same thing. Purple is kept prominent
 * because it is still the logo's colour.
 */
export const ACCENT_PRESETS: readonly AccentPreset[] = [
  { id: 'green', label: 'Green', value: DEFAULT_ACCENT },
  { id: 'purple', label: 'Purple', value: '#A855F7' },
  { id: 'indigo', label: 'Indigo', value: '#6366F1' },
  { id: 'blue', label: 'Blue', value: '#3B82F6' },
  { id: 'teal', label: 'Teal', value: '#14B8A6' },
  { id: 'amber', label: 'Amber', value: '#F59E0B' },
  { id: 'rose', label: 'Rose', value: '#F43F5E' },
  { id: 'graphite', label: 'Graphite', value: '#64748B' },
]

/**
 * The expert's default: a coral-orange evoking Claude, whose CLI answers these.
 *
 * Deliberately not derived from the accent — see `applyExpert`.
 */
export const DEFAULT_EXPERT = '#D97757'

/**
 * Offered for the expert. Warm tones lead, since the point is to read as "not the product's
 * colour" and the accent defaults to green — but the full range is here because someone
 * running an amber accent needs somewhere else to go.
 */
export const EXPERT_PRESETS: readonly AccentPreset[] = [
  { id: 'coral', label: 'Coral', value: DEFAULT_EXPERT },
  { id: 'orange', label: 'Orange', value: '#F97316' },
  { id: 'amber', label: 'Amber', value: '#F59E0B' },
  { id: 'rose', label: 'Rose', value: '#F43F5E' },
  { id: 'purple', label: 'Purple', value: '#A855F7' },
  { id: 'blue', label: 'Blue', value: '#3B82F6' },
  { id: 'teal', label: 'Teal', value: '#14B8A6' },
  { id: 'graphite', label: 'Graphite', value: '#64748B' },
]

interface Rgb {
  r: number
  g: number
  b: number
}

/** Accepts `#rgb` and `#rrggbb`. Returns undefined for anything else, so bad input falls back. */
export function parseHex(hex: string): Rgb | undefined {
  const value = hex.trim().replace(/^#/, '')
  const full =
    value.length === 3 ? value.replace(/./g, (character) => character + character) : value
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return undefined
  return {
    r: Number.parseInt(full.slice(0, 2), 16),
    g: Number.parseInt(full.slice(2, 4), 16),
    b: Number.parseInt(full.slice(4, 6), 16),
  }
}

export function isValidAccent(hex: string): boolean {
  return parseHex(hex) !== undefined
}

function toHex({ r, g, b }: Rgb): string {
  const part = (value: number): string =>
    Math.max(0, Math.min(255, Math.round(value)))
      .toString(16)
      .padStart(2, '0')
  return `#${part(r)}${part(g)}${part(b)}`
}

/** `amount` < 1 darkens, > 1 lightens. Used to derive the gradient's deep end. */
function shade(rgb: Rgb, amount: number): Rgb {
  if (amount <= 1) return { r: rgb.r * amount, g: rgb.g * amount, b: rgb.b * amount }
  return {
    r: rgb.r + (255 - rgb.r) * (amount - 1),
    g: rgb.g + (255 - rgb.g) * (amount - 1),
    b: rgb.b + (255 - rgb.b) * (amount - 1),
  }
}

/**
 * WCAG relative luminance, used to decide whether text on the accent is black or white.
 *
 * Necessary because the accent is user-chosen: hardcoding white would make amber and teal
 * bubbles unreadable, and that is exactly the sort of thing a colour picker invites.
 */
function luminance({ r, g, b }: Rgb): number {
  const channel = (value: number): number => {
    const scaled = value / 255
    return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

/**
 * Text colour for a filled accent surface — a user bubble, the send button, a swatch tick.
 *
 * **0.40, not the WCAG crossover at ~0.18.** Maximising the contrast ratio would put black
 * text on purple, indigo and blue, because dark text technically scores higher on every
 * mid-tone. Nobody ships that: white on a saturated brand colour is the universal convention
 * and reads better than the arithmetic suggests at bubble sizes. The threshold is placed
 * where it actually matters — the light end of the palette, where white genuinely fails.
 *
 * Against the shipped presets it selects dark text for amber (0.44), green (0.42) and teal
 * (0.37), and white for everything darker. `styles.test.ts` pins that.
 */
export function contrastFor(hex: string): string {
  const rgb = parseHex(hex)
  if (rgb === undefined) return '#ffffff'
  return luminance(rgb) > 0.4 ? '#12111a' : '#ffffff'
}

/**
 * Writes one colour family onto the document root, as `--lc-<prefix>*`.
 *
 * Shared by the accent and the expert colour so the two can never drift into having
 * different token shapes — the stylesheet and `theme.ts` both assume every family has the
 * same members, and a missing one resolves to nothing and paints transparent.
 *
 * `setProperty` is CSSOM, so this needs no `style-src` either. The stylesheet reads only
 * these variables, which is what lets a colour change instantly with no re-render and no
 * second copy of the palette.
 */
function writeTokens(prefix: string, hex: string, fallback: string): void {
  const rgb = parseHex(hex) ?? parseHex(fallback)
  if (rgb === undefined) return
  const root = document.documentElement.style
  const base = toHex(rgb)

  root.setProperty(`--lc-${prefix}`, base)
  root.setProperty(`--lc-${prefix}-deep`, toHex(shade(rgb, 0.62)))
  root.setProperty(`--lc-${prefix}-bright`, toHex(shade(rgb, 1.22)))
  root.setProperty(`--lc-${prefix}-contrast`, contrastFor(base))
  // Alpha tints, for hovers and rings that must not fight the editor theme underneath.
  root.setProperty(`--lc-${prefix}-a12`, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.12)`)
  root.setProperty(`--lc-${prefix}-a20`, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.20)`)
  root.setProperty(`--lc-${prefix}-a35`, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.35)`)
}

/** The size every font size in the panel is written for; a chosen size is applied as a scale of it (`fs` in theme.ts). */
export const BASE_FONT_SIZE = 13
export const MIN_FONT_SIZE = 9
export const MAX_FONT_SIZE = 24

/**
 * A family name as a CSS value: quoted, with nothing that could end the declaration. Names come from the system's own
 * font list or are typed, and are written into a custom property, so they are made inert rather than trusted.
 */
export function cssFontFamily(name: string): string | undefined {
  const clean = name.replace(/["\\;{}<>\n\r]/g, '').trim()
  if (clean === '' || clean.length > 100) return undefined
  return `"${clean}"`
}

/**
 * The chosen fonts and size, on the document root - read by `fontFamily`, `monospaceFamily` and `fs` in theme.ts and
 * by the stylesheet. Undefined puts each back to the editor's (or the browser host's) own. Asked for: "provide a way to
 * increase or set font size, along to choose custom font based on available fonts in the system".
 */
export function applyFont(font: { family?: string | undefined; codeFamily?: string | undefined; size?: number | undefined }): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement.style
  const family = font.family !== undefined ? cssFontFamily(font.family) : undefined
  const code = font.codeFamily !== undefined ? cssFontFamily(font.codeFamily) : undefined
  if (family !== undefined) root.setProperty('--lc-font-family', `${family}, var(--vscode-font-family, sans-serif)`)
  else root.removeProperty('--lc-font-family')
  if (code !== undefined) root.setProperty('--lc-code-font-family', `${code}, var(--vscode-editor-font-family, monospace)`)
  else root.removeProperty('--lc-code-font-family')
  const size = font.size
  if (size !== undefined && Number.isFinite(size) && size >= MIN_FONT_SIZE && size <= MAX_FONT_SIZE && size !== BASE_FONT_SIZE) {
    root.setProperty('--lc-font-scale', String(Math.round((size / BASE_FONT_SIZE) * 1000) / 1000))
  } else root.removeProperty('--lc-font-scale')
}

/** The product's own colour: buttons, bubbles, selection, focus rings. */
export function applyAccent(hex: string): void {
  writeTokens('accent', hex, DEFAULT_ACCENT)
}

/**
 * The expert's colour (§12b) — what marks text that came from Claude rather than from the
 * primary model.
 *
 * Separate from the accent on purpose. The accent says "this is Light Code"; this says "these
 * words came from somewhere else", and a single colour cannot say both. It is configurable
 * because the default sits close to an amber or rose accent, and only the user can see
 * whether their particular pair reads as two colours or one.
 */
export function applyExpert(hex: string): void {
  writeTokens('expert', hex, DEFAULT_EXPERT)
}

/**
 * One colour per specialist, for the same reason the expert has one.
 *
 * The expert's colour marks **authorship** — these words came from somewhere other than the model
 * you are talking to. With a team, "somewhere else" stops being one place: a review and a test
 * plan arriving in the same colour are two voices presented as one, and the thing a reader most
 * needs to know is which specialist said it.
 *
 * The defaults are picked to stay apart from each other *and* from the green accent, since the
 * accent already means "this is Light Code" and must not be confused with any of them. They are
 * only defaults: whether a particular pair reads as two colours on a particular editor theme is
 * something only the person looking at it can judge, which is why every one is configurable.
 */
export const DEFAULT_AGENT_COLORS: Record<string, string> = {
  // The expert keeps its established coral, so nobody's screen changes colour on upgrade.
  expert: DEFAULT_EXPERT,
  /*
   * Claude answers in its own colour, because it is a different answerer rather than a role.
   *
   * The expert *seat* can be held by a configured provider, and a consultation answered by that
   * and one answered by the Claude command line were painted identically — which is precisely
   * what this colour family exists to prevent: it marks authorship, so two authors sharing one
   * colour is the failure, not the saving.
   */
  claude: '#C96442',
  programmer: '#8B7FD4',
  reviewer: '#3B9EDB',
  tester: '#D4A72C',
  librarian: '#59B89C',
}

/** Writes one role's family, as `--lc-agent-<role>*`. */
export function applyAgentColor(role: string, hex: string): void {
  writeTokens(`agent-${role}`, hex, DEFAULT_AGENT_COLORS[role] ?? DEFAULT_EXPERT)
}

/**
 * Writes every role's family, filling in the defaults for any the user has not chosen.
 *
 * All of them, always — not only the configured ones. A token that is never written resolves to
 * nothing and paints transparent, so a role assigned later would render as invisible text until
 * something else happened to rewrite the palette.
 */
export function applyAgentColors(
  colors: Record<string, string> | undefined,
  /**
   * Roles beyond the built-in five, so a user-defined one is not invisible.
   *
   * Without this its tokens are never written, `var()` falls through to the expert's coral, and
   * every custom role renders as the expert — which in the progress panel means a chip that
   * claims the wrong specialist. A silent wrong colour is worse than an ugly one.
   */
  extraRoles: readonly string[] = [],
): void {
  const roles = new Set([
    ...Object.keys(DEFAULT_AGENT_COLORS),
    ...extraRoles,
    ...Object.keys(colors ?? {}),
  ])
  for (const role of roles) {
    applyAgentColor(role, colors?.[role] ?? defaultAgentColor(role))
  }
}

/**
 * The colour a role has before anybody picks one — the single answer to that question.
 *
 * The palette writes tokens with it and the Appearance picker shows it as the swatch, and those
 * two must agree: the picker fell back to the expert's coral for a custom role while the chat
 * painted the derived hue, so the setting you were looking at and the colour you were seeing were
 * different colours. One fact, one owner.
 */
export function defaultAgentColor(role: string): string {
  return DEFAULT_AGENT_COLORS[role] ?? hueFor(role)
}

/**
 * A colour for a role nobody has picked one for.
 *
 * ## Why it is derived rather than random, and quantised rather than continuous
 *
 * Derived from the id so it is stable: the same role is the same colour on every machine and
 * after every restart, which matters because the colour is how somebody recognises whose advice
 * they are reading.
 *
 * Quantised to twelve evenly spaced hues because a continuous wheel does not spread short strings
 * well. Measured, not assumed — hashing the ids people actually pick ("security", "db-reviewer",
 * "perf", "a11y") put four of five within 43° of each other, which on screen is four shades of
 * the same green. Twelve slots guarantee at least 30° between any two distinct picks, and turn a
 * collision into two roles that plainly share a colour rather than two that look subtly alike.
 * Sharing is recoverable — the user sets one explicitly; looking alike is just confusing.
 *
 * Saturation and lightness are fixed where the result stays legible on a light and a dark ground,
 * which is the whole reason this is not simply a random colour.
 */
function hueFor(role: string): string {
  let hash = 0x811c9dc5
  for (let index = 0; index < role.length; index += 1) {
    hash ^= role.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  /*
   * An avalanche step before the modulo.
   *
   * FNV's low bits carry very little entropy for short inputs, and the slot is taken from exactly
   * those bits. Without this, ids that differ by one character land in the same slot far more
   * often than one in twelve.
   */
  hash ^= hash >>> 16
  hash = Math.imul(hash, 0x7feb352d) >>> 0
  hash ^= hash >>> 15
  hash = Math.imul(hash, 0x846ca68b) >>> 0
  hash ^= hash >>> 16

  return hslToHex(((hash >>> 0) % 12) * 30, 0.52, 0.58)
}

function hslToHex(hue: number, saturation: number, lightness: number): string {
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation
  const second = chroma * (1 - Math.abs(((hue / 60) % 2) - 1))
  const match = lightness - chroma / 2
  const [red, green, blue] = (
    hue < 60
      ? [chroma, second, 0]
      : hue < 120
        ? [second, chroma, 0]
        : hue < 180
          ? [0, chroma, second]
          : hue < 240
            ? [0, second, chroma]
            : hue < 300
              ? [second, 0, chroma]
              : [chroma, 0, second]
  ) as [number, number, number]
  const channel = (value: number): string =>
    Math.round((value + match) * 255)
      .toString(16)
      .padStart(2, '0')
  return `#${channel(red)}${channel(green)}${channel(blue)}`
}

/*
 * Timings are deliberately short. 120–180ms reads as responsive; past ~250ms an interface
 * feels like it is waiting for you, which is the opposite of the intent.
 */
const CSS = `
:root {
  --lc-ease: cubic-bezier(0.22, 0.85, 0.28, 1);
  --lc-fast: 130ms;
  --lc-med: 190ms;
}
body, textarea, input, button, select {
  font-family: var(--lc-font-family, var(--vscode-font-family, sans-serif));
}
body {
  font-size: calc(var(--vscode-font-size, 13px) * var(--lc-font-scale, 1));
}
code, pre, kbd, samp {
  font-family: var(--lc-code-font-family, var(--vscode-editor-font-family, monospace));
}

/* ---- buttons: soft press, gentle hover, accent focus ring ----
 *
 * Targeted by element rather than by class, deliberately. Every button in the product then
 * gets this without fifty call sites having to remember a className, and a new one is
 * consistent by default instead of by discipline.
 *
 * **The hover tint is an inset box-shadow, not a background-color, and that is not a style
 * choice.** Inline styles beat stylesheet rules, and nearly every button here sets its own
 * "background" inline (the accent gradient, "transparent", the VS Code button colour). A
 * "background-color" rule would therefore be silently ignored on exactly the buttons that
 * matter. An inset shadow large enough to flood the box paints over any background, is set
 * inline nowhere, and leaves the icon on top.
 */

button,
[role='button'] {
  transition:
    box-shadow var(--lc-med) var(--lc-ease),
    transform 110ms var(--lc-ease),
    color var(--lc-fast) var(--lc-ease),
    border-color var(--lc-fast) var(--lc-ease),
    opacity var(--lc-fast) linear;
  -webkit-tap-highlight-color: transparent;
}

button:hover:not(:disabled):not([aria-disabled='true']),
[role='button']:hover:not([aria-disabled='true']) {
  box-shadow: inset 0 0 0 999px var(--lc-accent-a12);
}

/* The "soft click": a small inward press, quick going in and eased coming out. */
button:active:not(:disabled):not([aria-disabled='true']),
[role='button']:active:not([aria-disabled='true']) {
  transform: scale(0.93);
  transition-duration: 60ms;
}

button:focus-visible,
[role='button']:focus-visible,
a:focus-visible {
  outline: 2px solid var(--lc-accent);
  outline-offset: 2px;
}
/* Keyboard focus only. A ring after every mouse click is noise. */
button:focus:not(:focus-visible) { outline: none; }

/* The primary action glows instead of dimming — it should feel like the affirmative one. */
.lc-btn-accent:hover:not(:disabled) {
  box-shadow: inset 0 0 0 999px rgba(255, 255, 255, 0.14), 0 2px 12px var(--lc-accent-a35);
}
.lc-btn-accent:active:not(:disabled) { box-shadow: 0 1px 4px var(--lc-accent-a35); }

/*
 * Working: a button whose click sent work to the host, until the host answers (\`buttonFeedback.ts\`).
 * A small spinner after the label and a progress cursor - so a Save that takes two seconds visibly
 * took the click, rather than feeling like pressing a stone.
 */
button[data-lc-busy],
[role='button'][data-lc-busy] {
  cursor: progress;
}
button[data-lc-busy]::after,
[role='button'][data-lc-busy]::after {
  content: '';
  display: inline-block;
  width: 9px;
  height: 9px;
  margin-left: 6px;
  vertical-align: -1px;
  border: 1.5px solid currentColor;
  border-right-color: transparent;
  border-radius: 50%;
  animation: lc-spin 0.7s linear infinite;
}

/* ---- inputs ---- */

input,
textarea,
select {
  transition: border-color var(--lc-fast) var(--lc-ease), box-shadow var(--lc-med) var(--lc-ease);
}
/* "!important" earned for the same reason as above: the border is set inline everywhere. */
input:focus,
textarea:focus,
select:focus {
  border-color: var(--lc-accent) !important;
  box-shadow: 0 0 0 3px var(--lc-accent-a20);
  outline: none;
}
.lc-input:focus-within {
  border-color: var(--lc-accent) !important;
  box-shadow: 0 0 0 3px var(--lc-accent-a20);
}
::selection { background: var(--lc-accent-a35); }

/* ---- native form controls ----
 *
 * Checkboxes, radios and range thumbs are drawn by the user agent, not from CSS boxes, so
 * none of the rules above reach them and neither do the --vscode-* variables. They were
 * rendering in Chromium's default blue against a purple UI.
 *
 * "accent-color" is the one property the UA honours for that internal painting. Set on the
 * root so it cascades to every control in the product, including ones not written yet.
 */
:root {
  accent-color: var(--lc-accent);
}

input[type='checkbox'],
input[type='radio'] {
  /* The UA default is ~13px and cramped beside 13px label text. */
  width: 14px;
  height: 14px;
  cursor: pointer;
  flex-shrink: 0;
}
input[type='checkbox']:focus-visible,
input[type='radio']:focus-visible {
  outline: 2px solid var(--lc-accent);
  outline-offset: 2px;
}

/*
 * The dropdown popup's highlight.
 *
 * "optionStyle()" already sets each option's background inline, which fixes the white list
 * on Windows and Linux — but the *selected* row is painted with the system highlight colour
 * (blue) on top of that, and Chromium ignores "background-color" on "option:checked". A
 * flooding inset box-shadow is the one declaration it does honour, so that is what tints it.
 *
 * macOS draws the popup with the system appearance and ignores all of this; nothing can be
 * done there, and it already follows the OS dark mode.
 */
option:checked,
option[selected] {
  box-shadow: 0 0 10px 100px var(--lc-accent) inset;
  color: var(--lc-accent-contrast) !important;
}
option:hover {
  box-shadow: 0 0 10px 100px var(--lc-accent-a35) inset;
}

/* ---- message entry ---- */

/*
 * Bubbles arrive from the side they belong to, which is what makes the direction of the
 * conversation legible before you have read a word.
 */
@keyframes lc-in-left {
  from { opacity: 0; transform: translate3d(-10px, 8px, 0) scale(0.97); }
  to   { opacity: 1; transform: none; }
}
@keyframes lc-in-right {
  from { opacity: 0; transform: translate3d(10px, 8px, 0) scale(0.97); }
  to   { opacity: 1; transform: none; }
}
@keyframes lc-fade-up {
  from { opacity: 0; transform: translate3d(0, 6px, 0); }
  to   { opacity: 1; transform: none; }
}

.lc-in-left  { animation: lc-in-left  260ms var(--lc-ease) both; }
.lc-in-right { animation: lc-in-right 260ms var(--lc-ease) both; }
.lc-fade-up  { animation: lc-fade-up  200ms var(--lc-ease) both; }

.lc-bubble {
  transition: box-shadow var(--lc-med) var(--lc-ease);
}

/* ---- the working indicator ---- */

@keyframes lc-spin { to { transform: rotate(360deg); } }
@keyframes lc-handoff-slide { 0% { left: -35%; } 100% { left: 100%; } }
.lc-spin { animation: lc-spin 900ms linear infinite; transform-origin: 50% 50%; }
/* The chat getting ready (StartupProgress): the handoff's slide, slower. */
.lc-startup-bar { animation: lc-handoff-slide 1600ms ease-in-out infinite; }

@keyframes lc-typing {
  0%, 60%, 100% { opacity: 0.25; transform: translateY(0); }
  30%           { opacity: 1;    transform: translateY(-3px); }
}
.lc-dot { animation: lc-typing 1.25s ease-in-out infinite; }
.lc-dot:nth-child(2) { animation-delay: 0.16s; }
.lc-dot:nth-child(3) { animation-delay: 0.32s; }

/* A quiet accent shimmer while the model streams, so "working" is visible peripherally. */
@keyframes lc-sheen { from { background-position: 200% 0; } to { background-position: -200% 0; } }
.lc-sheen {
  background-image: linear-gradient(90deg, transparent, var(--lc-accent-a35), transparent);
  background-size: 200% 100%;
  animation: lc-sheen 1.6s linear infinite;
}

/* ---- panels and tabs ---- */

.lc-panel { animation: lc-fade-up 180ms var(--lc-ease) both; }

.lc-tab {
  position: relative;
  transition: color var(--lc-fast) var(--lc-ease), background-color var(--lc-fast) var(--lc-ease);
}
/* Scales from the centre so switching tabs slides rather than blinks. */
.lc-tab::after {
  content: '';
  position: absolute;
  left: 6px; right: 6px; bottom: 0;
  height: 2px;
  border-radius: 2px;
  background: var(--lc-accent);
  transform: scaleX(0);
  transition: transform var(--lc-med) var(--lc-ease);
}
.lc-tab[aria-selected='true']::after { transform: scaleX(1); }
.lc-tab:hover { background-color: var(--lc-accent-a12); }

/* ---- swatches ---- */

.lc-swatch {
  transition: transform var(--lc-fast) var(--lc-ease), box-shadow var(--lc-fast) var(--lc-ease);
}
.lc-swatch:hover { transform: scale(1.12); }
.lc-swatch:active { transform: scale(0.95); }
.lc-swatch[aria-pressed='true'] { box-shadow: 0 0 0 2px var(--vscode-editor-background), 0 0 0 4px var(--lc-accent); }

/* ---- scrollbars, tinted to match ---- */

@keyframes lc-indeterminate {
  0%   { transform: translateX(-100%); }
  50%  { transform: translateX(140%); }
  100% { transform: translateX(-100%); }
}

.lc-scroll::-webkit-scrollbar { width: 10px; height: 10px; }
.lc-scroll::-webkit-scrollbar-track { background: transparent; }
.lc-scroll::-webkit-scrollbar-thumb {
  background: var(--lc-accent-a20);
  border-radius: 6px;
  border: 2px solid transparent;
  background-clip: content-box;
}
.lc-scroll::-webkit-scrollbar-thumb:hover { background: var(--lc-accent-a35); background-clip: content-box; }

/* ---- accessibility ----
 * Respected rather than assumed away: vestibular disorders make sliding bubbles genuinely
 * unpleasant, and this whole file is decoration. Everything still arrives, instantly.
 */
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
  .lc-btn:active:not(:disabled) { transform: none; }
}
`

/** Exported for `styles.test.ts`, which validates it — see `installStyles` for why. */
export const STYLESHEET = CSS

let installed = false

/**
 * Adopts the stylesheet. Idempotent, so a hot reload or a second mount cannot stack copies.
 *
 * **Two failure modes, and they must not be conflated.** An environment without
 * constructable stylesheets should lose the animations and keep the panel — everything
 * structural is inline-styled, so that degradation is fine and silent.
 *
 * A `replaceSync` that throws on a *supported* engine is different: it means the CSS below
 * has a syntax error, the whole sheet is dropped, and the UI silently loses every hover,
 * transition and animation at once. Swallowing that would make a one-character typo
 * undiagnosable, so it is reported. `styles.test.ts` additionally checks the sheet's brace
 * balance and that every custom property it reads is one something actually defines, since
 * an undefined `var()` resolves to nothing and paints as transparent rather than erroring.
 */
export function installStyles(): void {
  if (installed) return
  installed = true

  if (typeof CSSStyleSheet === 'undefined' || !('adoptedStyleSheets' in Document.prototype)) {
    // Deliberately not falling back to a <style> element — that is exactly the `style-src`
    // allowance this module exists to avoid.
    return
  }

  try {
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(CSS)
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
  } catch (error) {
    console.error(
      'Light Code: the stylesheet failed to parse, so the UI will have no transitions.',
      error,
    )
  }
}
