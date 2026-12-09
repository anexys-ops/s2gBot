/** Contenu du guide des procédures (page /aide). */

export type HelpServiceKey =
  | 'commercial'
  | 'planification'
  | 'terrain'
  | 'laboratoire'
  | 'ingenierie'
  | 'materiel'
  | 'administration'

export type HelpService = {
  key: HelpServiceKey
  label: string
  /** Une phrase : à qui s'adresse le service et ce qu'il produit. */
  summary: string
}

/** Lien vers une autre procédure du guide, avec la condition qui s'applique. */
export type HelpLink = {
  doc: string
  note?: string
}

export type HelpProcedure = {
  /** Identifiant stable, utilisé dans l'URL (?doc=…). */
  id: string
  service: HelpServiceKey
  title: string
  /** Ce qu'est le document, en une ou deux phrases. */
  intro: string
  /** Écran de l'application où l'on crée le document. */
  where: { label: string; to?: string }
  /** Numérotation affichée (ex. « DOS-2026-0067/HQ »). */
  numbering?: string
  prerequisites?: string[]
  steps: string[]
  required?: string[]
  /** Documents dont celui-ci dépend. */
  parents?: HelpLink[]
  /** Documents que l'on peut créer à partir de celui-ci, ou qu'il crée automatiquement. */
  children?: HelpLink[]
  statuses?: string[]
  /** Points d'attention, messages d'erreur fréquents, droits nécessaires. */
  tips?: string[]
}
