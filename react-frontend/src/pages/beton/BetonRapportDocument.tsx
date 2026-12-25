import { forwardRef, type ReactNode } from 'react'
import type { BetonRapport } from '../../api/client'
import { formatAppDate } from '../../lib/appLocale'
import { dureeBetonLisible } from '../../lib/betonCalc'
import { ChartEprouvettes, ChartEvolution, fmtNombre } from './BetonCharts'

const TITRES: Record<string, (r: BetonRapport) => string[]> = {
  compression: (r) => ['Essai de compression', `sur éprouvettes de béton durci — Norme ${r.norme.essai}`],
  convenance: (r) => ['Rapport d’essai', `de convenance pour béton ${r.classe_beton ?? ''}`, `à l’âge de ${r.age_label}`],
  fendage: (r) => ['Détermination de la résistance à la traction par fendage', 'sur éprouvettes de béton', `Norme ${r.norme.essai}`],
  flexion: (r) => ['Détermination de la résistance à la flexion', 'sur éprouvettes de béton', `Norme ${r.norme.essai}`],
}

const AVERTISSEMENT = [
  '(**) Déclaration de conformité non couverte par l’accréditation.',
  'La reproduction de ce procès-verbal d’essais n’est autorisée que sous sa forme de fac-similé photographique intégral.',
  'Les résultats communiqués ne se rapportent qu’aux corps d’épreuve tels qu’ils ont été présentés au laboratoire.',
  'Toute réclamation se rapportant aux résultats d’essai doit être faite par écrit dans un délai de 20 jours au maximum à compter de la date de livraison du rapport d’essai.',
  'Aucune réclamation n’est admise pour restitution des échantillons en conservation après un mois de la date de livraison du rapport d’essai.',
  'Le laboratoire est exonéré de toute responsabilité liée aux informations fournies par le client.',
]

const dt = (v: string | null | undefined) => (v ? formatAppDate(v) : '—')
const signe = (v: number, d: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmtNombre(Math.abs(v), d)}`
const nd = (v: string | number | null | undefined, suffixe = '') => (v == null || v === '' ? 'ND' : `${v}${suffixe}`)

function Champ({ label, children, taille }: { label: string; children: ReactNode; taille?: 2 | 6 }) {
  return (
    <div className={`bdoc-champ${taille ? ` bdoc-champ--${taille}` : ''}`}>
      <span>{label}</span><span>:</span><b>{children}</b>
    </div>
  )
}

function Page({ r, numero, total, garde, children }: { r: BetonRapport; numero: number; total: number; garde?: boolean; children: ReactNode }) {
  return (
    <section className="bdoc-page">
      <header className="bdoc-entete">
        <img src="/s2g-logo.png" alt="S2G — Laboratoire de géotechnique et de génie civil" />
        {garde ? <img className="bdoc-entete__accreditation" src="/semac-logo.png" alt="SEMAC Essais — accréditation AL 65/2015, NM ISO 17025" /> : null}
        <div className="bdoc-entete__ref">
          <strong>{r.reference}</strong>
          {r.type_essai_label} · {r.classe_beton ?? 'classe non précisée'}
        </div>
      </header>
      {children}
      <footer className="bdoc-pied">
        <span>S2G — Laboratoire de géotechnique et de génie civil</span>
        <span>{r.reference} · page {numero}/{total}</span>
      </footer>
    </section>
  )
}

/** Rapport d'essai béton (PV + âge) : page de garde, résultats au modèle du laboratoire, analyse avec courbes et tableaux. */
const BetonRapportDocument = forwardRef<HTMLDivElement, { r: BetonRapport; qr: [string | null, string | null] | null }>(({ r, qr }, ref) => {
  const type = r.type_essai
  const compression = type === 'compression' || type === 'convenance'
  const dRes = compression ? 1 : 2
  const unite = 'MPa'
  const infos = r.pv.infos
  const s = r.statistiques
  const titres = (TITRES[type] ?? TITRES.compression)(r)
  const a28 = r.evolution.find((p) => p.age_valeur === 28 && p.age_unite === 'J')?.moyenne ?? null
  const juge = r.age_valeur === 28 && r.age_unite === 'J' && r.seuil != null && r.resistance_moyenne != null
  const conforme = juge ? (r.resistance_moyenne as number) >= (r.seuil as number) : null
  const dMoy = type === 'fendage' ? 2 : 1
  const moyenneAffichee = fmtNombre(r.resistance_moyenne, dMoy)
  // Composition (béton composé, ou convenance) et suivi d'affaissement (convenance) : imprimés avant les résultats,
  // qui passent alors sur une page à part, comme sur les rapports du laboratoire.
  const composition = r.pv.composition
  const affaissements = r.pv.affaissements ?? []
  const tableauxAvant = composition !== null || affaissements.length > 0
  const romains = ['IV', 'V', 'VI']
  const nComposition = composition !== null ? romains[0] : null
  const nAffaissement = affaissements.length > 0 ? romains[composition !== null ? 1 : 0] : null
  const nResultats = romains[(composition !== null ? 1 : 0) + (affaissements.length > 0 ? 1 : 0)]
  const pageResultats = tableauxAvant ? 3 : 2
  const total = pageResultats + (r.annexe ? 1 : 0)
  const bandeau = <div className="bdoc-bandeau"><span>{r.client ?? ''}</span><span>Référence rapport N° {r.numero_pv} ({r.age_label})</span></div>
  // Signatures et codes : uniquement une fois le circuit terminé (statut 30).
  const estSigne = r.signe
  const serie = r.eprouvettes.filter((e) => e.courant)
  const tailleGroupe = (i: number) => r.eprouvettes.filter((e) => e.serie === r.eprouvettes[i].serie).length
  const affaissement = r.pv.affaissement_type === 'cisaillement'
    ? `Cisaillement${r.pv.affaissement != null ? ` (${r.pv.affaissement})` : ''}`
    : nd(r.pv.affaissement)
  const Visa = ({ signataire, code }: { signataire: BetonRapport['signataires']['page1']; code: string | null }) => (
    <>
      <strong>{signataire.fonction}</strong>
      {estSigne ? (
        <>
          <div className="bdoc-visa__ligne">
            <div className={`bdoc-signature${signataire.signature ? ' bdoc-signature--image' : ''}`}>
              {signataire.signature ? <img src={signataire.signature} alt={`Signature de ${signataire.nom || signataire.fonction}`} /> : null}
            </div>
            {code ? <img src={code} alt={`QR code du signataire : ${signataire.fonction}, ${signataire.nom}`} /> : null}
          </div>
          {signataire.nom ? <span>{signataire.nom}{signataire.date_depot ? ` — signature déposée le ${formatAppDate(signataire.date_depot)}` : ''}</span> : null}
        </>
      ) : <span className="bdoc-projet">Projet — en cours de validation (statut {r.statut})</span>}
    </>
  )
  const ligneAffaissement = (
    <div className="bdoc-section">
      <div className="bdoc-grille"><Champ label="Affaissement au cône sur béton frais (mm)" taille={6}>{affaissement}</Champ></div>
    </div>
  )
  const resultats = (
    <>
        <div className="bdoc-section">
          <h2>{nResultats}. Résultats</h2>
          <table className="bdoc-table" style={{ border: 0 }}>
            <thead>
              <tr>
                <th>Numéro<br />d’éprouvette</th><th>Date<br />d’essai</th><th>Âge à<br />l’essai</th>
                {compression ? (<><th>Masse<br />(kg)</th><th>Diamètre<br />(mm)</th><th>Hauteur<br />(mm)</th><th>Masse volumique<br />(kg/m³)</th><th>Charge<br />(kN)</th><th>Type de rupture<br />(Corr/Incor)*</th><th>RC<br />(MPa)</th><th>Moy<br />(MPa)</th></>) : null}
                {type === 'fendage' ? (<><th>Diamètre<br />(mm)</th><th>Longueur<br />(mm)</th><th>Charge<br />(N)</th><th>Type de rupture*</th><th>fct<br />(MPa)</th><th>fct Moy<br />(MPa)</th></>) : null}
                {type === 'flexion' ? (<><th>d1<br />(mm)</th><th>d2<br />(mm)</th><th>l<br />(mm)</th><th>Charge<br />(N)</th><th>Emplacement<br />de la rupture</th><th>État d’humidité<br />à la surface</th><th>fct<br />(MPa)</th><th>fct Moy<br />(MPa)</th></>) : null}
              </tr>
            </thead>
            <tbody>
              {r.eprouvettes.map((e, i) => (
                <tr key={e.numero}>
                  <td>{e.numero}</td><td>{dt(e.date_essai)}</td><td>{e.age_label}</td>
                  {compression ? (<><td>{fmtNombre(e.masse, 2)}</td><td>{fmtNombre(e.diametre, 1)}</td><td>{fmtNombre(e.hauteur, 1)}</td><td>{e.masse_volumique != null ? e.masse_volumique.toLocaleString('fr-FR') : '—'}</td><td>{fmtNombre(e.charge, 2)}</td><td>{e.type_rupture ?? '—'}</td></>) : null}
                  {type === 'fendage' ? (<><td>{fmtNombre(e.d1, 2)}</td><td>{fmtNombre(e.h1, 2)}</td><td>{fmtNombre(e.charge, 2)}</td><td>{e.type_rupture ?? '—'}</td></>) : null}
                  {type === 'flexion' ? (<><td>{fmtNombre(e.d1, 1)}</td><td>{fmtNombre(e.d2, 1)}</td><td>{fmtNombre(e.h1, 1)}</td><td>{fmtNombre(e.charge, 0)}</td><td>{e.type_rupture ?? '—'}</td><td>{e.etat_humidite ?? '—'}</td></>) : null}
                  <td>{fmtNombre(e.resistance, dRes)}</td>
                  {i === 0 || r.eprouvettes[i - 1].serie !== e.serie ? <td rowSpan={tailleGroupe(i)} className="bdoc-fort">{fmtNombre(e.moyenne, dMoy)}</td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!tableauxAvant ? ligneAffaissement : null}
        <div className="bdoc-section bdoc-commentaire">
          <strong>Commentaire (**) :</strong>{r.texte ?? '—'}
        </div>
        <p className="bdoc-nb"><strong>NB :</strong> la valeur de la résistance moyenne est arrondie à {r.norme.arrondi.replace('.', ',')} MPa près selon la norme {r.norme.essai}. (*) Si incorrecte, la référence du type le plus proche doit être indiquée.</p>
        <div className="bdoc-visas">
          <div />
          <div className="bdoc-visa"><Visa signataire={r.signataires.page2} code={qr?.[1] ?? null} /></div>
        </div>
    </>
  )

  return (
    <div className="bdoc" ref={ref}>
      <Page r={r} numero={1} total={total} garde>
        <div className="bdoc-titre">
          <span className="bdoc-titre__surtitre">RAPPORT D’ESSAIS</span>
          <h1>{titres.map((t) => <span key={t} style={{ display: 'block' }}>{t}</span>)}</h1>
        </div>
        <div className="bdoc-garde">
          <div className="bdoc-garde__visa">
            <Visa signataire={r.signataires.page1} code={qr?.[0] ?? null} />
          </div>
          <dl className="bdoc-garde__infos">
            {[
              ['Référence rapport', r.reference],
              ['Client', r.client],
              ['Code client', r.pv.code_client],
              ['Chantier', r.chantier],
              ['Entreprise', r.entreprise],
              ...(type === 'convenance' ? [['Fournisseur', infos.fournisseur]] : []),
              ['Date de coulage', dt(r.date_prelevement)],
              ['Date d’émission', r.date_emission ? formatAppDate(r.date_emission) : '—'],
            ].map(([k, v]) => (
              <div className="bdoc-info" key={k as string}><dt>{k}</dt><span>:</span><dd>{v || '—'}</dd></div>
            ))}
            <div style={{ fontSize: '10px' }}>Ce document comprend {total} pages.</div>
          </dl>
        </div>
        <div className="bdoc-avertissement">
          <h3>AVERTISSEMENT</h3>
          {AVERTISSEMENT.map((l) => <p key={l}>– {l}</p>)}
        </div>
      </Page>

      <Page r={r} numero={2} total={total}>
        <div className="bdoc-bandeau"><span>{r.client ?? ''}</span><span>Référence rapport N° {r.numero_pv} ({r.age_label})</span></div>
        <div className="bdoc-section">
          <h2>I. Normes d’essai</h2>
          <div className="bdoc-grille">
            <Champ label={compression ? 'Méthode de préparation des faces d’appui' : 'Méthode de rectification'}>Annexe A NM EN 12390-3 (2021)</Champ>
            <Champ label={r.norme.libelle}>{r.norme.essai}</Champ>
            <Champ label="Confection et conservation des éprouvettes">NM EN 12390-2 (2021)</Champ>
            <Champ label="Essai d’affaissement">NM EN 12350-2 (2021)</Champ>
            <Champ label="Prélèvement" taille={6}>NM EN 12350-1 (2021)</Champ>
          </div>
        </div>
        <div className="bdoc-section">
          <h2>II. Références de l’échantillon</h2>
          <div className="bdoc-grille">
            <Champ label="Date de confection">{dt(r.date_prelevement)}</Champ>
            <Champ label="Date de réception">{r.pv.date_reception ? formatAppDate(r.pv.date_reception) : 'ND'}</Champ>
            <Champ label="Lieu de prélèvement" taille={6}>{r.lieu || 'ND'}</Champ>
            <Champ label="Heure de coulage" taille={2}>{nd(r.pv.heure_coulage?.replace(':', ' h '))}</Champ>
            <Champ label="Béton livré par" taille={2}>{nd(infos.fournisseur)}</Champ>
            <Champ label="Nb d’éprouvettes" taille={2}>{r.pv.nombre_eprouvettes}</Champ>
            <Champ label="Type d’échantillon">{nd(infos.type_echantillon)}</Champ>
            <Champ label="Méthode de serrage">{nd(infos.methode_serrage)}</Champ>
            <Champ label="Confectionnées par" taille={2}>{nd(infos.confectionne_par)}</Champ>
            <Champ label="N° BL" taille={2}>{nd(infos.numero_bl)}</Champ>
            <Champ label="Classe de béton" taille={2}>{nd(r.classe_beton)}</Champ>
          </div>
        </div>
        <div className="bdoc-section">
          <h2>III. Conditions d’essai</h2>
          <div className="bdoc-grille">
            <Champ label="Température ambiante" taille={2}>{nd(r.pv.temperature_ambiante, ' °C')}</Champ>
            <Champ label="Température du béton" taille={2}>{nd(r.pv.temperature_beton, ' °C')}</Champ>
            <Champ label="Dimension nominale" taille={2}>{nd(r.pv.dimension_nominale)}</Champ>
            <Champ label="Conservation avant le démoulage">{nd(infos.conservation_avant_demoulage)}</Champ>
            <Champ label="Conservation après le démoulage">{nd(infos.conservation_apres_demoulage)}</Champ>
            <Champ label="Durée de conservation avant le démoulage">{nd(dureeBetonLisible(infos.duree_avant_demoulage))}</Champ>
            <Champ label="Durée de conservation après le démoulage">{nd(dureeBetonLisible(infos.duree_apres_demoulage))}</Champ>
            <Champ label="Plage de T° après démoulage">{nd(infos.plage_temperature)}</Champ>
            <Champ label="Mode de conservation au labo">{nd(infos.mode_conservation_labo)}</Champ>
            <Champ label={compression ? 'Préparation des faces d’appui' : 'Méthode de rectification'}>{nd(infos.preparation_faces)}</Champ>
            <Champ label="T° de l’essai">{nd(infos.temperature_essai)}</Champ>
          </div>
        </div>
        {nComposition && composition ? (
          <div className="bdoc-section">
            <h2>{nComposition}. Composition de béton</h2>
            <div className="bdoc-grille">
              {composition.map((c) => <Champ key={c.cle} label={c.label}>{[c.nature, c.dosage].filter(Boolean).join(' ') || '—'}</Champ>)}
            </div>
          </div>
        ) : null}
        {nAffaissement ? (
          <div className="bdoc-section">
            <h2>{nAffaissement}. Suivi des essais d’affaissement</h2>
            <table className="bdoc-table" style={{ border: 0 }}>
              <thead><tr><th>ST</th><th>Heure (H)</th><th>Affaissement (mm)</th></tr></thead>
              <tbody>
                {affaissements.map((a, i) => <tr key={i}><td>{a.st || `ST${i + 1}`}</td><td>{a.heure || '—'}</td><td>{a.affaissement || '—'}</td></tr>)}
              </tbody>
            </table>
          </div>
        ) : null}
        {tableauxAvant ? ligneAffaissement : resultats}
      </Page>

      {tableauxAvant ? <Page r={r} numero={3} total={total}>{bandeau}{resultats}</Page> : null}

      {r.annexe ? (
      <Page r={r} numero={total} total={total}>
        <div className="bdoc-bandeau"><span>{r.client ?? ''}</span><span>Référence rapport N° {r.numero_pv} ({r.age_label})</span></div>
        <h2 className="bdoc-h2">Annexe — Analyse des résultats</h2>
        <div className="bdoc-tuiles">
          <div className="bdoc-tuile"><span>Moyenne à {r.age_label}</span><strong>{moyenneAffichee}</strong><em>{unite}</em></div>
          <div className="bdoc-tuile"><span>Minimum</span><strong>{fmtNombre(s.min, dRes)}</strong><em>{unite}</em></div>
          <div className="bdoc-tuile"><span>Maximum</span><strong>{fmtNombre(s.max, dRes)}</strong><em>{unite}</em></div>
          <div className="bdoc-tuile"><span>Écart-type</span><strong>{fmtNombre(s.ecart_type, 2)}</strong><em>{unite} · CV {fmtNombre(s.cv, 1)} %</em></div>
          {r.seuil != null ? <div className="bdoc-tuile"><span>Part de la classe {r.classe_beton}</span><strong>{fmtNombre(s.ratio_classe, 0)} %</strong><em>de {fmtNombre(r.seuil, 0)} {unite}</em></div> : null}
          {r.masse_volumique_moyenne != null ? <div className="bdoc-tuile"><span>Masse volumique moyenne</span><strong>{r.masse_volumique_moyenne.toLocaleString('fr-FR')}</strong><em>kg/m³</em></div> : null}
        </div>
        {conforme != null ? (
          <p style={{ margin: '0 0 3mm' }}>
            <span className={`bdoc-etat bdoc-etat--${conforme ? 'ok' : 'ko'}`}>{conforme ? '✓ Classe atteinte à 28 jours' : '✕ Classe non atteinte à 28 jours'}</span>
            {' '}— moyenne {moyenneAffichee} {unite} pour {fmtNombre(r.seuil, 0)} {unite} attendus.
          </p>
        ) : null}
        <div className="bdoc-graphes">
          <ChartEprouvettes
            items={serie.map((e) => ({ label: e.numero, valeur: e.resistance }))}
            moyenne={r.resistance_moyenne}
            seuil={compression ? r.seuil : null}
            classe={r.classe_beton}
          />
          <ChartEvolution points={r.evolution} seuil={compression ? r.seuil : null} classe={r.classe_beton} courant={r.evolution.find((p) => p.age_valeur === r.age_valeur && p.age_unite === r.age_unite)?.age_label} />
        </div>
        <p className="bdoc-note">Les lignes en pointillés sont des repères (moyenne de la série, résistance visée par la classe). Sur la courbe d’évolution, les points clairs sont les éprouvettes, les points pleins la moyenne de chaque âge.</p>

        <h2 className="bdoc-h2">Détail par éprouvette</h2>
        <table className="bdoc-table">
          <thead>
            <tr><th>Éprouvette</th><th>Résistance ({unite})</th><th>Écart à la moyenne ({unite})</th><th>Écart à la moyenne (%)</th>{r.seuil != null ? <th>Part de la classe (%)</th> : null}{compression ? <th>Masse volumique (kg/m³)</th> : null}</tr>
          </thead>
          <tbody>
            {serie.map((e) => {
              const ecart = e.resistance != null && s.moyenne != null ? e.resistance - s.moyenne : null
              return (
                <tr key={e.numero}>
                  <td>{e.numero}</td>
                  <td>{fmtNombre(e.resistance, 2)}</td>
                  <td>{ecart != null ? signe(ecart, 2) : '—'}</td>
                  <td>{ecart != null && s.moyenne ? signe((ecart / s.moyenne) * 100, 1) : '—'}</td>
                  {r.seuil != null ? <td>{e.resistance != null ? fmtNombre((e.resistance / r.seuil) * 100, 0) : '—'}</td> : null}
                  {compression ? <td>{e.masse_volumique != null ? e.masse_volumique.toLocaleString('fr-FR') : '—'}</td> : null}
                </tr>
              )
            })}
          </tbody>
        </table>

        <h2 className="bdoc-h2">Évolution par âge du PV {r.numero_pv}</h2>
        <table className="bdoc-table">
          <thead>
            <tr><th>Âge</th><th>Éprouvettes écrasées</th><th>Valeurs ({unite})</th><th>Moyenne ({unite})</th>{r.seuil != null ? <th>Part de la classe (%)</th> : null}<th>Part de la valeur à 28 j (%)</th></tr>
          </thead>
          <tbody>
            {r.evolution.map((p) => (
              <tr key={p.age_label} className={p.age_valeur === r.age_valeur && p.age_unite === r.age_unite ? 'bdoc-fort' : undefined}>
                <td>{p.age_label}</td>
                <td>{p.valeurs.length}</td>
                <td>{p.valeurs.length ? p.valeurs.map((v) => fmtNombre(v, dRes)).join(' · ') : 'à venir'}</td>
                <td>{p.moyenne != null ? fmtNombre(p.moyenne, type === 'fendage' ? 2 : 1) : '—'}</td>
                {r.seuil != null ? <td>{p.moyenne != null ? fmtNombre((p.moyenne / r.seuil) * 100, 0) : '—'}</td> : null}
                <td>{p.moyenne != null && a28 ? fmtNombre((p.moyenne / a28) * 100, 0) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="bdoc-note">Statistiques calculées sur les {s.n} éprouvette(s) de la série à {r.age_label} : écart-type d’échantillon, coefficient de variation (CV) = écart-type / moyenne.</p>
      </Page>
      ) : null}
    </div>
  )
})
BetonRapportDocument.displayName = 'BetonRapportDocument'
export default BetonRapportDocument
