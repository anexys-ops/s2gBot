/** Ce qu'il faut d'un dossier pour le rattacher à un chantier (fiche complète ou allégée). */
type DossierLie = { id: number; client_id: number; site_id: number }

export function dossiersForChantier<T extends DossierLie>(
  dossiers: T[],
  clientId: number,
  siteId: number,
): T[] {
  return dossiers.filter((d) => d.client_id === clientId && d.site_id === siteId)
}

/** Auto-link when exactly one dossier matches client + chantier. */
export function resolveUniqueDossierForChantier(
  dossiers: DossierLie[],
  clientId: number,
  siteId: number,
): number | undefined {
  const matches = dossiersForChantier(dossiers, clientId, siteId)
  return matches.length === 1 ? matches[0]!.id : undefined
}
