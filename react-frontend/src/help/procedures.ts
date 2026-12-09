import type { HelpProcedure, HelpService } from './types'
import { COMMERCIAL_PROCEDURES } from './procedures-commercial'
import { OPERATIONS_PROCEDURES } from './procedures-operations'
import { LAB_PROCEDURES } from './procedures-lab'

export const HELP_SERVICES: HelpService[] = [
  { key: 'commercial', label: 'Commercial', summary: 'Clients, chantiers, dossiers, devis, bons de commande, bons de livraison, factures, règlements et avoirs.' },
  { key: 'planification', label: 'Planification', summary: 'Ordres de mission générés depuis les bons de commande et affectation des techniciens.' },
  { key: 'terrain', label: 'Terrain', summary: 'Tâches terrain, PV et étiquettes, mesures, notes de frais.' },
  { key: 'laboratoire', label: 'Laboratoire', summary: 'Réception des FOLD, tâches et formulaires d’essai, rapports d’essais.' },
  { key: 'ingenierie', label: 'Ingénierie', summary: 'Rapports de mission ; les tâches ingénieur suivent la même procédure que les tâches terrain.' },
  { key: 'materiel', label: 'Matériel', summary: 'Équipements, étalonnages, affectations sur chantier et consommables.' },
  { key: 'administration', label: 'Configuration', summary: 'Catalogue, types d’essais, utilisateurs, groupes, agences et modèles PDF.' },
]

export const HELP_PROCEDURES: HelpProcedure[] = [
  ...COMMERCIAL_PROCEDURES,
  ...OPERATIONS_PROCEDURES,
  ...LAB_PROCEDURES,
]
