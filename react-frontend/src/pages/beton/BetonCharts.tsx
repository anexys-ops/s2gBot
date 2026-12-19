import type { ReactNode } from 'react'

/**
 * Graphiques du module béton, en SVG pur : nets à l'écran comme à l'impression (A4), sans dépendance.
 * Une seule série par graphique ; les seuils et moyennes sont des lignes de référence en pointillés,
 * nommées et chiffrées ; les non-conformités ont une forme différente (losange), pas seulement une couleur.
 */

export const fmtNombre = (v: number | null | undefined, decimales = 1) =>
  v == null ? '—' : v.toLocaleString('fr-FR', { minimumFractionDigits: decimales, maximumFractionDigits: decimales })

/** Valeur à 2 décimales au plus, sans zéro final inutile (26,90 → 26,9). */
const court = (v: number | null | undefined) => fmtNombre(v, 2).replace(/0$/, '')

const W = 560
const M = { top: 22, right: 18, bottom: 40, left: 44 }

function graduations(max: number): number[] {
  const brut = max / 5
  const puissance = 10 ** Math.floor(Math.log10(brut || 1))
  const pas = [1, 2, 2.5, 5, 10].map((k) => k * puissance).find((p) => p >= brut) ?? brut
  const out: number[] = []
  for (let v = 0; v <= max + pas * 0.999; v += pas) out.push(Math.round(v * 1000) / 1000)
  return out
}

type Reference = { valeur: number; nom: string; chiffre: string }

function Cadre({ hauteur, max, unite, references = [], titre, description, children }: {
  hauteur: number
  max: number
  unite: string
  references?: Reference[]
  titre: string
  description: string
  children: (y: (v: number) => number, plot: { x0: number; x1: number; y0: number; y1: number }) => ReactNode
}) {
  const ticks = graduations(Math.max(max, 1) * 1.12)
  const top = ticks[ticks.length - 1]
  const visibles = references.filter((r) => r.valeur > 0 && r.valeur <= top).sort((a, b) => b.valeur - a.valeur)
  const plot = { x0: M.left, x1: W - (visibles.length ? 92 : M.right), y0: hauteur - M.bottom, y1: M.top }
  const y = (v: number) => plot.y0 - (v / top) * (plot.y0 - plot.y1)
  return (
    <figure className="viz-root beton-chart">
      <figcaption className="beton-chart__titre">{titre}</figcaption>
      <svg viewBox={`0 0 ${W} ${hauteur}`} role="img" aria-label={description} preserveAspectRatio="xMidYMid meet">
        <defs>
          <pattern id="viz-hachure" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="6" height="6" fill="#d92d20" />
            <line x1="0" y1="0" x2="0" y2="6" stroke="#fff" strokeWidth="2" />
          </pattern>
        </defs>
        <text x={8} y={12} className="viz-axe">{unite}</text>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={plot.x0} x2={plot.x1} y1={y(t)} y2={y(t)} className={t === 0 ? 'viz-base' : 'viz-grille'} />
            <text x={plot.x0 - 6} y={y(t) + 3.5} textAnchor="end" className="viz-axe">{fmtNombre(t, t % 1 === 0 ? 0 : 1)}</text>
          </g>
        ))}
        {children(y, plot)}
        {visibles.map((r, k) => {
          // Deux repères proches : la seconde étiquette descend pour rester lisible.
          const base = y(r.valeur)
          const precedent = k > 0 ? y(visibles[k - 1].valeur) : -100
          const ty = Math.max(base - 3, precedent + 24)
          return (
            <g key={r.nom}>
              <line x1={plot.x0} x2={plot.x1 + 4} y1={base} y2={base} className="viz-reference" />
              <text x={plot.x1 + 8} y={ty} className="viz-reference-label">{r.nom}</text>
              <text x={plot.x1 + 8} y={ty + 11} className="viz-reference-label viz-reference-label--2">{r.chiffre}</text>
            </g>
          )
        })}
      </svg>
    </figure>
  )
}

/** Résistance de chaque éprouvette d'une série, avec la moyenne et le seuil de la classe. */
export function ChartEprouvettes({ items, moyenne, seuil, classe, unite = 'MPa' }: {
  items: Array<{ label: string; valeur: number | null }>
  moyenne: number | null
  seuil: number | null
  classe?: string | null
  unite?: string
}) {
  const valeurs = items.map((i) => i.valeur ?? 0)
  const max = Math.max(...valeurs, moyenne ?? 0, seuil ?? 0)
  const refs: Reference[] = []
  if (moyenne != null) refs.push({ valeur: moyenne, nom: 'Moyenne', chiffre: `${court(moyenne)} ${unite}` })
  if (seuil != null) refs.push({ valeur: seuil, nom: `Classe ${classe ?? ''}`.trim(), chiffre: `${fmtNombre(seuil, 0)} ${unite}` })
  return (
    <Cadre hauteur={250} max={max} unite={unite} references={refs} titre="Résistance par éprouvette"
      description={`Résistance de ${items.length} éprouvettes, moyenne ${fmtNombre(moyenne)} ${unite}`}>
      {(y, plot) => {
        const bande = (plot.x1 - plot.x0) / items.length
        const largeur = Math.min(46, bande * 0.5)
        return items.map((it, i) => {
          const cx = plot.x0 + bande * (i + 0.5)
          const v = it.valeur ?? 0
          const h = plot.y0 - y(v)
          return (
            <g key={it.label}>
              {v > 0 ? (
                <path className="viz-barre" d={`M${cx - largeur / 2},${plot.y0} v${-(h - 4)} q0,-4 4,-4 h${largeur - 8} q4,0 4,4 v${h - 4} z`}>
                  <title>{`${it.label} : ${fmtNombre(it.valeur, 2)} ${unite}`}</title>
                </path>
              ) : null}
              <text x={cx} y={h > 26 ? y(v) + 14 : y(v) - 6} textAnchor="middle" className={h > 26 ? 'viz-valeur viz-valeur--dans' : 'viz-valeur'}>{court(it.valeur)}</text>
              <text x={cx} y={plot.y0 + 15} textAnchor="middle" className="viz-axe">{it.label}</text>
            </g>
          )
        })
      }}
    </Cadre>
  )
}

/** Évolution de la résistance du PV avec l'âge : chaque éprouvette (points clairs) et la moyenne par âge (courbe). */
export function ChartEvolution({ points, seuil, classe, courant, unite = 'MPa' }: {
  points: Array<{ jours: number; age_label: string; valeurs: number[]; moyenne: number | null }>
  seuil: number | null
  classe?: string | null
  courant?: string
  unite?: string
}) {
  const max = Math.max(...points.flatMap((p) => [...p.valeurs, p.moyenne ?? 0]), seuil ?? 0)
  const joursMax = Math.max(...points.map((p) => p.jours), 1)
  const refs: Reference[] = seuil != null ? [{ valeur: seuil, nom: `Classe ${classe ?? ''}`.trim(), chiffre: `${fmtNombre(seuil, 0)} ${unite}` }] : []
  return (
    <Cadre hauteur={250} max={max} unite={unite} references={refs} titre="Évolution de la résistance avec l’âge"
      description={`Résistance moyenne par âge : ${points.map((p) => `${p.age_label} ${fmtNombre(p.moyenne)}`).join(', ')}`}>
      {(y, plot) => {
        const x = (j: number) => plot.x0 + 24 + (j / joursMax) * (plot.x1 - plot.x0 - 48)
        const moyennes = points.filter((p) => p.moyenne != null)
        return (
          <>
            {points.map((p) => (
              <g key={p.age_label}>
                <line x1={x(p.jours)} x2={x(p.jours)} y1={plot.y0} y2={plot.y0 + 4} className="viz-base" />
                <text x={x(p.jours)} y={plot.y0 + 15} textAnchor="middle" className={p.age_label === courant ? 'viz-axe viz-axe--fort' : 'viz-axe'}>{p.age_label}</text>
                {p.valeurs.map((v, i) => <circle key={i} cx={x(p.jours)} cy={y(v)} r={3} className="viz-point-individuel"><title>{`${p.age_label} : ${fmtNombre(v, 2)} ${unite}`}</title></circle>)}
              </g>
            ))}
            {moyennes.length > 1 ? <polyline className="viz-ligne" points={moyennes.map((p) => `${x(p.jours)},${y(p.moyenne as number)}`).join(' ')} /> : null}
            {moyennes.map((p) => (
              <g key={`m-${p.age_label}`}>
                <circle cx={x(p.jours)} cy={y(p.moyenne as number)} r={5} className="viz-marqueur"><title>{`Moyenne à ${p.age_label} : ${fmtNombre(p.moyenne, 2)} ${unite}`}</title></circle>
                <text x={x(p.jours)} y={y(p.moyenne as number) - 10} textAnchor="middle" className="viz-valeur">{court(p.moyenne)}</text>
              </g>
            ))}
            <text x={plot.x1} y={plot.y0 + 30} textAnchor="end" className="viz-axe">Âge de l’éprouvette</text>
          </>
        )
      }}
    </Cadre>
  )
}

/** Suivi chronologique des moyennes à 28 jours : un point par PV, losange rouge si la classe n'est pas atteinte. */
export function ChartSuivi({ points, seuil, classe, unite = 'MPa' }: {
  points: Array<{ label: string; date: string; valeur: number; conforme: boolean | null }>
  seuil: number | null
  classe?: string | null
  unite?: string
}) {
  const max = Math.max(...points.map((p) => p.valeur), seuil ?? 0)
  const moyenne = points.reduce((s, p) => s + p.valeur, 0) / Math.max(points.length, 1)
  const refs: Reference[] = [{ valeur: moyenne, nom: 'Moyenne', chiffre: `${fmtNombre(moyenne)} ${unite}` }]
  if (seuil != null) refs.push({ valeur: seuil, nom: `Classe ${classe ?? ''}`.trim(), chiffre: `${fmtNombre(seuil, 0)} ${unite}` })
  const pasLabel = Math.max(1, Math.ceil(points.length / 8))
  return (
    <Cadre hauteur={260} max={max} unite={unite} references={refs} titre="Résistance moyenne à 28 jours, par PV (ordre chronologique)"
      description={`${points.length} PV, moyenne ${fmtNombre(moyenne)} ${unite}`}>
      {(y, plot) => {
        const x = (i: number) => (points.length === 1 ? (plot.x0 + plot.x1) / 2 : plot.x0 + 14 + (i / (points.length - 1)) * (plot.x1 - plot.x0 - 28))
        return (
          <>
            {points.length > 1 ? <polyline className="viz-ligne" points={points.map((p, i) => `${x(i)},${y(p.valeur)}`).join(' ')} /> : null}
            {points.map((p, i) => (
              <g key={`${p.label}-${i}`}>
                {p.conforme === false ? (
                  <path className="viz-marqueur viz-marqueur--critique" d={`M${x(i)},${y(p.valeur) - 6.5} l6.5,6.5 l-6.5,6.5 l-6.5,-6.5 z`}>
                    <title>{`PV ${p.label} du ${p.date} : ${fmtNombre(p.valeur)} ${unite} — classe non atteinte`}</title>
                  </path>
                ) : (
                  <circle cx={x(i)} cy={y(p.valeur)} r={4.5} className="viz-marqueur"><title>{`PV ${p.label} du ${p.date} : ${fmtNombre(p.valeur)} ${unite}`}</title></circle>
                )}
                {i % pasLabel === 0 || i === points.length - 1 ? <text x={x(i)} y={plot.y0 + 15} textAnchor="middle" className="viz-axe">{p.date}</text> : null}
              </g>
            ))}
          </>
        )
      }}
    </Cadre>
  )
}

/** Répartition des moyennes à 28 jours par tranche de résistance. */
export function ChartRepartition({ valeurs, seuil, classe, unite = 'MPa' }: { valeurs: number[]; seuil: number | null; classe?: string | null; unite?: string }) {
  const min = Math.min(...valeurs)
  const maxV = Math.max(...valeurs)
  const pas = [1, 2, 5, 10].find((p) => (maxV - min) / p <= 10) ?? 10
  // Les tranches sont calées sur le seuil de la classe : une tranche est entièrement dessous ou entièrement dessus.
  const debut = seuil != null && seuil > min ? seuil - Math.ceil((seuil - min) / pas) * pas : Math.floor(min / pas) * pas
  const classes: Array<{ de: number; n: number }> = []
  for (let de = debut; de <= maxV; de += pas) classes.push({ de, n: valeurs.filter((v) => v >= de && v < de + pas).length })
  const maxN = Math.max(...classes.map((c) => c.n), 1)
  return (
    <Cadre hauteur={260} max={maxN} unite="PV" titre={`Répartition des moyennes à 28 jours (tranches de ${pas} ${unite})`}
      description={`Répartition de ${valeurs.length} moyennes à 28 jours`}>
      {(y, plot) => {
        const bande = (plot.x1 - plot.x0) / classes.length
        const largeur = Math.min(30, bande - 2)
        return (
          <>
            {classes.map((c, i) => {
              const cx = plot.x0 + bande * (i + 0.5)
              const h = plot.y0 - y(c.n)
              return (
                <g key={c.de}>
                  {c.n > 0 ? (
                    <path className={seuil != null && c.de + pas <= seuil ? 'viz-barre viz-barre--critique' : 'viz-barre'}
                      d={`M${cx - largeur / 2},${plot.y0} v${-Math.max(h - 4, 0)} q0,-4 4,-4 h${largeur - 8} q4,0 4,4 v${Math.max(h - 4, 0)} z`}>
                      <title>{`${c.de} à ${c.de + pas} ${unite} : ${c.n} PV`}</title>
                    </path>
                  ) : null}
                  {c.n > 0 ? <text x={cx} y={y(c.n) - 6} textAnchor="middle" className="viz-valeur">{c.n}</text> : null}
                  <text x={cx} y={plot.y0 + 15} textAnchor="middle" className="viz-axe">{c.de}–{c.de + pas}</text>
                </g>
              )
            })}
            {seuil != null && classes.some((c) => c.n > 0 && c.de + pas <= seuil) ? <text x={plot.x1} y={plot.y0 + 30} textAnchor="end" className="viz-axe">Hachuré rouge : tranche sous la classe {classe ?? ''} ({fmtNombre(seuil, 0)} {unite})</text> : null}
          </>
        )
      }}
    </Cadre>
  )
}
