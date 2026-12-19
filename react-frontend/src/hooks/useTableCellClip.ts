import { useEffect } from 'react'

/** Longueur à partir de laquelle une cellule de texte est tronquée (le reste est lisible en infobulle). */
const CLIP_MIN_CHARS = 42

/** Une cellule qui contient un champ, un bouton ou une mise en page sur plusieurs lignes n'est jamais tronquée. */
const SKIP_SELECTOR = 'input,select,textarea,button,svg,img,table,ul,ol,br,details,label'

function isPlainTextCell(td: HTMLTableCellElement): boolean {
  if (td.querySelector(SKIP_SELECTOR)) return false
  for (const child of Array.from(td.children)) {
    const display = getComputedStyle(child).display
    if (display !== 'inline' && display !== 'inline-block' && display !== 'inline-flex') return false
  }
  return true
}

function clipCells(root: ParentNode): void {
  const cells = root.querySelectorAll<HTMLTableCellElement>('.data-table tbody td')
  cells.forEach((td) => {
    const text = (td.textContent ?? '').replace(/\s+/g, ' ').trim()
    const wasClipped = td.dataset.clip === '1'
    const shouldClip = text.length >= CLIP_MIN_CHARS && (td.title === '' || wasClipped) && isPlainTextCell(td)
    if (shouldClip) {
      if (!wasClipped) td.dataset.clip = '1'
      if (td.title !== text) td.title = text
    } else if (wasClipped) {
      delete td.dataset.clip
      td.removeAttribute('title')
    }
  })
}

/**
 * Dans tous les tableaux de liste, limite la largeur des cellules de texte long (chantier, libellé, notes…)
 * et met le texte complet en infobulle. Global : aucun écran n'a besoin de le déclarer.
 */
export function useTableCellClip(): void {
  useEffect(() => {
    let frame = 0
    const schedule = () => {
      if (frame) return
      frame = window.setTimeout(() => {
        frame = 0
        clipCells(document)
      }, 120)
    }
    const observer = new MutationObserver((mutations) => {
      // Nos propres écritures (title, data-clip) ne doivent pas relancer un passage.
      if (mutations.every((m) => m.type === 'attributes')) return
      schedule()
    })
    observer.observe(document.body, { childList: true, subtree: true, characterData: true })
    schedule()
    return () => {
      observer.disconnect()
      if (frame) window.clearTimeout(frame)
    }
  }, [])
}
