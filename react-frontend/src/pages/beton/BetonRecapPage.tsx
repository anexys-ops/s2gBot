import { Fragment, forwardRef, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { betonApi, clientsApi, sitesApi, type BetonRecap } from '../../api/client'
import ModuleEntityShell from '../../components/module/ModuleEntityShell'
import { formatAppDate } from '../../lib/appLocale'
import BetonTabs from './BetonTabs'
import BetonFiltres, { FILTRES_VIDES } from './BetonFiltres'
import { ChartRepartition, ChartSuivi, fmtNombre } from './BetonCharts'
import { imprimerDocumentBeton } from './betonPrint'
import './beton-rapport.css'

const dt = (v: string | null | undefined) => (v ? formatAppDate(v) : '—')

/** Contrôle de béton — fenêtre « Récapitulatif » : tableau des résultats d'écrasement, indicateurs et courbes. */
export default function BetonRecapPage() {
  const [f, setF] = useState(FILTRES_VIDES)
  const docRef = useRef<HTMLDivElement>(null)
  const { data, isLoading, error } = useQuery({ queryKey: ['beton', 'recap', f], queryFn: () => betonApi.recap(f) })
  const { data: clients } = useQuery({ queryKey: ['clients', 'beton'], queryFn: () => clientsApi.options() })
  const { data: sites } = useQuery({ queryKey: ['sites', 'beton', f.client_id], queryFn: () => sitesApi.options({ client_id: Number(f.client_id) }), enabled: f.client_id !== '' })
  const clientNom = useMemo(() => {
    const rows = (Array.isArray(clients) ? clients : (clients as { data?: Array<{ id: number; name: string }> } | undefined)?.data) ?? []
    return rows.find((c) => String(c.id) === f.client_id)?.name
  }, [clients, f.client_id])
  const chantierNom = (sites ?? []).find((s) => String(s.id) === f.site_id)?.name

  const exporter = () => {
    if (!data) return
    const eps = Array.from({ length: data.max_eprouvettes }, (_, i) => `EP${i + 1}`)
    const head = ['Date', 'PV', 'Classe', 'Lieu de coulage', 'Client', 'Chantier', 'Entreprise', 'Type', ...Array.from({ length: data.max_ages }, () => ['Age', ...eps, 'Moy (MPa)']).flat()]
    const lignes = data.data.map((l) => [dt(l.date_prelevement), l.numero_pv, l.classe_beton ?? '', l.lieu, l.client ?? '', l.chantier ?? '', l.entreprise ?? '', l.type_essai_label,
      ...Array.from({ length: data.max_ages }, (_, i) => {
        const a = l.ages[i]
        return [a?.age_label ?? '', ...eps.map((_, j) => (a?.valeurs[j] != null ? fmtNombre(a.valeurs[j], 1) : '')), a?.moyenne != null ? fmtNombre(a.moyenne, 1) : '']
      }).flat()])
    const csv = [head, ...lignes].map((row) => row.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\r\n')
    const url = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `recap-beton-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <ModuleEntityShell
      breadcrumbs={[{ label: 'Accueil', to: '/' }, { label: 'Laboratoire' }, { label: 'Contrôle de béton' }]}
      moduleBarLabel="Laboratoire — Contrôle de béton"
      title="Récapitulatif béton"
      subtitle="Tableau récapitulatif des résultats d’écrasement, avec les indicateurs et les courbes de la sélection."
      actions={(
        <>
          <button type="button" className="btn btn-secondary btn-sm" disabled={!data?.data.length} onClick={exporter}>Exporter (Excel)</button>
          <button type="button" className="btn btn-primary btn-sm" disabled={!data?.data.length} onClick={() => imprimerDocumentBeton(docRef.current, 'Récapitulatif béton', true)}>Imprimer / PDF</button>
        </>
      )}
    >
      <BetonTabs />
      <BetonFiltres value={f} onChange={setF} champs={['client_id', 'site_id', 'entreprise', 'type_essai', 'type_prelevement', 'du', 'au']} />
      {error ? <p className="error">{(error as Error).message}</p> : null}
      {isLoading || !data ? <p className="muted">Chargement…</p> : data.data.length === 0 ? (
        <p className="muted">Aucun PV de prélèvement pour ces critères.</p>
      ) : (
        <div className="beton-rapport-apercu">
          <RecapDocument ref={docRef} recap={data} filtres={{ ...f, clientNom, chantierNom }} />
        </div>
      )}
    </ModuleEntityShell>
  )
}


type FiltresAffiches = typeof FILTRES_VIDES & { clientNom?: string; chantierNom?: string }

export const RecapDocument = forwardRef<HTMLDivElement, { recap: BetonRecap; filtres: FiltresAffiches }>(({ recap, filtres }, ref) => {
  const i = recap.indicateurs
  const eps = Array.from({ length: recap.max_eprouvettes }, (_, k) => k)
  const ages = Array.from({ length: recap.max_ages }, (_, k) => k)
  const points = recap.data.filter((l) => l.moyenne_28 != null)
  const seuils = [...new Set(points.map((l) => l.seuil))]
  const seuilCommun = seuils.length === 1 ? seuils[0] : null
  const classeCommune = seuilCommun != null ? `B${seuilCommun}` : null
  const aujourdHui = formatAppDate(new Date().toISOString().slice(0, 10))

  const Entete = ({ page }: { page: string }) => (
    <header className="bdoc-entete">
      <img src="/s2g-logo.png" alt="S2G — Laboratoire de géotechnique et de génie civil" />
      <div className="bdoc-entete__ref"><strong>Tableau récapitulatif des résultats d’écrasement de béton</strong>Édité le {aujourdHui} · {page}</div>
    </header>
  )
  const Criteres = () => (
    <dl className="bdoc-filtres">
      <dt>Client</dt><dd>{filtres.clientNom ?? 'Tous les clients'}</dd>
      <dt>Chantier</dt><dd>{filtres.chantierNom ?? 'Tous les chantiers'}</dd>
      <dt>Entreprise</dt><dd>{filtres.entreprise || 'Toutes les entreprises'}</dd>
      <dt>Période</dt><dd>{filtres.du ? `du ${dt(filtres.du)}` : 'depuis le début'} {filtres.au ? `au ${dt(filtres.au)}` : 'à aujourd’hui'} · Type de contrôle : {recap.data.every((l) => l.type_essai === recap.data[0].type_essai) && filtres.type_essai ? recap.data[0].type_essai_label : 'tous les types'} · Prélèvement : {filtres.type_prelevement || 'tous les prélèvements'}</dd>
    </dl>
  )

  return (
    <div className="bdoc" ref={ref}>
      <section className="bdoc-page bdoc-page--paysage">
        <Entete page="tableau" />
        <Criteres />
        <table className="bdoc-table bdoc-recap">
          <thead>
            <tr>
              <th rowSpan={2}>Date</th><th rowSpan={2}>PV</th><th rowSpan={2}>Classe<br />béton</th><th rowSpan={2}>Lieu de coulage</th>
              {ages.map((a) => <th key={a} colSpan={eps.length + 2} className="bdoc-sep">Série {a + 1}</th>)}
            </tr>
            <tr>
              {ages.map((a) => (
                <Fragment key={a}>
                  <th className="bdoc-sep">Âge</th>{eps.map((e) => <th key={e}>EP{e + 1}</th>)}<th>Moy<br />(MPa)</th>
                </Fragment>
              ))}
            </tr>
          </thead>
          <tbody>
            {recap.data.map((l) => (
              <tr key={l.id}>
                <td>{dt(l.date_prelevement)}</td><td>{l.numero_pv}</td><td>{l.classe_beton ?? '—'}</td><td className="bdoc-lieu">{l.lieu || '—'}</td>
                {ages.map((a) => {
                  const s = l.ages[a]
                  const sous = s?.moyenne != null && l.seuil != null && s.age_valeur === 28 && s.age_unite === 'J' && s.moyenne < l.seuil
                  return (
                    <Fragment key={a}>
                      <td className="bdoc-sep">{s?.age_label ?? ''}</td>
                      {eps.map((e) => <td key={e}>{s?.valeurs[e] != null ? fmtNombre(s.valeurs[e], 1) : ''}</td>)}
                      <td className={sous ? 'bdoc-fort bdoc-ko' : 'bdoc-fort'}>{s?.moyenne != null ? `${fmtNombre(s.moyenne, 1)}${sous ? ' ✕' : ''}` : ''}</td>
                    </Fragment>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="bdoc-note">Résistances en MPa. La moyenne n’apparaît que lorsque toutes les éprouvettes de la série sont validées. ✕ : moyenne à 28 jours inférieure à la résistance visée par la classe.</p>
        <footer className="bdoc-pied"><span>S2G — Laboratoire de géotechnique et de génie civil</span><span>{recap.data.length} PV</span></footer>
      </section>

      <section className="bdoc-page bdoc-page--paysage">
        <Entete page="analyse" />
        <Criteres />
        <div className="bdoc-tuiles">
          <div className="bdoc-tuile"><span>PV de prélèvement</span><strong>{i.pvs}</strong><em>{i.eprouvettes_validees}/{i.eprouvettes} éprouvettes écrasées</em></div>
          <div className="bdoc-tuile"><span>PV avec résultat à 28 j</span><strong>{i.pvs_28}</strong><em>séries complètes</em></div>
          <div className="bdoc-tuile"><span>Classe atteinte à 28 j</span><strong>{i.taux_conformite != null ? `${fmtNombre(i.taux_conformite, 0)} %` : '—'}</strong><em><span className="bdoc-etat bdoc-etat--ok">✓ {i.conformes_28}</span> · <span className="bdoc-etat bdoc-etat--ko">✕ {i.non_conformes_28}</span></em></div>
          <div className="bdoc-tuile"><span>Moyenne à 28 j</span><strong>{fmtNombre(i.statistiques_28.moyenne, 1)}</strong><em>MPa · de {fmtNombre(i.statistiques_28.min, 1)} à {fmtNombre(i.statistiques_28.max, 1)}</em></div>
          <div className="bdoc-tuile"><span>Écart-type à 28 j</span><strong>{fmtNombre(i.statistiques_28.ecart_type, 2)}</strong><em>MPa · CV {fmtNombre(i.statistiques_28.cv, 1)} %</em></div>
        </div>
        {points.length > 0 ? (
          <div className="bdoc-graphes">
            <ChartSuivi points={points.map((l) => ({ label: l.numero_pv, date: dt(l.date_prelevement).slice(0, 5), valeur: l.moyenne_28 as number, conforme: l.conforme_28 }))} seuil={seuilCommun} classe={classeCommune} />
            <ChartRepartition valeurs={points.map((l) => l.moyenne_28 as number)} seuil={seuilCommun} classe={classeCommune} />
          </div>
        ) : <p className="bdoc-note">Les courbes apparaîtront dès qu’un PV de la sélection aura sa série à 28 jours entièrement validée.</p>}
        {points.length > 0 ? <p className="bdoc-note">Rond bleu : PV dont la moyenne à 28 jours atteint la classe (ou classe sans seuil). Losange rouge : classe non atteinte. Pointillés : repères (moyenne de la sélection{seuilCommun != null ? ', résistance visée par la classe' : ''}).{seuilCommun == null && seuils.length > 1 ? ' Plusieurs classes dans la sélection : filtrez pour afficher le seuil.' : ''}</p> : null}

        <h2 className="bdoc-h2">Synthèse par classe de béton (moyennes à 28 jours)</h2>
        <table className="bdoc-table bdoc-table--gauche">
          <thead>
            <tr><th>Classe</th><th>PV</th><th>PV jugés à 28 j</th><th>Classe atteinte</th><th>Non atteinte</th><th>Minimum (MPa)</th><th>Moyenne (MPa)</th><th>Maximum (MPa)</th><th>Écart-type (MPa)</th><th>CV (%)</th><th>Moyenne / classe (%)</th></tr>
          </thead>
          <tbody>
            {recap.par_classe.map((c) => (
              <tr key={c.classe}>
                <td className="bdoc-fort">{c.classe}</td><td>{c.pvs}</td><td>{c.pvs_28}</td>
                <td>{c.conformes}</td><td className={c.non_conformes > 0 ? 'bdoc-ko' : undefined}>{c.non_conformes}</td>
                <td>{fmtNombre(c.min, 1)}</td><td className="bdoc-fort">{fmtNombre(c.moyenne, 1)}</td><td>{fmtNombre(c.max, 1)}</td>
                <td>{fmtNombre(c.ecart_type, 2)}</td><td>{fmtNombre(c.cv, 1)}</td><td>{fmtNombre(c.ratio_classe, 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <footer className="bdoc-pied"><span>S2G — Laboratoire de géotechnique et de génie civil</span><span>Indicateurs calculés sur les séries à 28 jours entièrement validées</span></footer>
      </section>
    </div>
  )
})
RecapDocument.displayName = 'RecapDocument'
