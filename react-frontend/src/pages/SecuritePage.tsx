import { useState } from 'react'
import { authApi, type TwoFactorSetup } from '../api/client'
import { useAuth } from '../contexts/AuthContext'
import ModuleEntityShell from '../components/module/ModuleEntityShell'
import { TwoFactorCodesSecours, TwoFactorQr } from '../components/securite/TwoFactorQr'
import { formatAppDate } from '../lib/appLocale'

/** Mon compte — sécurité : activation de la double authentification pendant le délai de mise en place. */
export default function SecuritePage() {
  const { user, refreshUser } = useAuth()
  const [setup, setSetup] = useState<TwoFactorSetup | null>(null)
  const [code, setCode] = useState('')
  const [codes, setCodes] = useState<string[] | null>(null)
  const [erreur, setErreur] = useState('')
  const [occupe, setOccupe] = useState(false)
  const etat = user?.two_factor

  const lancer = async (fn: () => Promise<void>) => {
    setErreur(''); setOccupe(true)
    try { await fn() } catch (e) { setErreur(e instanceof Error ? e.message : 'Action impossible.') } finally { setOccupe(false) }
  }
  const commencer = () => lancer(async () => setSetup(await authApi.twoFactorSetup()))
  const confirmer = () => lancer(async () => {
    const res = await authApi.twoFactorConfirm(code.trim())
    setCodes(res.recovery_codes); setSetup(null); setCode('')
    await refreshUser()
  })

  return (
    <ModuleEntityShell
      breadcrumbs={[{ label: 'Accueil', to: '/' }, { label: 'Mon compte' }, { label: 'Sécurité' }]}
      moduleBarLabel="Mon compte"
      title="Double authentification"
      subtitle="En plus du mot de passe, un code à 6 chiffres de votre téléphone est demandé à chaque connexion."
    >
      <section className="card" style={{ padding: '1rem', maxWidth: '40rem' }}>
        {codes ? <TwoFactorCodesSecours codes={codes} /> : null}
        {etat?.active ? (
          <p className="beton-message" role="status">La double authentification est activée sur votre compte. Téléphone perdu ou changé : demandez à un administrateur de la remettre à zéro.</p>
        ) : (
          <>
            <p>
              {etat?.echeance
                ? `Elle doit être activée avant le ${formatAppDate(etat.echeance.slice(0, 10))} (${etat.jours_restants} jour${(etat.jours_restants ?? 0) > 1 ? 's' : ''} restant${(etat.jours_restants ?? 0) > 1 ? 's' : ''}). Passé ce délai, la connexion l’imposera.`
                : `Vous disposez de ${etat?.delai_jours ?? 7} jours après votre première connexion pour l’activer.`}
            </p>
            {erreur ? <p className="error" role="alert">{erreur}</p> : null}
            {setup ? (
              <form onSubmit={(e) => { e.preventDefault(); confirmer() }}>
                <TwoFactorQr setup={setup} />
                <label className="form-group" style={{ maxWidth: '14rem' }}>Code à 6 chiffres
                  <input inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} onChange={(e) => setCode(e.target.value)} autoFocus />
                </label>
                <button type="submit" className="btn btn-primary btn-sm" disabled={occupe || code.trim().length < 6}>{occupe ? 'Vérification…' : 'Activer'}</button>
              </form>
            ) : <button type="button" className="btn btn-primary btn-sm" disabled={occupe} onClick={commencer}>Activer la double authentification</button>}
          </>
        )}
      </section>
    </ModuleEntityShell>
  )
}
