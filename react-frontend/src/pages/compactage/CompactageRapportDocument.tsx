import { forwardRef, type ReactNode } from 'react'
import type { CompactagePv } from '../../api/client'
import { formatAppDate } from '../../lib/appLocale'

const AVERTISSEMENT = [
  '(**) Déclaration de conformité non couverte par l’accréditation.',
  'La reproduction de ce procès-verbal d’essais n’est autorisée que sous sa forme de fac-similé photographique intégral.',
  'Les résultats communiqués ne se rapportent qu’aux corps d’épreuve tels qu’ils ont été présentés au laboratoire.',
  'Toute réclamation se rapportant aux résultats d’essai doit être faite par écrit dans un délai de 20 jours au maximum à compter de la date de livraison du rapport d’essai.',
  'Aucune réclamation n’est admise pour restitution des échantillons en conservation après un mois de la date de livraison du rapport d’essai.',
  'Le laboratoire est exonéré de toute responsabilité liée aux informations fournies par le client.',
]
const NORMES_PROCTOR: Record<string, [string, string]> = {
  nf_p94_093: ['NF P94-093 (2014)', 'NM EN ISO 17892-1 (2019)'],
  en_13286_2: ['EN ISO 13286-2', 'NM EN 1097-5 (2017)'],
}
const dt = (v: string | null | undefined) => (v ? formatAppDate(v) : '—')
const fr = (n: number | null | undefined, d: number) => (n === null || n === undefined ? '—' : n.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d }))

function Page({ pv, numero, garde, children }: { pv: CompactagePv; numero: number; garde?: boolean; children: ReactNode }) {
  return (
    <section className="bdoc-page">
      <header className="bdoc-entete">
        <img src="/s2g-logo.png" alt="S2G — Laboratoire de géotechnique et de génie civil" />
        {garde ? <img className="bdoc-entete__accreditation" src="/semac-logo.png" alt="SEMAC Essais — accréditation AL 65/2015, NM ISO 17025" /> : null}
        <div className="bdoc-entete__ref"><strong>PV N° {pv.numero_pv}</strong>Contrôle de compactage</div>
      </header>
      {children}
      <footer className="bdoc-pied"><span>S2G — Laboratoire de géotechnique et de génie civil</span><span>PV N° {pv.numero_pv} · page {numero}/2</span></footer>
    </section>
  )
}

/** Rapport de contrôle de compactage : page de garde et page de résultats. Signatures et QR codes dès que le statut autorise l'impression. */
const CompactageRapportDocument = forwardRef<HTMLDivElement, { pv: CompactagePv; qr: [string | null, string | null] | null }>(({ pv, qr }, ref) => {
  const [normeProctor, normeTeneur] = NORMES_PROCTOR[pv.proctor.norme ?? ''] ?? ['—', '—']
  const sigle = pv.proctor.sigle ?? 'OPM'
  const proctor = `ρd${sigle} = ${fr(pv.proctor.masse_volumique, 2)} Mg/m³ — W${sigle} = ${fr(pv.proctor.teneur_eau, 1)} %`
  const visa = (s: CompactagePv['signataires']['page1'], code: string | null, classe: string) => (
    <div className={classe}>
      <strong>{s.fonction}</strong>
      {pv.signe ? (
        <>
          <div className="bdoc-visa__ligne">
            <div className={`bdoc-signature${s.signature ? ' bdoc-signature--image' : ''}`}>{s.signature ? <img src={s.signature} alt={`Signature de ${s.nom || s.fonction}`} /> : null}</div>
            {code ? <img className="pdoc-qr" src={code} alt={`QR code du signataire : ${s.fonction}, ${s.nom}`} /> : null}
          </div>
          {s.nom ? <span>{s.nom}{s.date_depot ? ` — signature déposée le ${formatAppDate(s.date_depot)}` : ''}</span> : null}
        </>
      ) : <span className="bdoc-projet">Projet — en cours de validation ({pv.statut_label})</span>}
    </div>
  )

  return (
    <div className="bdoc" ref={ref}>
      <Page pv={pv} numero={1} garde>
        <div className="bdoc-titre">
          <span className="bdoc-titre__surtitre">RAPPORT D’ESSAIS</span>
          <h1><span style={{ display: 'block' }}>Contrôle de compactage</span><span style={{ display: 'block' }}>Norme NF P 94-061-2 (1996)</span></h1>
        </div>
        <div className="bdoc-garde">
          <div className="bdoc-garde__visa">{visa(pv.signataires.page1, qr?.[0] ?? null, 'pdoc-visa')}</div>
          <dl className="bdoc-garde__infos">
            {[
              ['Référence rapport', pv.numero_pv], ['Référence laboratoire', pv.reference_labo], ['Client', pv.client?.name], ['Chantier', pv.chantier?.name],
              ['Entreprise', pv.entreprise], ['Essai Proctor', `Proctor de référence ${pv.proctor.reference ?? ''} — ${proctor}`],
              ['Date de mission', dt(pv.date_prelevement)], ['Date d’émission', dt(pv.date_emission)], ['Situation', pv.situation],
              ['Norme Proctor', normeProctor], ['Norme teneur en eau', normeTeneur],
            ].map(([k, v]) => <div className="bdoc-info" key={k as string}><dt>{k}</dt><span>:</span><dd>{v || '—'}</dd></div>)}
            <div style={{ fontSize: '10px' }}>Ce document comprend 2 pages.</div>
          </dl>
        </div>
        <div className="bdoc-avertissement"><h3>AVERTISSEMENT</h3>{AVERTISSEMENT.map((l) => <p key={l}>– {l}</p>)}</div>
      </Page>

      <Page pv={pv} numero={2}>
        <div className="pdoc-grille" style={{ margin: '4mm 0 5mm' }}>
          <div className="pdoc-ligne"><span>Procès-verbal N°</span><span>:</span><b>{pv.numero_pv}</b></div>
          <div className="pdoc-ligne"><span>Essai Proctor</span><span>:</span><b>{proctor}</b></div>
          <div className="pdoc-ligne"><span>Client</span><span>:</span><b>{pv.client?.name ?? '—'}</b></div>
          <div className="pdoc-ligne"><span>Date de mission</span><span>:</span><b>{dt(pv.date_prelevement)}</b></div>
          <div className="pdoc-ligne" style={{ gridColumn: 'span 2' }}><span>Chantier</span><span>:</span><b>{pv.chantier?.name ?? '—'}</b></div>
        </div>
        <h2 className="bdoc-h2">Résultats</h2>
        <table className="bdoc-table">
          <thead>
            <tr><th>Référence<br />(Pi)</th><th>Implantation des points</th><th>Nature</th><th>Teneur en eau<br />(%)</th><th>Masse volumique<br />humide ρh (g/cm³)</th><th>Masse volumique<br />sèche ρd (g/cm³)</th><th>Indice de<br />compactage (%)</th></tr>
          </thead>
          <tbody>
            {pv.points.map((p) => (
              <tr key={p.numero}>
                <td className="bdoc-fort">{p.numero}</td>
                <td>{[p.point_implantation, p.implantation].filter(Boolean).join(' — ') || '—'}</td>
                <td>{p.nature ?? '—'}</td>
                <td>{fr(p.calcul.teneur_eau, 1)}</td><td>{fr(p.calcul.masse_volumique_humide, 2)}</td><td>{fr(p.calcul.masse_volumique_seche, 2)}</td>
                <td className="bdoc-fort">{fr(p.calcul.indice_compactage, 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="bdoc-section bdoc-commentaire" style={{ marginTop: '4mm' }}><strong>Commentaire :</strong>{pv.commentaire ?? '—'}</div>
        <p className="bdoc-nb"><strong>NB :</strong> les incertitudes de mesure sont communiquées sur demande.</p>
        <div className="bdoc-visas"><div />{visa(pv.signataires.page2, qr?.[1] ?? null, 'bdoc-visa')}</div>
      </Page>
    </div>
  )
})
CompactageRapportDocument.displayName = 'CompactageRapportDocument'
export default CompactageRapportDocument
