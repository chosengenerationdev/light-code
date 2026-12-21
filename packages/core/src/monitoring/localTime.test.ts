import { describe, expect, it } from 'vitest'
import { localAlertTime, zoneShortName } from './localTime.js'

describe('an alert time in local time', () => {
  const at = Date.UTC(2026, 11, 11, 22, 50, 0)

  it('reads as 12-Dec-2026 6:50 AM HKT in Hong Kong, from the UTC the index keeps', () => {
    expect(localAlertTime(at, 'Asia/Hong_Kong')).toBe('12-Dec-2026 6:50 AM HKT')
  })

  it('names other zones by their usual short name, and falls back to the offset', () => {
    expect(localAlertTime(at, 'Asia/Kolkata')).toBe('12-Dec-2026 4:20 AM IST')
    expect(localAlertTime(at, 'America/New_York')).toBe('11-Dec-2026 5:50 PM EST')
    expect(localAlertTime(at, 'Asia/Singapore')).toBe('12-Dec-2026 6:50 AM SGT')
    expect(zoneShortName(new Date(Date.UTC(2026, 6, 1)), 'Europe/London')).toBe('BST')
    expect(localAlertTime(at, 'Etc/GMT-3')).toMatch(/^12-Dec-2026 1:50 AM (GMT\+3|\+03)$/)
  })

  // Reported: "it shows CST where it is supposed to show HKT" - Windows' China Standard Time is Hong Kong's zone too.
  it("names Hong Kong's zone HKT from Windows' region, though the zone reads as Asia/Shanghai", () => {
    expect(localAlertTime(at, 'Asia/Shanghai', 'HK')).toBe('12-Dec-2026 6:50 AM HKT')
    expect(localAlertTime(at, 'Asia/Shanghai', 'CN')).toBe('12-Dec-2026 6:50 AM CST')
    expect(localAlertTime(at, 'Asia/Shanghai', 'SG')).toBe('12-Dec-2026 6:50 AM SGT')
    // A region whose zone is not the one in use changes nothing: a Hong Kong laptop set to London time is not HKT.
    expect(localAlertTime(at, 'Europe/London', 'HK')).toBe('11-Dec-2026 10:50 PM GMT')
    expect(localAlertTime(at, 'Asia/Kolkata', 'in')).toBe('12-Dec-2026 4:20 AM IST')
  })

  // Asked for: the same for Singapore, Tokyo and London machines. London has two names a year.
  it('names Singapore SGT, Tokyo JST and London GMT or BST, with or without the region', () => {
    const summer = Date.UTC(2026, 6, 1, 9, 0)
    for (const region of ['SG', undefined]) expect(localAlertTime(at, 'Asia/Singapore', region)).toBe('12-Dec-2026 6:50 AM SGT')
    for (const region of ['JP', undefined]) expect(localAlertTime(at, 'Asia/Tokyo', region)).toBe('12-Dec-2026 7:50 AM JST')
    for (const region of ['GB', undefined]) {
      expect(localAlertTime(at, 'Europe/London', region)).toBe('11-Dec-2026 10:50 PM GMT')
      expect(localAlertTime(summer, 'Europe/London', region)).toBe('01-Jul-2026 10:00 AM BST')
    }
    expect(localAlertTime(summer, 'Europe/Dublin', 'IE')).toBe('01-Jul-2026 10:00 AM IST')
    // A Singapore-region machine whose zone reads as another UTC+8 one is still SGT.
    expect(localAlertTime(at, 'Asia/Shanghai', 'SG')).toBe('12-Dec-2026 6:50 AM SGT')
  })

  // Asked for: "follow the same logic for any machine" - no country list; the region's own zones and English.
  it('names any country from its region, by its own zones and its own English', () => {
    const summer = Date.UTC(2026, 6, 1, 9, 0)
    expect(localAlertTime(at, 'Africa/Johannesburg', 'ZA')).toBe('12-Dec-2026 12:50 AM SAST')
    expect(localAlertTime(at, 'Australia/Sydney', 'AU')).toBe('12-Dec-2026 9:50 AM AEDT')
    expect(localAlertTime(summer, 'Australia/Sydney', 'AU')).toBe('01-Jul-2026 7:00 PM AEST')
    expect(localAlertTime(at, 'Africa/Nairobi', 'KE')).toBe('12-Dec-2026 1:50 AM EAT')
    expect(localAlertTime(at, 'Europe/Berlin', 'DE')).toBe('11-Dec-2026 11:50 PM CET')
    expect(localAlertTime(at, 'America/Sao_Paulo', 'BR')).toBe('11-Dec-2026 7:50 PM BRT')
    expect(localAlertTime(at, 'Asia/Seoul', 'KR')).toBe('12-Dec-2026 7:50 AM KST')
    // A region with several zones keeps this computer's own; one whose zones are all elsewhere changes nothing.
    expect(localAlertTime(at, 'America/Chicago', 'US')).toBe('11-Dec-2026 4:50 PM CST')
    expect(localAlertTime(at, 'Asia/Kolkata', 'US')).toBe('12-Dec-2026 4:20 AM IST')
    expect(localAlertTime(at, 'Asia/Shanghai', 'XX')).toBe('12-Dec-2026 6:50 AM CST')
  })

  it('writes noon and midnight as 12', () => {
    expect(localAlertTime(Date.UTC(2026, 0, 1, 0, 5), 'UTC')).toBe('01-Jan-2026 12:05 AM UTC')
    expect(localAlertTime(Date.UTC(2026, 0, 1, 12, 5), 'UTC')).toBe('01-Jan-2026 12:05 PM UTC')
  })
})
