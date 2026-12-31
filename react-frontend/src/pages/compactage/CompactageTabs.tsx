import { NavLink } from 'react-router-dom'

const TABS = [
  { to: '/compactage/pvs', label: 'PV de compactage' },
  { to: '/compactage/rapports', label: 'Rapports de compactage' },
  { to: '/compactage/parametrage', label: 'Paramétrage' },
]

/** Navigation commune aux fenêtres du module « Essai de compactage ». */
export default function CompactageTabs() {
  return (
    <nav className="beton-tabs no-print" aria-label="Essai de compactage">
      {TABS.map((t) => <NavLink key={t.to} to={t.to} className={({ isActive }) => `beton-tabs__tab${isActive ? ' beton-tabs__tab--active' : ''}`}>{t.label}</NavLink>)}
    </nav>
  )
}
