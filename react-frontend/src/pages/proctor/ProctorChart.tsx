import { optimumProctor, saturationProctor } from '../../lib/proctorCalc'

export type ProctorPoint = { numero: string; w: number; pd: number }

const fr = (n: number, d: number) => n.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d })

/** Graduations « rondes » couvrant [min, max]. */
function graduations(min: number, max: number, pas: number): number[] {
  const debut = Math.floor(min / pas) * pas
  const fin = Math.ceil(max / pas) * pas
  const out: number[] = []
  for (let v = debut; v <= fin + pas / 1000; v += pas) out.push(Math.round(v * 1000) / 1000)
  return out
}

/** Courbe lissée passant par tous les points (spline de Catmull-Rom convertie en Bézier). */
function chemin(pts: Array<[number, number]>): string {
  if (pts.length < 2) return ''
  let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p0 = pts[i - 1] ?? pts[i]
    const p1 = pts[i]
    const p2 = pts[i + 1]
    const p3 = pts[i + 2] ?? p2
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6]
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6]
    d += ` C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`
  }
  return d
}

/**
 * Courbe Proctor : masse volumique sèche en fonction de la teneur en eau, avec l'optimum repéré.
 * Type 2 : ajoute les courbes de saturation Sr = 100 % et Sr = 80 %.
 */
export default function ProctorChart({ points, type, sigle, reference, ps = 2.65 }: {
  points: ProctorPoint[]; type: 1 | 2; sigle: 'OPN' | 'OPM'; reference: string; ps?: number
}) {
  const pts = [...points].sort((a, b) => a.w - b.w)
  const opt = optimumProctor(pts)
  const W = 720
  const H = 380
  const m = { g: 62, d: type === 2 ? 74 : 24, h: 16, b: 46 }
  if (pts.length === 0) {
    return <p className="muted" style={{ padding: '1rem 0' }}>La courbe apparaît dès qu’un échantillon a ses pesées complètes.</p>
  }
  const sat = type === 2 ? pts.map((p) => ({ w: p.w, s100: saturationProctor(p.w, 100, ps), s80: saturationProctor(p.w, 80, ps) })) : []
  const ys = [...pts.map((p) => p.pd), ...sat.flatMap((s) => [s.s100, s.s80])]
  const gx = graduations(Math.min(...pts.map((p) => p.w)) - 0.5, Math.max(...pts.map((p) => p.w)) + 0.5, 2)
  const gy = graduations(Math.min(...ys) - 0.05, Math.max(...ys) + 0.05, 0.1)
  const x = (w: number) => m.g + ((w - gx[0]) / (gx[gx.length - 1] - gx[0])) * (W - m.g - m.d)
  const y = (v: number) => H - m.b - ((v - gy[0]) / (gy[gy.length - 1] - gy[0])) * (H - m.h - m.b)
  const libelle = sigle === 'OPN' ? 'normal' : 'modifié'
  const dernier = sat[sat.length - 1]

  return (
    <figure className="beton-chart viz-root proctor-chart">
      <div className="proctor-chart__legende">
        <span><i className="proctor-chart__cle proctor-chart__cle--courbe" />Courbe Proctor {libelle} n° : {reference}</span>
        {type === 2 ? <><span><i className="proctor-chart__cle proctor-chart__cle--sr100" />Sr = 100 %</span><span><i className="proctor-chart__cle proctor-chart__cle--sr80" />Sr = 80 %</span></> : null}
        <strong>ρd{sigle} = {opt ? fr(opt.pd, 2) : '—'} Mg/m³</strong>
        <strong>W{sigle} = {opt ? fr(opt.w, 1) : '—'} %</strong>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Courbe Proctor ${libelle} : masse volumique sèche en fonction de la teneur en eau. Optimum ${opt ? `${fr(opt.pd, 2)} Mg/m³ à ${fr(opt.w, 1)} %` : 'non déterminé'}.`}>
        {gy.map((v) => <g key={`y${v}`}><line className="viz-grille" x1={m.g} x2={W - m.d} y1={y(v)} y2={y(v)} /><text className="viz-axe" x={m.g - 8} y={y(v) + 3.5} textAnchor="end">{fr(v, 1)}</text></g>)}
        {gx.map((v) => <g key={`x${v}`}><line className="viz-grille" x1={x(v)} x2={x(v)} y1={m.h} y2={H - m.b} /><text className="viz-axe" x={x(v)} y={H - m.b + 16} textAnchor="middle">{fr(v, 0)}</text></g>)}
        <line className="viz-base" x1={m.g} x2={W - m.d} y1={H - m.b} y2={H - m.b} />
        <line className="viz-base" x1={m.g} x2={m.g} y1={m.h} y2={H - m.b} />
        <text className="viz-axe viz-axe--fort" x={(m.g + W - m.d) / 2} y={H - 8} textAnchor="middle">TENEUR EN EAU (%)</text>
        <text className="viz-axe viz-axe--fort" transform={`translate(16 ${(m.h + H - m.b) / 2}) rotate(-90)`} textAnchor="middle">DENSITÉ SÈCHE (Mg/m³)</text>

        {type === 2 ? (
          <>
            <path className="proctor-ligne proctor-ligne--sr100" d={chemin(sat.map((s) => [x(s.w), y(s.s100)]))} />
            <path className="proctor-ligne proctor-ligne--sr80" d={chemin(sat.map((s) => [x(s.w), y(s.s80)]))} />
            {sat.map((s) => <g key={s.w}><rect className="proctor-marqueur--sr100" x={x(s.w) - 3.5} y={y(s.s100) - 3.5} width={7} height={7} /><circle className="proctor-marqueur--sr80" cx={x(s.w)} cy={y(s.s80)} r={3.8} /></g>)}
            {dernier ? <><text className="viz-reference-label" x={x(dernier.w) + 8} y={y(dernier.s100) + 3.5}>Sr = 100 %</text><text className="viz-reference-label" x={x(dernier.w) + 8} y={y(dernier.s80) + 3.5}>Sr = 80 %</text></> : null}
          </>
        ) : null}

        <path className="viz-ligne" d={chemin(pts.map((p) => [x(p.w), y(p.pd)]))} />
        {pts.map((p) => (
          <g key={p.numero}>
            <path className="viz-marqueur" d={`M${x(p.w)},${y(p.pd) - 6} l6,6 l-6,6 l-6,-6 z`} />
            <title>{`${p.numero} : ${fr(p.pd, 2)} Mg/m³ à ${fr(p.w, 1)} %`}</title>
          </g>
        ))}
        {opt ? <text className="viz-valeur" x={x(opt.w)} y={y(opt.pd) - 11} textAnchor="middle">{fr(opt.pd, 2)}</text> : null}
      </svg>
    </figure>
  )
}
