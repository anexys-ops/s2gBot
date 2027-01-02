import { useEffect, useState } from 'react'

export type Plateforme = 'prod' | 'test'

/** Lit la plateforme annoncée par GET /api/version ; « prod » tant que la réponse n'est pas connue. */
export function lirePlateforme(payload: unknown): Plateforme {
  return (payload as { plateforme?: unknown } | null)?.plateforme === 'test' ? 'test' : 'prod'
}

/**
 * Bandeau fixe en haut de toutes les pages de la plateforme de tests.
 * Rien n'est affiché en production.
 */
export default function BandeauPlateforme() {
  const [plateforme, setPlateforme] = useState<Plateforme>('prod')

  useEffect(() => {
    const ac = new AbortController()
    fetch('/api/version', { signal: ac.signal, headers: { Accept: 'application/json' } })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => setPlateforme(lirePlateforme(data)))
      .catch(() => undefined)
    return () => ac.abort()
  }, [])

  if (plateforme !== 'test') return null

  return (
    <div className="bandeau-plateforme" role="status">
      <strong>TEST</strong>
      <span>Plateforme de tests · v{__APP_VERSION__} · aucun mail n’est envoyé</span>
    </div>
  )
}
