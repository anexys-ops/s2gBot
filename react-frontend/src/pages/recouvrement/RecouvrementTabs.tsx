import { NavLink } from 'react-router-dom'

const TABS = [
  { to: '/facturation/suivi', label: 'Factures' },
  { to: '/recouvrement', label: 'Recouvrement' },
  { to: '/reglements-clients', label: 'Règlements' },
]

/** Navigation commune aux fenêtres Facturation / Recouvrement / Règlement. */
export default function RecouvrementTabs() {
  return (
    <nav className="beton-tabs no-print" aria-label="Facturation, recouvrement et règlement">
      {TABS.map((t) => <NavLink key={t.to} to={t.to} className={({ isActive }) => `beton-tabs__tab${isActive ? ' beton-tabs__tab--active' : ''}`}>{t.label}</NavLink>)}
    </nav>
  )
}

export const dh = (n: number) => n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
