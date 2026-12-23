import type { BetonEcrasementRow, BetonMesure, BetonTypeEssai } from '../../api/client'
import { formatAppDate } from '../../lib/appLocale'

/**
 * Impression de la liste d'écrasement au modèle du laboratoire (une fiche par type d'essai :
 * EN T-01-02 compression / convenance, EN T-64-01 fendage, EN T-63-01 flexion).
 */
type Ligne = BetonEcrasementRow & { valeurs: Partial<Record<BetonMesure, string>>; resistance_calculee: string; rupture: string; surface: string; humidite: string }

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string))
const pts = '<span class="pts"></span>'

const CSS = `
  *{box-sizing:border-box}body{font-family:"Times New Roman",Times,serif;font-size:11px;color:#000;margin:0}
  .entete{width:100%;border-collapse:collapse;margin-bottom:4mm}.entete td{border:1px solid #000;padding:2mm 3mm;vertical-align:middle}
  .entete .logo{width:50mm;text-align:center;padding:1.5mm}.entete .logo img{max-width:46mm;max-height:20mm}
  .entete .titre{text-align:center;font-family:Arial,Helvetica,sans-serif;font-weight:700;font-size:13.5px;line-height:1.25}
  .entete .ref{width:44mm;padding:0}.entete .ref div{padding:1.2mm 2mm;border-bottom:1px solid #000;font-size:11px}.entete .ref div:last-child{border-bottom:0}
  .sous{text-align:center;text-decoration:underline;margin:-2mm 0 2mm}
  .lignes{display:grid;grid-template-columns:repeat(6,1fr);gap:2.2mm 3mm;margin:0 2mm 4mm;font-size:10.5px}
  .lignes>div{grid-column:span 2}.lignes>.l3{grid-column:span 3}.lignes>.l6{grid-column:span 6}.lignes b{font-family:Arial,Helvetica,sans-serif;font-size:10px}
  .pts{display:inline-block;min-width:14mm;border-bottom:1px dotted #000;height:3mm;vertical-align:baseline}
  .case{display:inline-block;width:2.4mm;height:2.4mm;border:1px solid #000;margin:0 4mm 0 2mm}
  table.grille{width:100%;border-collapse:collapse;font-family:Arial,Helvetica,sans-serif;font-size:9.5px}
  .grille th,.grille td{border:1px solid #000;padding:1mm 1.2mm;height:6.2mm;text-align:center}
  .grille th{font-weight:700}.grille td.g{text-align:left}
  .grille thead{display:table-header-group}.grille tr{page-break-inside:avoid}
  .bas{page-break-inside:avoid;margin-top:5mm}.note{margin:0 0 2mm 12mm;font-size:10.5px}
  .legende{border:1px solid #000;padding:2mm 4mm;margin:0 25mm 5mm;display:flex;justify-content:space-between;align-items:center;gap:6mm}
  .frac{display:inline-flex;flex-direction:column;text-align:center;vertical-align:middle;margin-left:2mm}.frac span:first-child{border-bottom:1px solid #000;padding:0 2mm}
  table.visa{width:86%;margin:2mm auto 0;border-collapse:collapse;font-family:Arial,Helvetica,sans-serif;font-size:11px}
  .visa td,.visa th{border:1px solid #000;padding:1.5mm 3mm;height:8mm}.visa th{background:#e6e6e6}.visa td:first-child,.visa th:first-child{border:0;font-weight:700;text-align:center;width:26%}
  .visa tr.v td{height:16mm}
  @page{size:A4 portrait;margin:10mm 9mm}
`

function entete(titre: string[], ref: string, application: string) {
  return `<table class="entete"><tr>
    <td class="logo"><img src="${window.location.origin}/s2g-logo.png" alt="S2G"></td>
    <td class="titre">${titre.map(esc).join('<br>')}</td>
    <td class="ref"><div>Réf:&nbsp; ${esc(ref)}</div><div>Date d'application: ${esc(application)}</div><div>Version : 02</div></td>
  </tr></table>`
}

function validation(nom = 'Nom &amp; Prénom :') {
  return `<table class="visa"><tr><th style="background:none;text-decoration:underline">Validation</th><th>Chargé d’essai</th><th>Responsable laboratoire</th></tr>
    <tr><td>${nom}</td><td></td><td></td></tr><tr class="v"><td>Visa :</td><td></td><td></td></tr></table>`
}

export function imprimerListeEcrasement(type: BetonTypeEssai, lignes: Ligne[], periode: { du: string; au: string }, vide: boolean) {
  const v = (l: Ligne, k: BetonMesure) => (vide ? '' : esc(l.valeurs[k] ?? ''))
  const dates = periode.du === periode.au ? formatAppDate(periode.du) : `${formatAppDate(periode.du)} au ${formatAppDate(periode.au)}`
  let corps = ''

  if (type === 'compression' || type === 'convenance') {
    corps = entete(['LISTE D\'ECRASEMENT DES EPROUVETTES DE BETON', 'NM EN 12390-3 (2021)'], 'EN T-01-02', '13/06/2025')
      + (type === 'convenance' ? '<p class="sous">Essai de convenance</p>' : '')
      + `<div class="lignes">
        <div class="l3">1) Conditions de conservation : &nbsp;<b>T=20° C ± 2°C,hygrométrie &gt;= 95% &nbsp;NM EN 12390 - 2 (2021)</b></div>
        <div class="l3">2) Mode de rectification : &nbsp;A la rectifieuse <span class="case"></span> Au mortier de souffre <span class="case"></span></div>
        <div>3) Date d'essai : &nbsp;${esc(dates)}</div><div>4) Heur du dernier surfaçage: ${pts}</div><div>5) Heur du début d'essai de compression : ${pts}</div>
        <div class="l3">6) Température de l'essai &nbsp;Min: ${pts} &nbsp; Température de l'essai Max: ${pts}</div><div class="l3">7) Réf.presse : &nbsp; 01/PR-014-06</div>
        <div>8) Réf.balance : &nbsp; 01/BL-010-16</div><div>9) Ref.Pied à coulisse : &nbsp; 01/PC-01-060-04</div><div>10) Référence de thermomètre &nbsp; 01/THY-051-03</div>
        <div>11) Réf &nbsp;thermo -hygromètre : &nbsp; 01/THY-051-04</div><div>12) Réf guide de centrage : &nbsp; 01/Gab.001.01</div><div>13) Ref rectifieuse: &nbsp; 01/Rec.052.02</div>
      </div>
      <table class="grille"><thead>
        <tr><th rowspan="2">N°PV</th><th rowspan="2">N°<br>Eprouvette</th><th rowspan="2">Age à<br>l'essai</th><th colspan="6">Diamètre (mm)</th><th colspan="3">Hauteur (mm)</th>
          <th rowspan="2">Masse<br>(kg)</th><th rowspan="2">Charge de<br>rupture<br>(kn)</th><th rowspan="2" style="font-size:8px">Type de la<br>rupture<br>(Corr/Incorr*)</th><th rowspan="2">Etat<br>surface</th><th rowspan="2">Classe<br>béton</th></tr>
        <tr><th>d1</th><th>d2</th><th>d3</th><th>d4</th><th>d5</th><th>d6</th><th>h1</th><th>h2</th><th>h3</th></tr>
      </thead><tbody>${lignes.map((l) => `<tr><td>${esc(l.numero_pv)}</td><td>${esc(l.numero)}</td><td>${esc(l.age_label)}</td>
        ${(['d1', 'd2', 'd3', 'd4', 'd5', 'd6', 'h1', 'h2', 'h3', 'masse', 'charge'] as BetonMesure[]).map((k) => `<td>${v(l, k)}</td>`).join('')}
        <td>${vide ? '' : esc(l.rupture)}</td><td>${vide ? '' : esc(l.surface)}</td><td class="g">${esc(l.classe_beton_rapport ?? l.classe_beton)}</td></tr>`).join('')}</tbody></table>
      <div class="bas"><p class="note">(*): &nbsp;Si incorrecte le type de rupture le plus proche doit être indiqué</p>${validation()}</div>`
  } else if (type === 'fendage') {
    corps = entete(['Détermination de la résistance en traction', 'par fendage d\'éprouvettes', 'NM EN 12390 IC 10.1.456(2021)'], 'EN T-64-01', '02/06/2022')
      + `<div class="lignes">
        <div class="l6">Conditions de conservation : &nbsp;<b>Dans une chambre à 20°C± 2°C,hygrométrie &gt;= 95% selon la norme NM EN 12390-2</b></div>
        <div class="l6">Etat d'humidité de l'éprouvette: ${pts}</div>
        <div class="l3">Réference de la balance utilisée : ${pts}</div><div class="l3">Réference de la presse utilisée : ${pts}</div>
        <div class="l3">Code piéd a coulisse : ${pts}</div><div class="l3">Réf régle : ${pts}</div>
        <div class="l3">Réf lame d'épaisseur : ${pts}</div><div class="l3">T° d'essai: ${pts}</div>
      </div>
      <table class="grille"><thead>
        <tr><th rowspan="2">N° PV</th><th rowspan="2">N°<br>Eprouvette</th><th rowspan="2">Date de<br>l'essai</th><th rowspan="2">Age à<br>l'essai</th><th rowspan="2">Charge<br>maximale<br>F(N)</th>
          <th colspan="2">Dimensions</th><th rowspan="2">Resistance en<br>fendage<br>fct (MPa)</th><th rowspan="2">Type de la<br>rupture<br>(Corr/Incorr*)</th></tr>
        <tr><th>Diamètre<br>d(mm)</th><th>Longueur<br>L(mm)</th></tr>
      </thead><tbody>${lignes.map((l) => `<tr><td>${esc(l.numero_pv)}</td><td>${esc(l.numero)}</td><td>${esc(formatAppDate(l.date_essai))}</td><td>${esc(l.age_label)}</td>
        <td>${v(l, 'charge')}</td><td>${v(l, 'd1')}</td><td>${v(l, 'h1')}</td><td>${vide ? '' : esc(l.resistance_calculee)}</td><td>${vide ? '' : esc(l.rupture)}</td></tr>`).join('')}</tbody></table>
      <div class="bas">
        <div style="display:flex;justify-content:space-between;gap:8mm;margin:3mm 2mm">
          <div>L : la longueur de l'eprouvette,en millimétre<br><br>d : le diamètre nominal de l'eprouvette,en millimétre<br><br>F: charge maximale en Newtons</div>
          <div>Résistance en fendage<br>(Le résultat est exprimer à 0.05 MPa prés &nbsp; fct= <span class="frac"><span>2 x F</span><span>π x L x d</span></span></div>
        </div>
        <p style="margin:2mm">* Si la rupture est incorrecte ,la référence du type le plus proche doit être indiquée</p>
        <p style="margin:2mm 2mm 8mm;text-decoration:underline">Observation</p>${validation()}</div>`
  } else {
    corps = entete(['RESISTANCE A LA FLEXION SUR', 'EPROUVETTES', 'NM EN 12390 IC 10.1.455(2021)'], 'EN T-63-01', '02/06/2022')
      + `<div class="lignes">
        <div class="l6">Conditions de conservation : ${pts}</div>
        <div class="l3">Etat de l'éprouvette au moment de l'essai: ${pts}</div><div class="l3">Etat de l'éprouvette à la réception : ${pts}</div>
        <div class="l3">Réf de la presse utilisée : ${pts}</div><div class="l3">Réf régle : ${pts}</div>
        <div class="l3">Type de l'appareil de chargement : Charge en deux points</div><div class="l3">T° d'essai: ${pts}</div>
      </div>
      <table class="grille"><thead>
        <tr><th rowspan="2">N° PV</th><th rowspan="2">N°<br>Eprouvette</th><th rowspan="2">Date de<br>l'essai</th><th rowspan="2">Age à<br>l'essai</th><th rowspan="2">Charge<br>maximale<br>F(N)</th>
          <th colspan="3">Dimensions nominales</th><th rowspan="2">Resistance en<br>fendage<br>fct (MPa)</th><th rowspan="2">Emplacement<br>de la rupture</th><th rowspan="2">Etat de<br>l'humidité à<br>la surface de<br>l'éprouvette</th></tr>
        <tr><th>D1<br>(mm)</th><th>d2<br>(mm)</th><th>l<br>(mm)</th></tr>
      </thead><tbody>${lignes.map((l) => `<tr><td>${esc(l.numero_pv)}</td><td>${esc(l.numero)}</td><td>${esc(formatAppDate(l.date_essai))}</td><td>${esc(l.age_label)}</td>
        <td>${v(l, 'charge')}</td><td>${v(l, 'd1')}</td><td>${v(l, 'd2')}</td><td>${v(l, 'h1')}</td><td>${vide ? '' : esc(l.resistance_calculee)}</td><td>${vide ? '' : esc(l.rupture)}</td><td>${vide ? '' : esc(l.humidite)}</td></tr>`).join('')}</tbody></table>
      <div class="bas"><div class="legende" style="margin-top:5mm">
          <div><b style="font-family:inherit">Légende</b><br>1 Rouleau de chargement (rotatif,inclinable)<br>2 Rouleau d'appui<br>3 Rouleau d'appui (rotatif,inclinable)<br><b style="font-family:inherit">La résistance en flexion est donné par l'équation suivante:</b></div>
          <div>fct = <span class="frac"><span>F x l</span><span>d1 x (d2)²</span></span></div>
        </div>${validation('Nom')}</div>`
  }

  const w = window.open('', '_blank')
  if (!w) return
  w.document.write(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Liste d'écrasement</title><style>${CSS}</style></head><body>${corps}
    <script>window.onload=function(){setTimeout(function(){window.print()},250)}<\/script></body></html>`)
  w.document.close()
}
