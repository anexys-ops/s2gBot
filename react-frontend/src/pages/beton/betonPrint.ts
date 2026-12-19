import styles from './beton-rapport.css?inline'

/**
 * Imprime un document béton dans un cadre isolé : seules ses pages A4 partent à l'impression,
 * sans le menu ni le reste de l'application. `paysage` bascule le format de page.
 */
export function imprimerDocumentBeton(element: HTMLElement | null, titre: string, paysage = false) {
  if (!element) return
  const frame = document.createElement('iframe')
  frame.setAttribute('aria-hidden', 'true')
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden'
  document.body.appendChild(frame)
  const doc = frame.contentDocument
  if (!doc) return
  const titreSur = titre.replace(/[<>&]/g, ' ')
  doc.open()
  doc.write(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${titreSur}</title><base href="${window.location.origin}/">`
    + `<style>${styles}${paysage ? '@media print{@page{size:A4 landscape;margin:0}}' : ''}</style></head><body>${element.outerHTML}</body></html>`)
  doc.close()
  const lancer = () => {
    frame.contentWindow?.focus()
    frame.contentWindow?.print()
    window.setTimeout(() => frame.remove(), 60_000)
  }
  const images = Array.from(doc.images).filter((img) => !img.complete)
  if (images.length === 0) {
    window.setTimeout(lancer, 150)
    return
  }
  let restantes = images.length
  const fini = () => { restantes -= 1; if (restantes === 0) window.setTimeout(lancer, 100) }
  images.forEach((img) => { img.addEventListener('load', fini); img.addEventListener('error', fini) })
}
