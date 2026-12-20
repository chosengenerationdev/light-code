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
const LOCALES = ['en-US', 'en-GB', 'en-HK', 'en-IN', 'en-AU', 'en-NZ', 'en-ZA', 'en-SG']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function nameIn(locale: string, d: Date, timeZone?: string): string {
  try {
    return new Intl.DateTimeFormat(locale, { timeZoneName: 'short', ...(timeZone ? { timeZone } : {}) }).formatToParts(d).find((p) => p.type === 'timeZoneName')?.value ?? ''
  } catch {
    return ''
  }
}

/** The zone's short name at that moment ("HKT"; "BST" in a British summer). */
export function zoneShortName(d: Date, timeZone?: string): string {
  const zone = timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone
  for (const locale of LOCALES) {
    const n = nameIn(locale, d, timeZone)
    if (n && !/^(GMT|UTC)([+-]|$)/.test(n)) return n
  }
  return ZONE_NAMES[zone ?? ''] ?? (nameIn('en-US', d, timeZone) || 'UTC')
}

/** "12-Dec-2026 6:50 AM HKT"; \`timeZone\` for tests, else this computer's. Empty for an impossible time. */
export function localAlertTime(ms: number, timeZone?: string): string {
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return ''
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(d)
  const part = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0)
  const hour = part('hour') % 24
  return `${String(part('day')).padStart(2, '0')}-${MONTHS[part('month') - 1]}-${part('year')} ${hour % 12 || 12}:${String(part('minute')).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'} ${zoneShortName(d, timeZone)}`
}
