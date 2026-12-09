import { describe, expect, it } from 'vitest'
import { canConfirmCommercialDocs, canEditCatalogueArticle, canManageValidation, canViewEquipment } from './rolePermissions'

const as = (role: string) => ({ role } as never)

describe('rolePermissions (alignés sur l’API)', () => {
  it('validation / gel / suppression : admin et responsable', () => {
    expect(canManageValidation(as('lab_admin'))).toBe(true)
    expect(canManageValidation(as('responsable'))).toBe(true)
    expect(canManageValidation(as('lab_technician'))).toBe(false)
  })
  it('confirmer BC / valider BL et modifier un article : admin seul', () => {
    expect(canConfirmCommercialDocs(as('lab_admin'))).toBe(true)
    expect(canConfirmCommercialDocs(as('responsable'))).toBe(false)
    expect(canEditCatalogueArticle(as('lab_technician'))).toBe(false)
  })
  it('matériel : rôles labo', () => {
    expect(canViewEquipment(as('lab_technician'))).toBe(true)
    expect(canViewEquipment(as('responsable'))).toBe(false)
  })
})
