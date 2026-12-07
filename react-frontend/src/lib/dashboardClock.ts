/** Date et heure du bandeau d'accueil : grégorien (fr) et hégirien (Umm al-Qura, fr et ar). */
export type DashboardClockParts = {
  time: string
  gregorian: string
  hijri: string
  hijriArabic: string
}

const TZ = 'Africa/Casablanca'

function capitalize(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s
}

export function dashboardClockParts(now: Date): DashboardClockParts {
  const time = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: TZ }).format(now)
  const gregorian = capitalize(
    new Intl.DateTimeFormat('fr-FR', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: TZ,
    }).format(now),
  )
  const hijriOpts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric', timeZone: TZ }
  let hijri = ''
  let hijriArabic = ''
  try {
    hijri = new Intl.DateTimeFormat('fr-FR-u-ca-islamic-umalqura', hijriOpts).format(now)
    hijriArabic = new Intl.DateTimeFormat('ar-MA-u-ca-islamic-umalqura-nu-arab', hijriOpts).format(now)
  } catch {
    hijri = ''
    hijriArabic = ''
  }
  return { time, gregorian, hijri, hijriArabic }
}
