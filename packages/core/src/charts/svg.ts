import type { ChartSpec } from './types.js'

/**
 * A chart as an SVG document of its own, for a file: `save_picture`, and the panel's Save buttons.
 *
 * The panel's own drawing (`ui/src/charts/Chart.tsx`) is made of the editor's colour variables and relies on the HTML
 * around it for its title, legend and numbers, so it is not a picture once taken out of the page. This one carries all
 * of it, in fixed colours on white, for a document, a slide or an email. Every string is escaped, as in
 * `diagrams/svg.ts`: nothing a model wrote becomes markup.
 */

const FONT = "'Segoe UI', Helvetica, Arial, sans-serif"
const TEXT = '#1f2933'
const MUTED = '#5b6b7a'
const GRID = '#dde3e9'
/** Told apart by lightness as well as hue, so they still separate for someone who cannot see one of the hues. */
const SERIES = ['#3b6fb6', '#e08a2e', '#3f9a6b', '#c94f4f', '#7b61b8', '#2a9db0', '#b5862b', '#d0719f', '#6b7785', '#8fae3c', '#1f4e79', '#a35a2a']

const WIDTH = 900

export interface ChartPicture {
  svg: string
  width: number
  height: number
}

const escape = (value: string): string =>
  value
    // Characters XML does not allow at all would make the whole file unreadable.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

const n = (value: number): string => String(Math.round(value * 100) / 100)

/** Grouped digits, no more decimals than the value needs. */
export function chartNumber(value: number): string {
  const digits = Number.isInteger(value) ? 0 : Math.abs(value) < 1 ? 3 : 2
  return value.toLocaleString('en-US', { maximumFractionDigits: digits })
}

const textWidth = (value: string, size: number): number => value.length * size * 0.56
const clip = (value: string, width: number, size: number): string => {
  const room = Math.max(1, Math.floor(width / (size * 0.56)))
  return value.length <= room ? value : `${value.slice(0, Math.max(1, room - 1))}…`
}

function text(x: number, y: number, value: string, size: number, options: { fill?: string; anchor?: 'start' | 'middle' | 'end'; weight?: number; transform?: string } = {}): string {
  return (
    `<text x="${n(x)}" y="${n(y)}" font-size="${String(size)}" fill="${options.fill ?? TEXT}"` +
    (options.anchor !== undefined ? ` text-anchor="${options.anchor}"` : '') +
    (options.weight !== undefined ? ` font-weight="${String(options.weight)}"` : '') +
    (options.transform !== undefined ? ` transform="${options.transform}"` : '') +
    `>${escape(value)}</text>`
  )
}

function wrap(value: string, width: number, size: number): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of value.split(/\s+/)) {
    if (line.length > 0 && textWidth(`${line} ${word}`, size) > width) {
      lines.push(line)
      line = word
    } else line = line.length > 0 ? `${line} ${word}` : word
  }
  if (line.length > 0) lines.push(line)
  return lines.slice(0, 4)
}

function niceStep(range: number): number {
  const rough = range / 5
  const magnitude = 10 ** Math.floor(Math.log10(rough))
  const share = rough / magnitude
  return (share <= 1 ? 1 : share <= 2 ? 2 : share <= 5 ? 5 : 10) * magnitude
}

export function chartSvg(chart: ChartSpec): ChartPicture {
  const parts: string[] = []
  let top = 24
  if (chart.title !== undefined && chart.title.length > 0) {
    for (const line of wrap(chart.title, WIDTH - 48, 20)) {
      parts.push(text(24, top + 14, line, 20, { weight: 600 }))
      top += 26
    }
    top += 8
  }
  const drawn = chart.type === 'pie' ? pie(chart, top) : plot(chart, top)
  parts.push(drawn.svg)
  let bottom = drawn.bottom
  if (chart.note !== undefined && chart.note.length > 0) {
    bottom += 10
    for (const line of wrap(chart.note, WIDTH - 48, 12)) {
      parts.push(text(24, bottom + 10, line, 12, { fill: MUTED }))
      bottom += 17
    }
  }
  const height = Math.ceil(bottom + 18)
  return {
    width: WIDTH,
    height,
    svg:
      `<svg xmlns="http://www.w3.org/2000/svg" width="${String(WIDTH)}" height="${String(height)}" viewBox="0 0 ${String(WIDTH)} ${String(height)}" font-family="${FONT}">` +
      `<rect width="100%" height="100%" fill="#ffffff"/>${parts.join('')}</svg>`,
  }
}

function plot(chart: ChartSpec, startY: number): { svg: string; bottom: number } {
  const out: string[] = []
  let top = startY
  if (chart.series.length > 1) {
    let x = 24
    for (const [index, series] of chart.series.entries()) {
      const label = clip(series.name, 220, 13)
      const width = textWidth(label, 13) + 34
      if (x + width > WIDTH - 24 && x > 24) {
        x = 24
        top += 22
      }
      out.push(`<rect x="${n(x)}" y="${n(top)}" width="12" height="12" rx="3" fill="${SERIES[index % SERIES.length] ?? ''}"/>`, text(x + 18, top + 11, label, 13))
      x += width
    }
    top += 32
  }

  const values = chart.series.flatMap((series) => series.values)
  const stacked = chart.type === 'stackedBar'
  const sums = chart.categories.map((_, i) => chart.series.reduce((sum, series) => sum + (series.values[i] ?? 0), 0))
  let max = Math.max(0, ...(stacked ? sums : values))
  const min = Math.min(0, ...values)
  if (max === min) max = min + 1
  const step = niceStep(max - min)
  const low = Math.floor(min / step + 1e-9) * step
  const high = Math.ceil(max / step - 1e-9) * step
  const ticks = Array.from({ length: Math.round((high - low) / step) + 1 }, (_, i) => Number((low + i * step).toFixed(10)))

  const left = 34 + Math.max(...ticks.map((tick) => textWidth(chartNumber(tick), 12))) + (chart.yLabel !== undefined ? 22 : 0)
  const right = WIDTH - 24
  const height = 330
  const plotTop = top + 8
  const base = plotTop + height
  const y = (value: number): number => base - ((value - low) / (high - low)) * height
  for (const tick of ticks) {
    out.push(
      `<line x1="${n(left)}" x2="${n(right)}" y1="${n(y(tick))}" y2="${n(y(tick))}" stroke="${tick === 0 ? MUTED : GRID}" stroke-width="1"/>`,
      text(left - 8, y(tick) + 4, chartNumber(tick), 12, { fill: MUTED, anchor: 'end' }),
    )
  }

  const slot = (right - left) / chart.categories.length
  const centre = (index: number): number => left + slot * index + slot / 2
  const colour = (index: number): string => SERIES[index % SERIES.length] ?? ''
  // A value over each bar or point while there is room for it: in a picture there is nothing to hover.
  const roomForValues = !stacked && (chart.series.length === 1 || chart.type === 'groupedBar')
  if (chart.type === 'line' || chart.type === 'multiLine') {
    for (const [s, series] of chart.series.entries()) {
      out.push(`<polyline points="${series.values.map((value, i) => `${n(centre(i))},${n(y(value))}`).join(' ')}" fill="none" stroke="${colour(s)}" stroke-width="2.5" stroke-linejoin="round"/>`)
      if (slot > 8) for (const [i, value] of series.values.entries()) out.push(`<circle cx="${n(centre(i))}" cy="${n(y(value))}" r="3.5" fill="${colour(s)}"/>`)
      if (roomForValues) {
        for (const [i, value] of series.values.entries()) if (textWidth(chartNumber(value), 12) < slot - 4) out.push(text(centre(i), y(value) - 9, chartNumber(value), 12, { anchor: 'middle' }))
      }
    }
  } else {
    const inner = slot * 0.72
    const grouped = !stacked && chart.series.length > 1
    const band = grouped ? inner / chart.series.length : inner
    for (const i of chart.categories.keys()) {
      let stack = 0
      for (const [s, series] of chart.series.entries()) {
        const value = series.values[i] ?? 0
        const from = stacked ? stack : 0
        stack += value
        const upper = y(Math.max(from, from + value))
        const lower = y(Math.min(from, from + value))
        const x = centre(i) - inner / 2 + (grouped ? band * s : 0)
        out.push(`<rect x="${n(x)}" y="${n(upper)}" width="${n(Math.max(1, band - (grouped && band > 4 ? 2 : 0)))}" height="${n(lower - upper)}" fill="${colour(s)}"/>`)
        if (roomForValues && textWidth(chartNumber(value), 12) < band) out.push(text(x + band / 2, value < 0 ? lower + 14 : upper - 6, chartNumber(value), 12, { anchor: 'middle' }))
      }
      if (stacked && textWidth(chartNumber(stack), 12) < slot - 4) out.push(text(centre(i), y(stack) - 6, chartNumber(stack), 12, { anchor: 'middle' }))
    }
  }

  // Labels level while they fit, slanted when they do not, and thinned only when even slanted ones would touch.
  const longest = Math.max(...chart.categories.map((category) => textWidth(category, 12)))
  const slanted = longest > slot - 6
  const every = slanted ? Math.ceil(18 / slot) : 1
  for (const [i, category] of chart.categories.entries()) {
    if (i % every !== 0) continue
    out.push(
      slanted
        ? text(centre(i) + 4, base + 16, clip(category, 150, 12), 12, { anchor: 'end', fill: MUTED, transform: `rotate(-38 ${n(centre(i) + 4)} ${n(base + 16)})` })
        : text(centre(i), base + 19, category, 12, { anchor: 'middle', fill: MUTED }),
    )
  }
  let bottom = base + (slanted ? 24 + Math.min(longest, 150) * 0.62 : 28)
  if (chart.xLabel !== undefined) {
    out.push(text((left + right) / 2, bottom + 14, chart.xLabel, 13, { anchor: 'middle', fill: MUTED }))
    bottom += 22
  }
  if (chart.yLabel !== undefined) {
    const middle = plotTop + height / 2
    out.push(text(24, middle, clip(chart.yLabel, height, 13), 13, { anchor: 'middle', fill: MUTED, transform: `rotate(-90 24 ${n(middle)})` }))
  }
  return { svg: out.join(''), bottom }
}

function pie(chart: ChartSpec, startY: number): { svg: string; bottom: number } {
  const values = chart.series[0]?.values ?? []
  const total = values.reduce((sum, value) => sum + value, 0)
  const radius = 150
  const cx = 220
  const cy = startY + radius + 10
  const out: string[] = []
  if (total === 0) out.push(text(cx, cy, 'Every value is zero', 14, { anchor: 'middle', fill: MUTED }))
  let angle = -Math.PI / 2
  for (const [i, value] of values.entries()) {
    if (value <= 0) continue
    const sweep = (value / total) * Math.PI * 2
    const colour = SERIES[i % SERIES.length] ?? ''
    if (sweep >= Math.PI * 2 - 1e-9) out.push(`<circle cx="${n(cx)}" cy="${n(cy)}" r="${String(radius)}" fill="${colour}"/>`)
    else {
      const point = (a: number): string => `${n(cx + radius * Math.cos(a))} ${n(cy + radius * Math.sin(a))}`
      out.push(
        `<path d="M ${n(cx)} ${n(cy)} L ${point(angle)} A ${String(radius)} ${String(radius)} 0 ${sweep > Math.PI ? '1' : '0'} 1 ${point(angle + sweep)} Z" fill="${colour}" stroke="#ffffff" stroke-width="1.5"/>`,
      )
    }
    angle += sweep
  }
  // The names and numbers beside it: a slice cannot be hovered in a picture.
  let y = startY + 16
  for (const [i, category] of chart.categories.entries()) {
    const value = values[i] ?? 0
    const share = total === 0 ? '' : ` (${((value / total) * 100).toFixed(1)}%)`
    out.push(
      `<rect x="430" y="${n(y - 11)}" width="12" height="12" rx="3" fill="${SERIES[i % SERIES.length] ?? ''}"/>`,
      text(450, y, clip(category, 250, 13), 13),
      text(WIDTH - 24, y, `${chartNumber(value)}${share}`, 13, { anchor: 'end', fill: MUTED }),
    )
    y += 23
  }
  return { svg: out.join(''), bottom: Math.max(cy + radius, y - 12) + 8 }
}
