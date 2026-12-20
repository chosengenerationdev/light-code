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

  it('writes noon and midnight as 12', () => {
    expect(localAlertTime(Date.UTC(2026, 0, 1, 0, 5), 'UTC')).toBe('01-Jan-2026 12:05 AM UTC')
    expect(localAlertTime(Date.UTC(2026, 0, 1, 12, 5), 'UTC')).toBe('01-Jan-2026 12:05 PM UTC')
  })
})
