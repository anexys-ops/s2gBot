import { NavLink } from 'react-router-dom'

const TABS = [
  { to: '/beton/pvs', label: 'PV de prélèvement' },
  { to: '/beton/reception', label: 'Réception' },
  { to: '/beton/ecrasement', label: 'Liste d’écrasement' },
  { to: '/beton/rapports', label: 'Rapports' },
  { to: '/beton/recap', label: 'Récapitulatif' },
  { to: '/beton/lieux', label: 'Lieux de prélèvement' },
  { to: '/beton/parametrage', label: 'Commentaires et lieux' },
]

/** Navigation commune aux fenêtres du module « Contrôle de béton ». */
export default function BetonTabs() {
  return (
    <nav className="beton-tabs no-print" aria-label="Contrôle de béton">
      {TABS.map((t) => (
        <NavLink key={t.to} to={t.to} className={({ isActive }) => `beton-tabs__tab${isActive ? ' beton-tabs__tab--active' : ''}`}>
          {t.label}
        </NavLink>
      ))}
    </nav>
  )
}
