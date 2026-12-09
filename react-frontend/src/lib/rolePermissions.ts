import type { User } from '../api/client'

/**
 * Droits d'action alignés sur les contrôles de l'API : un bouton n'est affiché
 * que si le serveur l'accepte pour ce rôle.
 */
type MaybeUser = Pick<User, 'role'> | null | undefined

const isAdmin = (u: MaybeUser) => u?.role === 'lab_admin'
const isResponsable = (u: MaybeUser) => u?.role === 'responsable'

/** Admin ou responsable : validation, gel, suppression d'OM et de tâches (canValidateStatus). */
export const canManageValidation = (u: MaybeUser) => isAdmin(u) || isResponsable(u)

/** Confirmer un BC, valider un BL : route `role:responsable` + contrôle isLab() → admin seul en pratique. */
export const canConfirmCommercialDocs = (u: MaybeUser) => isAdmin(u)

/** Modifier / supprimer un article du catalogue (ArticlePolicy : admin seul). */
export const canEditCatalogueArticle = (u: MaybeUser) => isAdmin(u)

/** Consulter le matériel (User::canViewEquipment : rôles labo et responsable). */
export const canViewEquipment = (u: MaybeUser) => u?.role === 'lab_admin' || u?.role === 'lab_technician' || isResponsable(u)

/** Créer / modifier / supprimer un équipement (admin seul). */
export const canEditEquipment = (u: MaybeUser) => isAdmin(u)
