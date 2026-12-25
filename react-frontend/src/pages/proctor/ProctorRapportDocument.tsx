import { forwardRef, type ReactNode } from 'react'
import type { ProctorPv } from '../../api/client'
import { formatAppDate } from '../../lib/appLocale'
import ProctorChart from './ProctorChart'

const AVERTISSEMENT = [
  '(**) Déclaration de conformité non couverte par l’accréditation.',
  'La reproduction de ce procès-verbal d’essais n’est autorisée que sous sa forme de fac-similé photographique intégral.',
  'Les résultats communiqués ne se rapportent qu’aux corps d’épreuve tels qu’ils ont été présentés au laboratoire.',
  'Toute réclamation se rapportant aux résultats d’essai doit être faite par écrit dans un délai de 20 jours au maximum à compter de la date de livraison du rapport d’essai.',
  'Aucune réclamation n’est admise pour restitution des échantillons en conservation après un mois de la date de livraison du rapport d’essai.',
  'Le laboratoire est exonéré de toute responsabilité liée aux informations fournies par le client.',
]
const NORMES: Record<string, { titre: string; essai: string; norme: string; teneur: string }> = {
  nf_p94_093: { titre: 'NORME NM NF P94-093 (2014)', essai: 'Détermination des références de compactage d’un matériau — Essai Proctor normal — Essai Proctor modifié', norme: 'NF P94-093 (2014)', teneur: 'NM EN ISO 17892-1 (2019)' },
  en_13286_2: { titre: 'NORME EN 13286-2 (2010)', essai: 'Méthodes d’essai de détermination en laboratoire de la masse volumique de référence et de la teneur en eau — Compactage Proctor', norme: 'EN 13286-2 (2010)', teneur: 'NM EN 1097-5 (2017)' },
}
const dt = (v: string | null | undefined) => (v ? formatAppDate(v) : '')

function Page({ pv, numero, garde, children }: { pv: ProctorPv; numero: number; garde?: boolean; children: ReactNode }) {
  const ref = pv.reference_rapport || pv.reference_labo || `Essai Proctor n° ${pv.id}`
  return (
    <section className="bdoc-page">
      <header className="bdoc-entete">
        <img src="/s2g-logo.png" alt="S2G — Laboratoire de géotechnique et de génie civil" />
        {garde ? <img className="bdoc-entete__accreditation" src="/semac-logo.png" alt="SEMAC Essais — accréditation AL 65/2015, NM ISO 17025" /> : null}
        <div className="bdoc-entete__ref"><strong>{ref}</strong>{pv.type_proctor_label}</div>
      </header>
      {children}
      <footer className="bdoc-pied"><span>S2G — Laboratoire de géotechnique et de génie civil</span><span>{ref} · page {numero}/2</span></footer>
    </section>
  )
}

function Ligne({ label, children }: { label: string; children: ReactNode }) {
  return <div className="pdoc-ligne"><span>{label}</span><span>:</span><b>{children}</b></div>
}

/** Rapport d'essai Proctor : page de garde et page de résultats (identification, essais réalisés, courbe, commentaire). */
const ProctorRapportDocument = forwardRef<HTMLDivElement, { pv: ProctorPv; qr: [string | null, string | null] | null }>(({ pv, qr }, ref) => {
  const n = NORMES[pv.norme] ?? NORMES.nf_p94_093
  const points = pv.echantillons
    .filter((e) => e.calcul.teneur_eau !== null && e.calcul.masse_volumique_seche !== null)
    .map((e) => ({ numero: e.numero, w: e.calcul.teneur_eau as number, pd: e.calcul.masse_volumique_seche as number }))
  const tamis = pv.norme === 'en_13286_2' ? ['16', '31.5', '63'] : ['5', '20']
  const visa = (s: ProctorPv['signataires']['page1'], code: string | null) => (
    <div className="pdoc-visa">
      <strong>{s.fonction}</strong>
      <div className={`bdoc-signature${s.signature ? ' bdoc-signature--image' : ''}`}>{s.signature ? <img src={s.signature} alt={`Signature de ${s.nom || s.fonction}`} /> : null}</div>
      {s.nom ? <span>{s.nom}{s.date_depot ? ` — signature déposée le ${formatAppDate(s.date_depot)}` : ''}</span> : null}
      {code ? <img className="pdoc-qr" src={code} alt={`QR code du signataire : ${s.fonction}, ${s.nom}`} /> : null}
    </div>
  )
  const coche = (v: string) => (pv.preleve_par === v ? '☑' : '☐')

  return (
    <div className="bdoc" ref={ref}>
      <Page pv={pv} numero={1} garde>
        <div className="bdoc-titre">
          <span className="bdoc-titre__surtitre">RAPPORT D’ESSAIS</span>
          <h1><span style={{ display: 'block' }}>Essai Proctor</span><span style={{ display: 'block' }}>{n.titre}</span></h1>
        </div>
        <div className="bdoc-garde">
          <div className="bdoc-garde__visa">{visa(pv.signataires.page1, qr?.[0] ?? null)}{visa(pv.signataires.page2, qr?.[1] ?? null)}</div>
          <dl className="bdoc-garde__infos">
            {[
              ['Référence rapport', pv.reference_rapport], ['Référence laboratoire', pv.reference_labo], ['Client', pv.client?.name], ['Code client', pv.code_client],
              ['Chantier', pv.chantier?.name], ['Date prélèvement', dt(pv.date_prelevement)], ['Date d’émission', dt(pv.date_emission)],
            ].map(([k, v]) => <div className="bdoc-info" key={k as string}><dt>{k}</dt><span>:</span><dd>{v || '—'}</dd></div>)}
            <div style={{ fontSize: '10px' }}>Ce document comprend 2 pages.</div>
          </dl>
        </div>
        <div className="bdoc-avertissement"><h3>AVERTISSEMENT</h3>{AVERTISSEMENT.map((l) => <p key={l}>– {l}</p>)}</div>
      </Page>

      <Page pv={pv} numero={2}>
        <h2 className="pdoc-bandeau">I. Objet du rapport</h2>
        <p className="pdoc-texte">
          Afin de déterminer la densité sèche ρd({pv.sigle}) et la teneur en eau W {pv.sigle} du matériau{pv.destination ? ` destiné pour ${pv.destination}` : ''}, le laboratoire S2G a réalisé un essai {pv.type_proctor_label}
          {pv.designation_materiau ? ` sur ${pv.designation_materiau}` : ''}.
        </p>
        <h2 className="pdoc-bandeau">II. Identification du matériau</h2>
        <div className="pdoc-grille">
          <Ligne label="Provenance">{pv.provenance || ''}</Ligne>
          <Ligne label="Prélèvement effectué par">{coche('s2g')} S2G &nbsp;&nbsp; {coche('client')} Client &nbsp;&nbsp; {coche('autre')} Autre{pv.preleve_par === 'autre' && pv.preleve_par_autre ? ` (${pv.preleve_par_autre})` : ' (préciser)'}</Ligne>
          <Ligne label="Nature et couleur de l’échantillon">{[pv.nature_materiau, pv.couleur].filter(Boolean).join(' ')}</Ligne>
          <Ligne label="Profondeur">{pv.profondeur || ''}</Ligne>
          <Ligne label="Date de prélèvement">{dt(pv.date_prelevement)}</Ligne>
          <Ligne label="Lieu de prélèvement">{pv.lieu_prelevement || ''}</Ligne>
          <Ligne label="Date de réception">{dt(pv.date_reception)}</Ligne>
          <Ligne label="État du matériau à la réception">{pv.etat_reception || ''}</Ligne>
        </div>
        <p className="pdoc-note">Durée de conservation des échantillons : 1 mois après la date d’envoi du présent rapport d’essai. &nbsp; LIEU DU TEST : laboratoire</p>
        <h2 className="pdoc-bandeau">III. Essais réalisés</h2>
        <table className="bdoc-table">
          <thead><tr><th>Essais</th><th>Norme</th><th>Essais</th><th>Norme</th></tr></thead>
          <tbody><tr><td style={{ textAlign: 'left' }}>{n.essai}</td><td>{n.norme}</td><td style={{ textAlign: 'left' }}>Détermination de la teneur en eau</td><td>{n.teneur}</td></tr></tbody>
        </table>
        <h2 className="pdoc-bandeau">IV. Présentation des résultats</h2>
        <table className="bdoc-table" style={{ marginBottom: '2mm' }}>
          <tbody><tr>{tamis.map((t) => <td key={t} style={{ textAlign: 'left' }}>Pourcentage de refus à {t.replace('.', ',')} mm = {pv.refus[t] ? `${pv.refus[t]} %` : '—'}</td>)}</tr></tbody>
        </table>
        <ProctorChart points={points} type={pv.courbe_type} sigle={pv.sigle} reference={pv.reference_labo ?? String(pv.id)} ps={pv.ps} />
        <h2 className="pdoc-bandeau">V. Commentaire</h2>
        <p className="pdoc-texte">{pv.commentaire ?? '—'}</p>
        <p className="pdoc-texte">S2G reste à la disposition du client pour toute information complémentaire ou intervention supplémentaire dans le cadre de ses attributions.</p>
        <p className="pdoc-fin">FIN DE RAPPORT</p>
      </Page>
    </div>
  )
})
ProctorRapportDocument.displayName = 'ProctorRapportDocument'
export default ProctorRapportDocument
