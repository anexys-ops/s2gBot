import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import QRCode from 'qrcode'
import { betonApi, type BetonRapport } from '../../api/client'
import ModuleEntityShell from '../../components/module/ModuleEntityShell'
import BetonTabs from './BetonTabs'
import BetonRapportDocument from './BetonRapportDocument'
import { imprimerDocumentBeton } from './betonPrint'
import './beton-rapport.css'

/** Contrôle de béton — rapport d'un PV pour un âge : relecture du commentaire, émission, impression. */
export default function BetonRapportPage() {
  const id = Number(useParams().id)
  const qc = useQueryClient()
  const docRef = useRef<HTMLDivElement>(null)
  const [texte, setTexte] = useState('')
  const [dateEmission, setDateEmission] = useState('')
  const [qr, setQr] = useState<string | null>(null)

  const { data: r, isLoading, error } = useQuery({ queryKey: ['beton', 'rapport', id], queryFn: () => betonApi.rapport(id), enabled: Number.isFinite(id) })
  useEffect(() => {
    if (!r) return
    setTexte(r.texte ?? '')
    setDateEmission(r.date_emission ?? '')
    QRCode.toDataURL(`${window.location.origin}/beton/rapports/${r.id}`, { margin: 0, width: 240 }).then(setQr).catch(() => setQr(null))
  }, [r])

  const appliquer = (res: BetonRapport) => { qc.setQueryData(['beton', 'rapport', id], res); qc.invalidateQueries({ queryKey: ['beton', 'rapports'] }) }
  const save = useMutation({ mutationFn: () => betonApi.modifierRapport(id, { ...(texte !== (r?.texte ?? '') ? { texte } : {}), date_emission: dateEmission || null }), onSuccess: appliquer })
  const regenerer = useMutation({ mutationFn: () => betonApi.regenererRapport(id), onSuccess: appliquer })
  const emettre = useMutation({ mutationFn: (emis: boolean) => betonApi.emettreRapport(id, emis), onSuccess: appliquer })
  const modifie = !!r && (texte !== (r.texte ?? '') || dateEmission !== (r.date_emission ?? ''))
  const erreur = error ?? save.error ?? regenerer.error ?? emettre.error

  return (
    <ModuleEntityShell
      breadcrumbs={[{ label: 'Accueil', to: '/' }, { label: 'Laboratoire' }, { label: 'Contrôle de béton', to: '/beton/rapports' }, { label: r?.reference ?? 'Rapport' }]}
      moduleBarLabel="Laboratoire — Contrôle de béton"
      title={r ? `Rapport ${r.reference}` : 'Rapport béton'}
      subtitle={r ? `${r.type_essai_label} · ${r.client ?? 'client non renseigné'} · ${r.emis ? 'émis' : 'à émettre'}` : undefined}
      actions={(
        <>
          <Link to="/beton/rapports" className="btn btn-secondary btn-sm">Tous les rapports</Link>
          <button type="button" className="btn btn-primary btn-sm" disabled={!r || modifie} title={modifie ? 'Enregistrez d’abord vos modifications' : undefined}
            onClick={() => imprimerDocumentBeton(docRef.current, r?.reference ?? 'Rapport béton')}>Imprimer / PDF</button>
        </>
      )}
    >
      <BetonTabs />
      {erreur ? <p className="error">{(erreur as Error).message}</p> : null}
      {isLoading || !r ? <p className="muted">Chargement…</p> : (
        <>
          <section className="card beton-rapport-outils">
            <label className="form-group">
              Commentaire du rapport {r.texte_manuel ? <span className="muted">(corrigé à la main)</span> : <span className="muted">(automatique)</span>}
              <textarea rows={3} maxLength={3000} value={texte} disabled={r.emis} onChange={(e) => setTexte(e.target.value)}
                placeholder="Aucun commentaire paramétré pour ces critères : saisissez-le ici." />
            </label>
            <div className="crud-actions" style={{ alignItems: 'end', flexWrap: 'wrap' }}>
              <label className="form-group" style={{ margin: 0 }}>
                Date d’émission
                <input type="date" value={dateEmission} disabled={r.emis} onChange={(e) => setDateEmission(e.target.value)} />
              </label>
              <button type="button" className="btn btn-primary btn-sm" disabled={!modifie || save.isPending || r.emis} onClick={() => save.mutate()}>
                {save.isPending ? 'Enregistrement…' : 'Enregistrer'}
              </button>
              {r.texte_manuel && !r.emis ? (
                <button type="button" className="btn btn-secondary btn-sm" disabled={regenerer.isPending} onClick={() => regenerer.mutate()}>Remettre le commentaire automatique</button>
              ) : null}
              {r.emis ? (
                <button type="button" className="btn btn-secondary btn-sm" disabled={emettre.isPending} onClick={() => emettre.mutate(false)}>Rouvrir le rapport</button>
              ) : (
                <button type="button" className="btn btn-secondary btn-sm" disabled={emettre.isPending || modifie} onClick={() => emettre.mutate(true)}>Marquer comme émis</button>
              )}
            </div>
          </section>
          <div className="beton-rapport-apercu">
            <BetonRapportDocument ref={docRef} r={r} qr={qr} />
          </div>
        </>
      )}
    </ModuleEntityShell>
  )
}
