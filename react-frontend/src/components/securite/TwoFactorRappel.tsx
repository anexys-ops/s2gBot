import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../../contexts/AuthContext'
import { formatAppDate } from '../../lib/appLocale'

/** Bandeau de rappel pendant le délai de mise en place de la double authentification. */
export default function TwoFactorRappel() {
  const { user } = useAuth()
  const { pathname } = useLocation()
  const etat = user?.two_factor
  if (!etat || etat.active || !etat.echeance || pathname === '/securite') return null
  const j = etat.jours_restants ?? 0
  return (
    <div className="two-factor-rappel no-print" role="status">
      <span>
        Double authentification à activer avant le <strong>{formatAppDate(etat.echeance.slice(0, 10))}</strong>
        {j > 0 ? ` — ${j} jour${j > 1 ? 's' : ''} restant${j > 1 ? 's' : ''}` : ' — dernier jour'}. Passé ce délai, elle sera imposée à la connexion.
      </span>
      <Link to="/securite" className="btn btn-primary btn-sm">Activer maintenant</Link>
    </div>
  )
}
