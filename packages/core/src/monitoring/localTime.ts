/**
 * "12-Dec-2026 6:50 AM HKT": a time in this computer's zone, with the zone named (asked for: the alert index keeps UTC,
 * show local time). Fire Code's alert window writes the same shape (\`ui/alerts.js\` \`localStamp\`).
 *
 * The zone's short name depends on the locale asked, and most give only "GMT+8", so several English locales are tried,
 * then a table; the numeric form when none knows it.
 */
const ZONE_NAMES: Record<string, string> = {
  'Asia/Hong_Kong': 'HKT', 'Asia/Singapore': 'SGT', 'Asia/Kuala_Lumpur': 'MYT', 'Asia/Shanghai': 'CST', 'Asia/Taipei': 'CST',
  'Asia/Tokyo': 'JST', 'Asia/Seoul': 'KST', 'Asia/Kolkata': 'IST', 'Asia/Calcutta': 'IST', 'Asia/Manila': 'PHT',
  'Asia/Jakarta': 'WIB', 'Asia/Bangkok': 'ICT', 'Asia/Dubai': 'GST', 'Asia/Karachi': 'PKT', 'Asia/Dhaka': 'BST',
}
/**
 * The zone's name in Windows' own region, when the region has one at the offset in use (reported: "it shows CST where it
 * is supposed to show HKT" - Windows' "China Standard Time" is Hong Kong's zone as well as Beijing's, read as
 * Asia/Shanghai). Fire Code gives every host the region as LIGHT_CODE_REGION. Kept the same as ui/alerts.js.
 */
export const REGION_ZONES: Record<string, readonly [number, string]> = {
  HK: [480, 'HKT'], MO: [480, 'CST'], CN: [480, 'CST'], TW: [480, 'CST'], SG: [480, 'SGT'], MY: [480, 'MYT'], PH: [480, 'PHT'],
  IN: [330, 'IST'], LK: [330, 'IST'], JP: [540, 'JST'], KR: [540, 'KST'], ID: [420, 'WIB'], TH: [420, 'ICT'], VN: [420, 'ICT'],
  AE: [240, 'GST'], PK: [300, 'PKT'], BD: [360, 'BST'],
}

/** The zone's offset from UTC in minutes at that moment (480 for UTC+8). */
function offsetMinutes(d: Date, timeZone?: string): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(d)
  const part = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0)
  const local = Date.UTC(part('year'), part('month') - 1, part('day'), part('hour') % 24, part('minute'))
  return Math.round((local - Math.floor(d.getTime() / 60_000) * 60_000) / 60_000)
}

const LOCALES = ['en-US', 'en-GB', 'en-HK', 'en-IN', 'en-AU', 'en-NZ', 'en-ZA', 'en-SG']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function nameIn(locale: string, d: Date, timeZone?: string): string {
  try {
    return new Intl.DateTimeFormat(locale, { timeZoneName: 'short', ...(timeZone ? { timeZone } : {}) }).formatToParts(d).find((p) => p.type === 'timeZoneName')?.value ?? ''
  } catch {
    return ''
  }
}

/** The zone's short name at that moment ("HKT"; "BST" in a British summer). `region`: Windows' own, else LIGHT_CODE_REGION. */
export function zoneShortName(d: Date, timeZone?: string, region: string | undefined = process.env['LIGHT_CODE_REGION']): string {
  const byRegion = region !== undefined ? REGION_ZONES[region.toUpperCase()] : undefined
  if (byRegion !== undefined && byRegion[0] === offsetMinutes(d, timeZone)) return byRegion[1]
  const zone = timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone
  for (const locale of LOCALES) {
    const n = nameIn(locale, d, timeZone)
    if (n && !/^(GMT|UTC)([+-]|$)/.test(n)) return n
  }
  return ZONE_NAMES[zone ?? ''] ?? (nameIn('en-US', d, timeZone) || 'UTC')
}

/** "12-Dec-2026 6:50 AM HKT"; \`timeZone\` for tests, else this computer's. Empty for an impossible time. */
export function localAlertTime(ms: number, timeZone?: string, region?: string): string {
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return ''
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(d)
  const part = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0)
  const hour = part('hour') % 24
  return `${String(part('day')).padStart(2, '0')}-${MONTHS[part('month') - 1]}-${part('year')} ${hour % 12 || 12}:${String(part('minute')).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'} ${zoneShortName(d, timeZone, region ?? process.env['LIGHT_CODE_REGION'])}`
}
