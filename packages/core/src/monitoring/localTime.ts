/**
 * "12-Dec-2026 6:50 AM HKT": a time in this computer's zone, with the zone named (asked for: the alert index keeps UTC,
 * show local time). Fire Code's alert window writes the same shape and names zones the same way (\`ui/alerts.js\`).
 *
 * How the zone is named, the same for every country (asked for: "follow the same logic for any machine"):
 * 1. The zone. Windows' region (Fire Code gives every host LIGHT_CODE_REGION) lists that country's zones; the one at
 *    the offset in use is taken - this computer's own when it is among them. Reported: Windows' "China Standard Time" is
 *    Hong Kong's zone as well as Beijing's and reads as Asia/Shanghai, so a Hong Kong machine showed CST. A region with
 *    no zone at this offset (a laptop set to another country's time) changes nothing.
 * 2. Its name in that country's own English ("en-HK" says HKT, "en-ZA" SAST, "en-AU" AEDT), then a few other English
 *    locales, then \`ZONE_NAMES\` for names no locale carries (JST, KST, China's CST), then the offset ("GMT+8").
 */
export const ZONE_NAMES: Record<string, string> = {
  'Asia/Hong_Kong': 'HKT', 'Asia/Macau': 'CST', 'Asia/Shanghai': 'CST', 'Asia/Taipei': 'CST', 'Asia/Singapore': 'SGT',
  'Asia/Kuala_Lumpur': 'MYT', 'Asia/Manila': 'PHT', 'Asia/Tokyo': 'JST', 'Asia/Seoul': 'KST', 'Asia/Kolkata': 'IST',
  'Asia/Calcutta': 'IST', 'Asia/Colombo': 'IST', 'Asia/Jakarta': 'WIB', 'Asia/Bangkok': 'ICT', 'Asia/Ho_Chi_Minh': 'ICT',
  'Asia/Saigon': 'ICT', 'Asia/Dubai': 'GST', 'Asia/Karachi': 'PKT', 'Asia/Dhaka': 'BST', 'Asia/Kathmandu': 'NPT',
  'Asia/Katmandu': 'NPT', 'Asia/Riyadh': 'AST', 'Asia/Qatar': 'AST', 'Asia/Bahrain': 'AST', 'Asia/Kuwait': 'AST',
  'Europe/Moscow': 'MSK', 'Europe/Istanbul': 'TRT', 'America/Sao_Paulo': 'BRT', 'America/Argentina/Buenos_Aires': 'ART',
  'America/Buenos_Aires': 'ART', 'America/Bogota': 'COT', 'America/Lima': 'PET', 'America/Caracas': 'VET',
}

const LOCALES = ['en-US', 'en-GB', 'en-HK', 'en-IN', 'en-AU', 'en-NZ', 'en-ZA', 'en-SG', 'en-IE']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** The zone's offset from UTC in minutes at that moment (480 for UTC+8). */
function offsetMinutes(d: Date, timeZone?: string): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(d)
  const part = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0)
  const local = Date.UTC(part('year'), part('month') - 1, part('day'), part('hour') % 24, part('minute'))
  return Math.round((local - Math.floor(d.getTime() / 60_000) * 60_000) / 60_000)
}

/** The country's zones, as the runtime knows them (`getTimeZones()`, or the older `timeZones`); none for an unknown one. */
export function regionZones(region: string): string[] {
  try {
    const locale = new Intl.Locale(`und-${region.toUpperCase()}`) as Intl.Locale & { getTimeZones?: () => string[]; timeZones?: string[] }
    return locale.getTimeZones?.() ?? locale.timeZones ?? []
  } catch {
    return []
  }
}

function nameIn(locale: string, d: Date, timeZone?: string): string {
  try {
    return new Intl.DateTimeFormat(locale, { timeZoneName: 'short', ...(timeZone ? { timeZone } : {}) }).formatToParts(d).find((p) => p.type === 'timeZoneName')?.value ?? ''
  } catch {
    return ''
  }
}

const numeric = (n: string) => !n || /^(GMT|UTC)([+-]|$)/.test(n)

/** The zone's short name at that moment ("HKT"; "BST" in a British summer). `region`: Windows' own, else LIGHT_CODE_REGION. */
export function zoneShortName(d: Date, timeZone?: string, region: string | undefined = process.env['LIGHT_CODE_REGION']): string {
  const here = timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? ''
  const code = /^[A-Za-z]{2}$/.test(region ?? '') ? region!.toUpperCase() : undefined
  let zone = here
  if (code !== undefined) {
    const offset = offsetMinutes(d, timeZone)
    const theirs = regionZones(code)
    if (!theirs.includes(here)) zone = theirs.find((z) => offsetMinutes(d, z) === offset) ?? here
  }
  for (const locale of [...(code !== undefined ? [`en-${code}`] : []), ...LOCALES]) {
    const n = nameIn(locale, d, zone || undefined)
    if (!numeric(n)) return n
  }
  return ZONE_NAMES[zone] ?? (nameIn('en-US', d, zone || undefined) || 'UTC')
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
