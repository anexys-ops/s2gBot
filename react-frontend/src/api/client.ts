import { enqueueOfflineRequest } from '../lib/offlineQueue'
import { parseApiErrorResponse } from '../lib/errors'

const API_BASE = '/api'

function getToken(): string | null {
  return localStorage.getItem('token')
}

const AUTH_PUBLIC_PATHS = new Set(['/login', '/register', '/forgot-password', '/reset-password'])

function authPathBase(path: string): string {
  return path.split('?')[0] ?? path
}

/** Invalidate SPA session after a protected API returned 401 (expired / revoked token). */
function invalidateSessionAndRedirect(): void {
  localStorage.removeItem('token')
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('s2g:session-expired'))
    if (!window.location.pathname.startsWith('/login')) {
      window.location.href = '/login'
    }
  }
}

function handleApiUnauthorized(path: string, hadToken: boolean): never {
  const base = authPathBase(path)
  if (AUTH_PUBLIC_PATHS.has(base)) {
    throw new Error(base === '/login' ? 'Identifiants invalides' : 'Non autorisé')
  }
  if (hadToken) {
    invalidateSessionAndRedirect()
  }
  throw new Error('Session expirée — reconnectez-vous.')
}

export async function api<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getToken()
  const hadToken = Boolean(token)
  const headers: HeadersInit = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    ...(options.headers as Record<string, string>),
  }
  if (token) {
    (headers as Record<string, string>)['Authorization'] = `Bearer ${token}`
  }

  const method = (options.method ?? 'GET').toUpperCase()
  if (typeof navigator !== 'undefined' && !navigator.onLine && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    const bodyStr = typeof options.body === 'string' ? options.body : null
    enqueueOfflineRequest(`${API_BASE}${path}`, method, bodyStr)
    throw new Error(
      `Hors ligne : la requête est en file d'attente locale. Elle pourra être rejouée manuellement ou après reconnexion (fonction expérimentale).`,
    )
  }

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers })
  if (res.status === 401) {
    handleApiUnauthorized(path, hadToken)
  }
  const contentType = res.headers.get('content-type') ?? ''
  let data: unknown = {}
  if (contentType.includes('application/json')) {
    data = await res.json().catch(() => ({}))
  } else if (!res.ok) {
    throw await parseApiErrorResponse(res)
  }
  if (!res.ok) {
    throw await parseApiErrorResponse(res, data)
  }
  return data as T
}

export type LaravelPaginator<T> = {
  data: T[]
  current_page: number
  last_page: number
  per_page: number
  total: number
}

/** Double authentification : état de l'utilisateur, mise en place et réponses de la connexion. */
export type TwoFactorState = { active: boolean; echeance: string | null; jours_restants: number | null; delai_jours: number }
export type TwoFactorSetup = { secret: string; otpauth_url: string }
export type LoginResponse =
  | { user: User; token: string; recovery_codes?: string[]; two_factor?: undefined }
  | { two_factor: 'code'; message: string; token?: undefined }
  | { two_factor: 'setup'; setup: TwoFactorSetup; message: string; token?: undefined }

export const authApi = {
  login: (email: string, password: string, code?: string) =>
    api<LoginResponse>('/login', {
      method: 'POST',
      body: JSON.stringify({ email, password, ...(code ? { code } : {}) }),
    }),
  twoFactorSetup: () => api<TwoFactorSetup>('/two-factor/setup', { method: 'POST' }),
  twoFactorConfirm: (code: string) =>
    api<{ recovery_codes: string[]; two_factor: TwoFactorState }>('/two-factor/confirm', { method: 'POST', body: JSON.stringify({ code }) }),
  twoFactorReset: (userId: number) => api<{ two_factor: TwoFactorState }>(`/users/${userId}/two-factor`, { method: 'DELETE' }),
  forgotPassword: (email: string) =>
    api<{ message: string }>('/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  resetPassword: (body: { email: string; token: string; password: string; password_confirmation: string }) =>
    api<{ message: string }>('/reset-password', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  register: (body: RegisterBody) =>
    api<{ user: User; token: string }>('/register', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  /** Clients / chantiers pour le formulaire d'inscription (sans token). */
  registerClients: () => api<Array<{ id: number; name: string }>>('/register/clients'),
  registerSites: (clientId: number) =>
    api<Array<{ id: number; name: string; client_id: number }>>(
      `/register/sites?client_id=${encodeURIComponent(String(clientId))}`,
    ),
  registerAgencies: (clientId: number) =>
    api<AgencyRow[]>(`/register/agencies?client_id=${encodeURIComponent(String(clientId))}`),
  logout: () => api('/logout', { method: 'POST' }),
  user: () => api<User>('/user'),
}

export interface ApiTokenRow {
  id: number
  name: string
  last_used_at: string | null
  created_at: string
  is_spa: boolean
}

export interface AccessGroupRow {
  id: number
  name: string
  slug: string
  description?: string | null
  permissions?: string[] | null
  users_count?: number
}

export const accountApi = {
  updateProfile: (body: { name?: string; email?: string; phone?: string | null }) =>
    api<User>('/user/profile', { method: 'PUT', body: JSON.stringify(body) }),
  updatePassword: (body: { current_password: string; password: string; password_confirmation: string }) =>
    api<{ message: string }>('/user/password', { method: 'PUT', body: JSON.stringify(body) }),
  listApiTokens: () => api<{ data: ApiTokenRow[] }>('/user/api-tokens'),
  createApiToken: (name: string) =>
    api<{ token: string; token_type: string; name: string; message: string }>('/user/api-tokens', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  revokeApiToken: (tokenId: number) => api(`/user/api-tokens/${tokenId}`, { method: 'DELETE' }),
}

export const permissionsCatalogApi = {
  get: () =>
    api<{ permissions: Record<string, string>; groups?: Record<string, string[]> }>('/permissions/catalog'),
}

/** Annuaire du personnel interne, non paginé — alimente les combos « Assigné à », « Technicien »… */
export const staffApi = {
  list: async (): Promise<User[]> => {
    const rows = await api<Array<{ id: number; name: string; email?: string; role?: string; poste?: string | null; agency_id?: number | null }>>('/staff-users')
    return rows.map((r) => ({ id: r.id, name: r.name, email: r.email ?? '', role: r.role ?? '', poste: r.poste ?? null, agency_id: r.agency_id ?? null }))
  },
}

/** Tri et filtres communs à toutes les vues liste (cf. App\\Support\\ListQuery côté API). */
export type ListSortDirection = 'asc' | 'desc'
export type ListQueryParams = {
  sort?: string
  direction?: ListSortDirection
  client_id?: number
  created_from?: string
  created_to?: string
  /** Taille de page choisie dans la barre de pagination (25, 50 ou 100). */
  per_page?: number
}

function appendListParams(q: URLSearchParams, p?: ListQueryParams) {
  if (!p) return
  if (p.sort) q.set('sort', p.sort)
  if (p.direction) q.set('direction', p.direction)
  if (p.client_id && !q.has('client_id')) q.set('client_id', String(p.client_id))
  if (p.created_from) q.set('created_from', p.created_from)
  if (p.created_to) q.set('created_to', p.created_to)
  if (p.per_page) q.set('per_page', String(p.per_page))
}

export const adminUsersApi = {
  list: (params?: { search?: string; page?: number } & ListQueryParams) => {
    const q = new URLSearchParams()
    if (params?.search) q.set('search', params.search)
    if (params?.page) q.set('page', String(params.page))
    appendListParams(q, params)
    const s = q.toString()
    return api<LaravelPaginator<User>>(`/admin/users${s ? `?${s}` : ''}`)
  },
  get: (id: number) => api<User>(`/admin/users/${id}`),
  create: (body: {
    name: string
    email: string
    password: string
    phone?: string | null
    poste?: string | null
    expense_taux_km?: number | null
    expense_plafond_repas?: number | null
    expense_forfait_repas?: number | null
    role: string
    client_id?: number | null
    site_id?: number | null
    access_group_ids?: number[]
    agency_ids?: number[]
    agency_id?: number | null
    lab_centre_group_ids?: number[]
  }) => api<User>('/admin/users', { method: 'POST', body: JSON.stringify(body) }),
  update: (
    id: number,
    body: Partial<{
      name: string
      email: string
      password: string
      phone: string | null
      poste: string | null
      expense_taux_km: number | null
      expense_plafond_repas: number | null
      expense_forfait_repas: number | null
      role: string
      client_id: number | null
      site_id: number | null
      access_group_ids: number[]
      agency_ids: number[]
      agency_id?: number | null
      lab_centre_group_ids: number[]
    }>,
  ) => api<User>(`/admin/users/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  delete: (id: number) => api(`/admin/users/${id}`, { method: 'DELETE' }),
}

export const accessGroupsApi = {
  list: () => api<{ data: AccessGroupRow[] }>('/admin/access-groups'),
  get: (id: number) => api<AccessGroupRow & { users?: Pick<User, 'id' | 'name' | 'email' | 'role'>[] }>(
    `/admin/access-groups/${id}`,
  ),
  create: (body: { name: string; slug?: string; description?: string | null; permissions?: string[] }) =>
    api<AccessGroupRow>('/admin/access-groups', { method: 'POST', body: JSON.stringify(body) }),
  update: (
    id: number,
    body: Partial<{ name: string; slug: string; description: string | null; permissions: string[] }>,
  ) => api<AccessGroupRow>(`/admin/access-groups/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  delete: (id: number) => api(`/admin/access-groups/${id}`, { method: 'DELETE' }),
}

export interface AgencyRow {
  id: number
  client_id: number
  name: string
  code?: string | null
  is_headquarters?: boolean
}

export const agenciesApi = {
  listForClient: (clientId: number) => api<AgencyRow[]>(`/clients/${clientId}/agencies`),
}

/** Client réduit à ce qu'il faut pour le choisir dans une liste (GET /clients?light=1). */
export type ClientOption = Pick<Client, 'id' | 'name'> & Partial<Pick<Client, 'city' | 'email' | 'ice' | 'ca_annuel_tva_regime'>>
/** Chantier réduit à ce qu'il faut pour le choisir dans une liste (GET /sites?light=1). */
export type SiteOption = Pick<Site, 'id' | 'name' | 'client_id'> & Partial<Pick<Site, 'reference' | 'address' | 'travel_fee_quote_ht' | 'travel_fee_label' | 'agency_id'>>
/** Dossier réduit à ce qu'il faut pour le choisir dans une liste (GET /v1/dossiers?light=1). */
export type DossierOption = Pick<DossierRow, 'id' | 'reference' | 'titre' | 'client_id' | 'site_id' | 'statut'> &
  Partial<Pick<DossierRow, 'lab_centre_group_id'>>

export const clientsApi = {
  /** Liste allégée pour les champs de choix : identifiant, nom, ville, e-mail, ICE. */
  options: () => api<ClientOption[]>('/clients?light=1'),
  list: (params?: { search?: string; commercial_id?: number; with_gps?: boolean }) => {
    const q = new URLSearchParams()
    if (params?.search) q.set('search', params.search)
    if (params?.commercial_id) q.set('commercial_id', String(params.commercial_id))
    if (params?.with_gps) q.set('with_gps', '1')
    const s = q.toString()
    return api<Client[]>(`/clients${s ? `?${s}` : ''}`)
  },
  listPaginated: (params?: {
    search?: string
    commercial_id?: number
    view?: string
    page?: number
    per_page?: number
  } & ListQueryParams) => {
    const q = new URLSearchParams()
    if (params?.search) q.set('search', params.search)
    if (params?.commercial_id) q.set('commercial_id', String(params.commercial_id))
    if (params?.view && params.view !== 'all') q.set('view', params.view)
    q.set('page', String(params?.page ?? 1))
    q.set('per_page', String(params?.per_page ?? 20))
    appendListParams(q, params)
    return api<LaravelPaginator<Client>>(`/clients?${q.toString()}`)
  },
  get: (id: number) => api<Client>(`/clients/${id}`),
  create: (body: Partial<Client>) => api<Client>('/clients', { method: 'POST', body: JSON.stringify(body) }),
  update: (id: number, body: Partial<Client>) => api<Client>(`/clients/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  delete: (id: number) => api(`/clients/${id}`, { method: 'DELETE' }),
  syncLabAgencies: (id: number, labAgencyIds: number[]) =>
    api<Client>(`/clients/${id}/lab-agencies`, {
      method: 'PUT',
      body: JSON.stringify({ lab_agency_ids: labAgencyIds }),
    }),
  portalCatalog: () =>
    api<{ modules: { key: string; label: string }[]; defaults: string[] }>('/clients/portal/catalog'),
  syncPortalModules: (id: number, portalModules: string[]) =>
    api<{ portal_modules: string[] }>(`/clients/${id}/portal-modules`, {
      method: 'PUT',
      body: JSON.stringify({ portal_modules: portalModules }),
    }),
  commercialOverview: (id: number) => api<ClientCommercialOverview>(`/clients/${id}/commercial-overview`),
}

export interface ClientAddress {
  id: number
  client_id: number
  type: string
  label?: string
  line1: string
  line2?: string
  postal_code?: string
  city?: string
  country?: string
  is_default?: boolean
}

export interface Attachment {
  id: number
  path: string
  original_filename: string
  mime_type?: string
  size_bytes: number
  uploaded_by?: number
  created_at?: string
}

export interface CommercialDocumentLink {
  id: number
  source_type: string
  source_id: number
  target_type: string
  target_id: number
  relation: string
}

/** Mise en page PDF (rapports / documents) — aligné sur `AppBranding::defaultLayoutConfig`. */
export type PdfLayoutConfig = Record<string, unknown>

export interface DocumentPdfTemplateRow {
  id: number
  document_type: string
  slug: string
  name: string
  blade_view: string
  is_default: boolean
  is_active?: boolean
  layout_config?: PdfLayoutConfig
}

export const clientAddressesApi = {
  list: (clientId: number) => api<ClientAddress[]>(`/clients/${clientId}/addresses`),
  create: (clientId: number, body: Partial<ClientAddress>) =>
    api<ClientAddress>(`/clients/${clientId}/addresses`, { method: 'POST', body: JSON.stringify(body) }),
  update: (addressId: number, body: Partial<ClientAddress>) =>
    api<ClientAddress>(`/client-addresses/${addressId}`, { method: 'PUT', body: JSON.stringify(body) }),
  delete: (addressId: number) => api(`/client-addresses/${addressId}`, { method: 'DELETE' }),
}

export interface ClientContactRow {
  id: number
  client_id: number
  created_at?: string | null
  client?: Pick<Client, 'id' | 'name' | 'email' | 'phone' | 'city'>
  contact_type?: 'facturation' | 'livraison' | 'technique' | 'chantier' | 'commercial' | 'autre' | null
  prenom: string
  nom: string
  poste?: string | null
  departement?: string | null
  email?: string | null
  telephone_direct?: string | null
  telephone_mobile?: string | null
  is_principal?: boolean
  notes?: string | null
}

export const clientContactsApi = {
  listAll: (params?: { search?: string }) => {
    const q = new URLSearchParams()
    if (params?.search) q.set('search', params.search)
    const s = q.toString()
    return api<ClientContactRow[]>(`/client-contacts${s ? `?${s}` : ''}`)
  },
  list: (clientId: number) => api<ClientContactRow[]>(`/clients/${clientId}/contacts`),
  create: (clientId: number, body: Partial<ClientContactRow> & { prenom: string; nom: string }) =>
    api<ClientContactRow>(`/clients/${clientId}/contacts`, { method: 'POST', body: JSON.stringify(body) }),
  update: (id: number, body: Partial<ClientContactRow>) =>
    api<ClientContactRow>(`/client-contacts/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  delete: (id: number) => api(`/client-contacts/${id}`, { method: 'DELETE' }),
}

export const attachmentsApi = {
  list: (attachableType: string, attachableId: number) =>
    api<Attachment[]>(`/attachments?attachable_type=${attachableType}&attachable_id=${attachableId}`),
  async upload(file: File, attachableType: string, attachableId: number): Promise<Attachment> {
    const token = getToken()
    const fd = new FormData()
    fd.append('file', file)
    fd.append('attachable_type', attachableType)
    fd.append('attachable_id', String(attachableId))
    const res = await fetch(`${API_BASE}/attachments`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}`, Accept: 'application/json' } : { Accept: 'application/json' },
      body: fd,
    })
    if (res.status === 401) {
      handleApiUnauthorized('/attachments', Boolean(token))
    }
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.message || `Erreur ${res.status}`)
    return data as Attachment
  },
  delete: (id: number) => api(`/attachments/${id}`, { method: 'DELETE' }),
  download: async (attachmentId: number, filename: string) => {
    const token = getToken()
    const res = await fetch(`${API_BASE}/attachments/${attachmentId}/download`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
    if (res.status === 401) {
      handleApiUnauthorized(`/attachments/${attachmentId}/download`, Boolean(token))
    }
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    a.click()
    URL.revokeObjectURL(url)
  },
}

export const commercialLinksApi = {
  list: (documentType: string, documentId: number) =>
    api<CommercialDocumentLink[]>(`/commercial-links?document_type=${documentType}&document_id=${documentId}`),
  create: (body: {
    source_type: string
    source_id: number
    target_type: string
    target_id: number
    relation: string
  }) => api<CommercialDocumentLink>('/commercial-links', { method: 'POST', body: JSON.stringify(body) }),
  delete: (id: number) => api(`/commercial-links/${id}`, { method: 'DELETE' }),
}

export const documentPdfTemplatesApi = {
  list: (documentType?: string, activeOnly?: boolean) => {
    const q = new URLSearchParams()
    if (documentType) q.set('document_type', documentType)
    if (activeOnly) q.set('active_only', '1')
    const s = q.toString()
    return api<{ data: DocumentPdfTemplateRow[] }>(
      s ? `/document-pdf-templates?${s}` : '/document-pdf-templates',
    )
  },
  options: () =>
    api<{ document_types: string[]; blade_views: Record<string, string[]> }>('/document-pdf-templates/options'),
  get: (id: number) => api<DocumentPdfTemplateRow>(`/document-pdf-templates/${id}`),
  create: (body: {
    document_type: string
    name: string
    slug?: string
    blade_view?: string
    layout_config?: PdfLayoutConfig
    is_default?: boolean
    is_active?: boolean
    clone_from_id?: number
  }) => api<DocumentPdfTemplateRow>('/document-pdf-templates', { method: 'POST', body: JSON.stringify(body) }),
  update: (
    id: number,
    body: {
      is_default?: boolean
      is_active?: boolean
      name?: string
      blade_view?: string
      layout_config?: PdfLayoutConfig
    },
  ) => api<DocumentPdfTemplateRow>(`/document-pdf-templates/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  delete: (id: number) => api<void>(`/document-pdf-templates/${id}`, { method: 'DELETE' }),
}

export type ExtrafieldEntityType =
  | 'client'
  | 'site'
  | 'order'
  | 'invoice'
  | 'quote'
  | 'article'
  | 'dossier'
  | 'bon_commande'
  | 'bon_livraison'
  | 'mission'
  | 'equipment'

export interface ExtrafieldSelectOption {
  value: string
  label: string
}

export interface ExtrafieldDefinitionRow {
  id: number
  entity_type: ExtrafieldEntityType
  code: string
  label: string
  field_type: string
  select_options?: ExtrafieldSelectOption[] | null
  sort_order: number
  required: boolean
}

export type DocumentStatusDefinitionRow = {
  id: number
  document_type: string
  code: string
  label: string
  sort_order: number
  is_initial: boolean
  is_terminal: boolean
  color_key: string | null
  active: boolean
}

export type DocumentStatusDocumentType = {
  type: string
  label: string
}

export const documentStatusDefinitionsApi = {
  documentTypes: () =>
    api<{ data: DocumentStatusDocumentType[] }>('/document-status-definitions/document-types'),
  list: (documentType?: string, activeOnly = false) => {
    const params = new URLSearchParams()
    if (documentType) params.set('document_type', documentType)
    if (activeOnly) params.set('active_only', '1')
    const qs = params.toString()
    return api<{ data: DocumentStatusDefinitionRow[] }>(
      qs ? `/document-status-definitions?${qs}` : '/document-status-definitions',
    )
  },
  create: (body: {
    document_type: string
    code: string
    label: string
    sort_order?: number
    is_initial?: boolean
    is_terminal?: boolean
    color_key?: string | null
    active?: boolean
  }) => api<DocumentStatusDefinitionRow>('/document-status-definitions', { method: 'POST', body: JSON.stringify(body) }),
  update: (
    id: number,
    body: Partial<{
      label: string
      sort_order: number
      is_initial: boolean
      is_terminal: boolean
      color_key: string | null
      active: boolean
    }>,
  ) =>
    api<DocumentStatusDefinitionRow>(`/document-status-definitions/${id}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  delete: (id: number) => api(`/document-status-definitions/${id}`, { method: 'DELETE' }),
}

export const extrafieldDefinitionsApi = {
  list: (entityType?: ExtrafieldEntityType) =>
    api<{ data: ExtrafieldDefinitionRow[] }>(
      entityType ? `/extrafield-definitions?entity_type=${entityType}` : '/extrafield-definitions',
    ),
  create: (body: {
    entity_type: ExtrafieldEntityType
    code: string
    label: string
    field_type: string
    select_options?: ExtrafieldSelectOption[]
    sort_order?: number
    required?: boolean
  }) => api<ExtrafieldDefinitionRow>('/extrafield-definitions', { method: 'POST', body: JSON.stringify(body) }),
  update: (
    id: number,
    body: Partial<{
      label: string
      field_type: string
      select_options: ExtrafieldSelectOption[] | null
      sort_order: number
      required: boolean
    }>,
  ) => api<ExtrafieldDefinitionRow>(`/extrafield-definitions/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  delete: (id: number) => api(`/extrafield-definitions/${id}`, { method: 'DELETE' }),
}

export const extrafieldValuesApi = {
  list: (entityType: ExtrafieldEntityType, entityId: number) =>
    api<{ data: { definition: ExtrafieldDefinitionRow; value: string | null }[] }>(
      `/extrafield-values?entity_type=${entityType}&entity_id=${entityId}`,
    ),
  sync: (body: { entity_type: ExtrafieldEntityType; entity_id: number; values: Record<string, unknown> }) =>
    api<{ data: { definition: ExtrafieldDefinitionRow; value: string | null }[] }>('/extrafield-values', {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
}

export const moduleSettingsApi = {
  get: (moduleKey: string) =>
    api<{ module_key: string; settings: Record<string, unknown> }>(`/module-settings/${moduleKey}`),
  update: (moduleKey: string, settings: Record<string, unknown>) =>
    api<{ module_key: string; settings: Record<string, unknown> }>(`/module-settings/${moduleKey}`, {
      method: 'PUT',
      body: JSON.stringify({ settings }),
    }),
}

export type FxRatesSettings = {
  enabled?: boolean
  provider?: 'frankfurter'
  base_currency?: string
  cache_ttl_minutes?: number
  fallback_rates?: Record<string, number>
  extra_currencies?: { code: string; label: string; name: string }[]
}

export type FxRateStatusRow = {
  code: string
  label: string
  name: string
  rate: number | null
  fetched_at: string | null
  source: 'api' | 'fallback' | null
}

export type FxRatesStatus = FxRatesSettings & {
  last_refresh_at: string | null
  rates: FxRateStatusRow[]
}

export const fxRatesApi = {
  catalog: () =>
    api<{ base_currency: string; currencies: { code: string; label: string; name: string }[] }>(
      '/currencies',
    ),
  get: (params: { from: string; to?: string; date?: string }) => {
    const q = new URLSearchParams()
    q.set('from', params.from)
    if (params.to) q.set('to', params.to)
    if (params.date) q.set('date', params.date)
    return api<{
      from: string
      to: string
      rate: number
      date: string
      label_from: string
      label_to: string
    }>(`/fx-rates?${q.toString()}`)
  },
  settings: () => api<FxRatesSettings>('/fx-rates/settings'),
  status: () => api<FxRatesStatus>('/fx-rates/status'),
  refresh: () => api<FxRatesStatus>('/fx-rates/refresh', { method: 'POST' }),
}

export interface RefPackageRow {
  id: number
  ref_famille_package_id: number
  code: string
  libelle: string
  description?: string | null
  prix_ht: string
  prix_ht_formate?: string
  tva_rate: string
  actif: boolean
  famille_package?: RefFamillePackageRow & { article?: RefArticleRow }
}

export interface RefFamillePackageRow {
  id: number
  ref_article_id: number
  code: string
  libelle: string
  description?: string | null
  ordre: number
  actif: boolean
  packages?: RefPackageRow[]
}

export interface RefResultatRow {
  id: number
  ref_article_id: number
  code: string
  libelle: string
  norme?: string | null
  valeur_seuil?: string | null
}

export interface RefParametreEssaiRow {
  id: number
  ref_article_id: number
  code: string
  libelle: string
  unite?: string | null
  valeur_min?: string | null
  valeur_max?: string | null
  ordre: number
}

export interface RefQualificationTagRow {
  id: number
  code: string
  label: string
  display_label: string
  groupe: string
}

export interface RefArticleJalonProductRow {
  id: number
  ordre: number
  tache_code?: string | null
  tache_label?: string | null
  product?: Pick<
    RefArticleRow,
    'id' | 'code' | 'libelle' | 'unite' | 'prix_unitaire_ht' | 'tva_rate' | 'kind' | 'actif'
  > | null
}

export interface RefArticleProductJalonRow {
  id: number
  ordre: number
  jalon?: Pick<
    RefArticleRow,
    'id' | 'code' | 'libelle' | 'famille_label' | 'kind' | 'actif'
  > | null
}

export type RefArticleKind = 'jalon' | 'product' | 'legacy'

export interface RefArticleRow {
  id: number
  ref_famille_article_id: number
  ref_article_lie_id?: number | null
  code: string
  code_interne?: string | null
  sku?: string | null
  libelle: string
  description?: string | null
  description_commerciale?: string | null
  description_technique?: string | null
  /** Étiquettes métier (import HFSQL / manuel) */
  tags?: string[] | null
  unite: string
  /** Unité telle qu'importée / référence HFSQL (souvent alignée sur `unite`) */
  hfsql_unite?: string | null
  prix_unitaire_ht: string
  prix_revient_ht?: string | null
  prix_unitaire_ht_formate?: string
  tva_rate: string
  duree_estimee: number
  normes?: string | null
  actif: boolean
  /** Multi-site : visible par toutes les agences labo. */
  is_multi_site?: boolean
  visible_lab_agencies?: Pick<Agency, 'id' | 'name' | 'code' | 'is_siege'>[]
  /** S2G : jalon (regroupement) | product (descriptif) | legacy (PROLAB / hors jeu). */
  kind?: RefArticleKind
  /** Libellé famille legacy S2G (jalons). */
  famille_label?: string | null
  /** Groupe d'articles (ID, PR, CB…) : base de la numérotation Réf. labo « 0001/ID/2026 ». */
  groupe_code?: string | null
  groupe_libelle?: string | null
  famille?: RefFamilleArticleRow
  /** Article lié pour regroupement (PROLAB) */
  article_lie?: { id: number; code: string; libelle: string } | null
  famille_packages?: RefFamillePackageRow[]
  parametres_essai?: RefParametreEssaiRow[]
  test_types?: Array<{ id: number; name: string; norm?: string | null; article_action_id?: number | null }>
  resultats?: RefResultatRow[]
  qualification_tags?: RefQualificationTagRow[]
  jalon_products?: RefArticleJalonProductRow[]
  product_jalons?: RefArticleProductJalonRow[]
  /** Nombre de produits rattachés (jalons, avec `with_products_count`). */
  products_count?: number | null
}

/** Laravel ArticleResource renvoie parfois { data: article }. */
function unwrapCatalogueArticle(payload: RefArticleRow | { data: RefArticleRow }): RefArticleRow {
  if (payload && typeof payload === 'object' && 'data' in payload && payload.data && typeof payload.data === 'object') {
    return payload.data
  }
  return payload as RefArticleRow
}

export interface RefFamilleArticleRow {
  id: number
  code: string
  libelle: string
  description?: string | null
  /** v1.2.0 — couleur hex (ex. #3B82F6) pour pastille / chip de famille. */
  color?: string | null
  /** v1.2.0 — `technicien | ingenieur | labo | mixte`. */
  type_ressource?: string | null
  ordre: number
  actif: boolean
  articles?: RefArticleRow[]
}

export type RefArticleCreateInput = Partial<RefArticleRow> & {
  ref_famille_article_id: number
  code: string
  libelle: string
  kind: 'jalon' | 'product'
  qualification_tag_ids?: number[]
  product_article_ids?: number[]
  jalon_article_ids?: number[]
}

export type RefArticleUpdateInput = Partial<RefArticleRow> & {
  qualification_tag_ids?: number[]
  product_article_ids?: number[]
  jalon_article_ids?: number[]
}

export const catalogueApi = {
  familles: (params?: { with_inactif?: boolean }) => {
    const q = new URLSearchParams()
    if (params?.with_inactif) q.set('with_inactif', '1')
    const s = q.toString()
    return api<RefFamilleArticleRow[]>(`/v1/catalogue/familles${s ? `?${s}` : ''}`)
  },
  arbre: (params?: { with_inactif?: boolean }) => {
    const q = new URLSearchParams()
    if (params?.with_inactif) q.set('with_inactif', '1')
    const s = q.toString()
    return api<RefFamilleArticleRow[]>(`/v1/catalogue/arbre${s ? `?${s}` : ''}`)
  },
  articlesByFamille: (familleId: number, params?: { with_inactif?: boolean }) => {
    const q = new URLSearchParams()
    if (params?.with_inactif) q.set('with_inactif', '1')
    const s = q.toString()
    return api<RefArticleRow[]>(`/v1/catalogue/familles/${familleId}/articles${s ? `?${s}` : ''}`)
  },
  articles: (params?: {
    ref_famille_article_id?: number
    with_inactif?: boolean
    with_products_count?: boolean
    q?: string
    kind?: RefArticleKind
    qualification_tag_code?: string
  }) => {
    const q = new URLSearchParams()
    if (params?.ref_famille_article_id) q.set('ref_famille_article_id', String(params.ref_famille_article_id))
    if (params?.with_inactif) q.set('with_inactif', '1')
    if (params?.with_products_count) q.set('with_products_count', '1')
    if (params?.q?.trim()) q.set('q', params.q.trim())
    if (params?.kind) q.set('kind', params.kind)
    if (params?.qualification_tag_code?.trim()) q.set('qualification_tag_code', params.qualification_tag_code.trim())
    const s = q.toString()
    return api<RefArticleRow[]>(`/v1/catalogue/articles${s ? `?${s}` : ''}`)
  },
  qualificationTags: () => api<RefQualificationTagRow[]>('/v1/catalogue/qualification-tags'),
  packages: (params?: { ref_article_id?: number; ref_famille_package_id?: number; with_inactif?: boolean }) => {
    const q = new URLSearchParams()
    if (params?.ref_article_id) q.set('ref_article_id', String(params.ref_article_id))
    if (params?.ref_famille_package_id) q.set('ref_famille_package_id', String(params.ref_famille_package_id))
    if (params?.with_inactif) q.set('with_inactif', '1')
    const s = q.toString()
    return api<RefPackageRow[]>(`/v1/catalogue/packages${s ? `?${s}` : ''}`)
  },
  article: (id: number) =>
    api<RefArticleRow | { data: RefArticleRow }>(`/v1/catalogue/articles/${id}`).then(unwrapCatalogueArticle),
  syncArticleTestTypes: (id: number, assignments: Array<{ test_type_id: number; article_action_id: number | null }>) =>
    api<RefArticleRow | { data: RefArticleRow }>(`/v1/catalogue/articles/${id}/test-types`, {
      method: 'PUT', body: JSON.stringify({ assignments }),
    }).then(unwrapCatalogueArticle),
  createArticle: (body: RefArticleCreateInput) =>
    api<RefArticleRow | { data: RefArticleRow }>('/v1/catalogue/articles', {
      method: 'POST',
      body: JSON.stringify(body),
    }).then(unwrapCatalogueArticle),
  updateArticle: (id: number, body: RefArticleUpdateInput) =>
    api<RefArticleRow | { data: RefArticleRow }>(`/v1/catalogue/articles/${id}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }).then(unwrapCatalogueArticle),
  deleteArticle: (id: number) => api<null>(`/v1/catalogue/articles/${id}`, { method: 'DELETE' }),
  syncArticleLabVisibility: (
    id: number,
    body: { is_multi_site: boolean; lab_agency_ids: number[] },
  ) =>
    api<{ id: number; is_multi_site: boolean; visible_lab_agencies?: Pick<Agency, 'id' | 'name' | 'code'>[] }>(
      `/v1/catalogue/articles/${id}/lab-visibility`,
      { method: 'PUT', body: JSON.stringify(body) },
    ),
}

export type DossierStatut = 'brouillon' | 'en_cours' | 'planifie' | 'terrain' | 'expertise' | 'cloture' | 'archive'

export type DossierCreateInput = {
  titre: string
  client_id: number
  site_id: number
  statut: DossierStatut
  date_debut: string
  mission_id?: number | null
  lab_centre_group_id?: number | null
  lien_dossier_id?: number | null
  date_fin_prevue?: string | null
  maitre_ouvrage?: string | null
  entreprise_chantier?: string | null
  notes?: string | null
  reference?: string | null
  contacts?: DossierContactInput[]
  contact_id?: number | null
}

export interface DossierContactInput {
  id?: number
  nom: string
  prenom?: string | null
  email?: string | null
  telephone?: string | null
  role?: string | null
}

export interface DossierRow {
  id: number
  reference: string
  titre: string
  client_id: number
  site_id: number
  mission_id?: number | null
  lab_centre_group_id?: number | null
  lien_dossier_id?: number | null
  centre_group?: { id: number; code: string; name: string } | null
  lien_dossier?: { id: number; reference: string; titre: string } | null
  statut: DossierStatut
  date_debut: string
  date_fin_prevue?: string | null
  maitre_ouvrage?: string | null
  entreprise_chantier?: string | null
  notes?: string | null
  created_by: number
  /** Contact client S2G (technique) — FK client_contacts */
  contact_id?: number | null
  clientContact?: ClientContactRow | null
  client?: Client
  site?: Site
  createur?: Pick<User, 'id' | 'name' | 'email'>
  mission?: { id: number; reference: string; title?: string | null } | null
  contacts?: DossierContactRow[]
  missions?: { id: number; reference: string; title?: string | null; dossier_id?: number | null }[]
  quotes?: Quote[]
  attachments?: Attachment[]
}

export interface DossierContactRow {
  id: number
  dossier_id: number
  nom: string
  prenom?: string | null
  email?: string | null
  telephone?: string | null
  role?: string | null
}

export type BcLignePlanningAffectation = {
  id: number
  bon_commande_ligne_id: number
  user_id: number
  date_debut: string
  date_fin: string
  notes?: string | null
  created_by?: number | null
  user?: { id: number; name: string; email: string; role: string }
}

export type BonCommandeLigne = {
  id: number
  libelle: string
  ordre?: number
  quantite: string | number
  /** Plafond issu du devis source (snapshot à la création du BC). */
  quantite_devis?: string | number | null
  prix_unitaire_ht: string | number
  tva_rate: string | number
  montant_ht: string | number
  ref_article_id?: number | null
  date_debut_prevue?: string | null
  date_fin_prevue?: string | null
  technicien_id?: number | null
  date_livraison?: string | null
  notes_ligne?: string | null
  technicien?: { id: number; name: string } | null
  planning_affectations?: BcLignePlanningAffectation[]
  om_quantites?: Partial<Record<'technicien' | 'ingenieur' | 'labo', number>>
}

export type BonCommande = {
  id: number
  numero: string
  quote_id: number | null
  dossier_id: number
  lab_centre_group_id?: number | null
  centre_group?: LabCentreGroup | null
  client_id: number
  contact_id?: number | null
  statut: string
  bc_client_en_attente?: boolean
  bc_client_recu_le?: string | null
  /** Référence du BC communiquée par le client, ou « À l'ordre de … » en attente du document. */
  reference_bc_client?: string | null
  date_commande: string
  date_livraison_prevue?: string | null
  montant_ht: string | number
  montant_ttc: string | number
  tva_rate: string | number
  notes?: string | null
  lignes?: BonCommandeLigne[]
  avancement_om?: { statut: string; total: number; cloturees: number; planifiees: number }
  planning_terrain_groups?: Array<{
    jalon: { id: string; code?: string | null; label: string }
    lignes: BonCommandeLigne[]
  }>
  client?: { id: number; name: string }
  clientContact?: ClientContactRow
  dossier?: DossierRow
  quote?: Pick<Quote, 'id' | 'number' | 'status'> & { meta?: EntityMetaPayload }
  bons_livraison?: Array<Pick<BonLivraison, 'id' | 'numero' | 'statut' | 'date_livraison'>>
  bons_livraison_count?: number
  invoices_count?: number
}

export type BonLivraisonLigne = {
  id: number
  libelle: string
  quantite_livree: string | number
  ref_article_id?: number | null
  bon_commande_ligne_id?: number | null
  quantite_commandee?: string | number
  quantite_deja_livree?: string | number
  quantite_restante?: string | number
  ordre?: number
}

export type BonLivraisonRapport = {
  id: number
  numero: string
  titre: string | null
  statut: string
  notes: string | null
  latest_version: { id: number; version_number: number } | null
}

export type BonLivraison = {
  id: number
  numero: string
  bon_commande_id: number | null
  dossier_id: number
  client_id: number
  contact_id?: number | null
  statut: string
  date_livraison: string
  notes?: string | null
  lignes?: BonLivraisonLigne[]
  /** Structure devis (jalons / parcours) pour l'affichage groupé des lignes. */
  devis_display_meta?: EntityMetaPayload | null
  client?: { id: number; name: string }
  clientContact?: ClientContactRow
  dossier?: DossierRow
  bonCommande?: Pick<BonCommande, 'id' | 'numero'> & {
    quote?: Pick<Quote, 'id' | 'number' | 'status'> & { meta?: EntityMetaPayload }
  }
  autres_bons_livraison?: Array<Pick<BonLivraison, 'id' | 'numero' | 'statut' | 'date_livraison'>>
  lab_centre_group_id?: number | null
  centre_group?: { id: number; code: string; name: string } | null
  rapport_bcs?: BonLivraisonRapport[]
  /** Liste BLC (remarques V8) */
  chantier?: { id: number; name: string } | null
  adresse_livraison?: string | null
  montant_ht?: number | null
  centre?: { code: string; name: string } | null
  transmis_par?: { id: number; name: string } | null
}

export const dossiersApi = {
  /** Liste allégée pour les champs de choix : référence, titre, client, chantier, statut. */
  options: () => api<DossierOption[]>('/v1/dossiers?light=1'),
  list: (params?: {
    client_id?: number
    statut?: DossierStatut
    site_id?: number
    date_debut_from?: string
    date_debut_to?: string
    search?: string
  }) => {
    const q = new URLSearchParams()
    if (params?.client_id) q.set('client_id', String(params.client_id))
    if (params?.statut) q.set('statut', params.statut)
    if (params?.site_id) q.set('site_id', String(params.site_id))
    if (params?.date_debut_from) q.set('date_debut_from', params.date_debut_from)
    if (params?.date_debut_to) q.set('date_debut_to', params.date_debut_to)
    if (params?.search) q.set('search', params.search)
    const s = q.toString()
    return api<DossierRow[]>(`/v1/dossiers${s ? `?${s}` : ''}`)
  },
  listPaginated: (params?: {
    client_id?: number
    statut?: DossierStatut
    site_id?: number
    date_debut_from?: string
    date_debut_to?: string
    search?: string
    page?: number
    per_page?: number
  } & ListQueryParams) => {
    const q = new URLSearchParams()
    if (params?.client_id) q.set('client_id', String(params.client_id))
    if (params?.statut) q.set('statut', params.statut)
    if (params?.site_id) q.set('site_id', String(params.site_id))
    if (params?.date_debut_from) q.set('date_debut_from', params.date_debut_from)
    if (params?.date_debut_to) q.set('date_debut_to', params.date_debut_to)
    if (params?.search) q.set('search', params.search)
    q.set('page', String(params?.page ?? 1))
    q.set('per_page', String(params?.per_page ?? 20))
    appendListParams(q, params)
    return api<LaravelPaginator<DossierRow>>(`/v1/dossiers?${q.toString()}`)
  },
  get: (id: number) => api<DossierRow>(`/v1/dossiers/${id}`),
  create: (body: DossierCreateInput) => api<DossierRow>('/v1/dossiers', { method: 'POST', body: JSON.stringify(body) }),
  update: (id: number, body: Partial<DossierCreateInput>) =>
    api<DossierRow>(`/v1/dossiers/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  delete: (id: number) => api<null>(`/v1/dossiers/${id}`, { method: 'DELETE' }),
  devis: (id: number) => api<Quote[]>(`/v1/dossiers/${id}/devis`),
  bons: (id: number) =>
    api<{ bons_commande: BonCommande[]; bons_livraison: BonLivraison[] }>(`/v1/dossiers/${id}/bons`),
  addContact: (id: number, body: Omit<DossierContactInput, 'id'>) =>
    api<DossierContactRow>(`/v1/dossiers/${id}/contacts`, { method: 'POST', body: JSON.stringify(body) }),
  listBySite: (siteId: number) =>
    api<{ id: number; reference: string; titre: string; statut: string }[]>(`/v1/sites/${siteId}/dossiers`),
}

export type LabCentreGroup = { id: number; code: string; name: string; sort_order: number; active: boolean }

export const labCentreGroupsApi = {
  list: () => api<LabCentreGroup[]>('/v1/lab-centre-groups'),
  listAll: () => api<LabCentreGroup[]>('/v1/lab-centre-groups?all=1'),
  create: (body: { code: string; name: string; sort_order?: number; active?: boolean }) =>
    api<LabCentreGroup>('/v1/lab-centre-groups', { method: 'POST', body: JSON.stringify(body) }),
  update: (id: number, body: Partial<{ code: string; name: string; sort_order: number; active: boolean }>) =>
    api<LabCentreGroup>(`/v1/lab-centre-groups/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  delete: (id: number) => api<void>(`/v1/lab-centre-groups/${id}`, { method: 'DELETE' }),
}

export const bonsCommandeApi = {
  list: (params?: { dossier_id?: number; client_id?: number; statut?: string; search?: string; planning?: boolean; unassignedPlanning?: boolean; bcClientEnAttente?: boolean } & ListQueryParams) => {
    const q = new URLSearchParams()
    if (params?.bcClientEnAttente) q.set('bc_client_en_attente', '1')
    if (params?.dossier_id) q.set('dossier_id', String(params.dossier_id))
    if (params?.client_id) q.set('client_id', String(params.client_id))
    if (params?.statut) q.set('statut', params.statut)
    if (params?.search) q.set('search', params.search)
    if (params?.planning) q.set('planning', '1')
    if (params?.unassignedPlanning) q.set('planning_unassigned', '1')
    appendListParams(q, params)
    const s = q.toString()
    return api<BonCommande[]>(`/v1/bons-commande${s ? `?${s}` : ''}`)
  },
  get: (id: number) => api<BonCommande>(`/v1/bons-commande/${id}`),
  update: (id: number, body: { notes?: string; date_livraison_prevue?: string; montant_ht?: number; montant_ttc?: number; contact_id?: number | null; statut?: string; lab_centre_group_id?: number | null; bc_client_en_attente?: boolean }) =>
    api<BonCommande>(`/v1/bons-commande/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  delete: (id: number) => api<null>(`/v1/bons-commande/${id}`, { method: 'DELETE' }),
  syncPrixDevis: (id: number) => api<BonCommande>(`/v1/bons-commande/${id}/sync-prix-devis`, { method: 'POST' }),
  completerDepuisDevis: (id: number) =>
    api<{ lignes_ajoutees: number }>(`/v1/bons-commande/${id}/completer-depuis-devis`, { method: 'POST' }),
  confirmer: (id: number) => api<BonCommande>(`/v1/bons-commande/${id}/confirmer`, { method: 'POST' }),
  transformerBl: (id: number) => api<BonLivraison>(`/v1/bons-commande/${id}/transformer-bl`, { method: 'POST' }),
  updateLigne: (
    bcId: number,
    ligneId: number,
    body: {
      date_debut_prevue?: string | null
      date_fin_prevue?: string | null
      technicien_id?: number | null
      date_livraison?: string | null
      notes_ligne?: string | null
      quantite?: number
      prix_unitaire_ht?: number
    },
  ) =>
    api<BonCommandeLigne>(`/v1/bons-commande/${bcId}/lignes/${ligneId}`, { method: 'PUT', body: JSON.stringify(body) }),
}

/** Réponse list GET planning-terrain (affectation + relations). */
export type PlanningTerrainAffectationRow = BcLignePlanningAffectation & {
  source?: 'bc' | 'om'
  mission_task_id?: number
  ordre_mission_id?: number | null
  ordre_mission_numero?: string | null
  client_name?: string | null
  dossier_id?: number | null
  dossier_reference?: string | null
  site_name?: string | null
  jalon_label?: string | null
  statut?: string
  date_debut: string
  date_fin: string
  bon_commande_ligne?: {
    id: number | null
    libelle: string | null
    bon_commande_id?: number | null
    date_debut_prevue?: string | null
    date_fin_prevue?: string | null
    bon_commande?: {
      id: number
      numero: string
      dossier_id: number
      client?: { id: number; name: string }
    }
  }
}

import type { TechnicienOption } from '../lib/userRolePresentation'

export const planningTerrainApi = {
  techniciens: (context: 'terrain' | 'labo' | 'ingenieur' = 'terrain') =>
    api<TechnicienOption[]>(`/v1/planning-terrain/techniciens?context=${context}`),
  list: (params: { from: string; to: string; user_id?: number; undated?: boolean; context?: 'terrain' | 'labo' | 'ingenieur' }) => {
    const q = new URLSearchParams()
    q.set('from', params.from)
    q.set('to', params.to)
    if (params.user_id) q.set('user_id', String(params.user_id))
    if (params.undated) q.set('undated', '1')
    if (params.context) q.set('context', params.context)
    return api<PlanningTerrainAffectationRow[]>(`/v1/planning-terrain?${q.toString()}`)
  },
  fetchPdf: async (params: { from: string; to: string; user_id?: number; template_id?: number; context?: 'terrain' | 'labo' | 'ingenieur' }) => {
    const token = getToken()
    const res = await fetch(`${API_BASE}/v1/planning-terrain/pdf`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/pdf,*/*',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(params),
    })
    if (res.status === 401) {
      handleApiUnauthorized('/v1/planning-terrain/pdf', Boolean(token))
    }
    if (!res.ok) {
      const data = await res.json().catch(() => ({}))
      throw new Error(data.message || 'Erreur lors de la génération du planning PDF')
    }
    return res.blob()
  },
  create: (body: {
    bon_commande_ligne_id: number
    user_id: number
    date_debut: string
    date_fin: string
    notes?: string | null
  }) => api<BcLignePlanningAffectation>('/v1/planning-terrain', { method: 'POST', body: JSON.stringify(body) }),
  update: (id: number, body: Partial<{ user_id: number; date_debut: string; date_fin: string; notes: string | null }>) =>
    api<BcLignePlanningAffectation>(`/v1/planning-terrain/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  delete: (id: number) => api<null>(`/v1/planning-terrain/${id}`, { method: 'DELETE' }),
}

export const bonsLivraisonApi = {
  list: (params?: { dossier_id?: number; client_id?: number; statut?: string; search?: string } & ListQueryParams) => {
    const q = new URLSearchParams()
    if (params?.dossier_id) q.set('dossier_id', String(params.dossier_id))
    if (params?.client_id) q.set('client_id', String(params.client_id))
    if (params?.statut) q.set('statut', params.statut)
    if (params?.search) q.set('search', params.search)
    appendListParams(q, params)
    const s = q.toString()
    return api<BonLivraison[]>(`/v1/bons-livraison${s ? `?${s}` : ''}`)
  },
  get: (id: number) => api<BonLivraison>(`/v1/bons-livraison/${id}`),
  update: (
    id: number,
    body: {
      notes?: string
      date_livraison?: string
      contact_id?: number | null
      statut?: string
      lab_centre_group_id?: number | null
      lignes?: { id: number; quantite_livree: number }[]
    },
  ) => api<BonLivraison>(`/v1/bons-livraison/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  valider: (id: number) => api<BonLivraison>(`/v1/bons-livraison/${id}/valider`, { method: 'POST' }),
  delete: (id: number) => api<null>(`/v1/bons-livraison/${id}`, { method: 'DELETE' }),
  addRapport: (id: number, body: { rapport_bc_id: number; notes?: string }) =>
    api<{ message: string }>(`/v1/bons-livraison/${id}/rapports`, { method: 'POST', body: JSON.stringify(body) }),
  removeRapport: (id: number, rapportBcId: number) =>
    api<null>(`/v1/bons-livraison/${id}/rapports/${rapportBcId}`, { method: 'DELETE' }),
  accuserReception: (id: number) =>
    api<BonLivraison>(`/v1/bons-livraison/${id}/accuser-reception`, { method: 'POST' }),
}

export type GlobalSearchResult = { id: number; type: string; label: string; sub: string; url: string }

export const globalSearchApi = {
  search: (q: string): Promise<{ results: GlobalSearchResult[] }> =>
    api<{ results: GlobalSearchResult[] }>(`/v1/global-search?q=${encodeURIComponent(q)}`),
}

export const tagsApi = {
  list: () => api<Array<{ id: number; name: string; color?: string }>>('/v1/tags'),
  create: (body: { name: string; color?: string }) =>
    api<{ id: number; name: string; color?: string }>('/v1/tags', { method: 'POST', body: JSON.stringify(body) }),
  update: (id: number, body: { name?: string; color?: string }) =>
    api<{ id: number; name: string; color?: string }>(`/v1/tags/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  delete: (id: number) => api<null>(`/v1/tags/${id}`, { method: 'DELETE' }),
}

export const devisV1Api = {
  /** Devis (quote) → Bon de commande (lab uniquement) */
  transformerBc: (
    quoteId: number,
    opts?: { bcClientEnAttente?: boolean; jalonIds?: string[] | null; referenceBcClient?: string | null },
  ) =>
    api<BonCommande>(`/v1/devis/${quoteId}/transformer-bc`, {
      method: 'POST',
      body: JSON.stringify({
        bc_client_en_attente: opts?.bcClientEnAttente ?? false,
        reference_bc_client: opts?.referenceBcClient?.trim() || null,
        ...(opts?.jalonIds ? { jalon_ids: opts.jalonIds } : {}),
      }),
    }),
}

export type Reglement = {
  id: number
  numero: string
  client_id: number
  invoice_id: number | null
  amount_ttc: string | number
  payment_mode: string
  payment_date: string
  notes?: string | null
}

export type SituationTravauxRow = {
  id: number
  numero: string
  dossier_id: number
  label: string
  percent_complete: string | number
  amount_ht: string | number
  status: string
}

export type InvoiceCredit = {
  id: number
  numero: string
  client_id: number
  source_invoice_id: number
  amount_ttc: string | number
  status: string
  reason?: string | null
}

export const comptaV1Api = {
  reglements: {
    list: (params?: { client_id?: number; invoice_id?: number }) => {
      const q = new URLSearchParams()
      if (params?.client_id) q.set('client_id', String(params.client_id))
      if (params?.invoice_id) q.set('invoice_id', String(params.invoice_id))
      const s = q.toString()
      return api<Reglement[]>(`/v1/reglements${s ? `?${s}` : ''}`)
    },
    get: (id: number) => api<Reglement>(`/v1/reglements/${id}`),
    create: (body: {
      client_id: number
      invoice_id?: number | null
      bon_livraison_id?: number | null
      amount_ttc: number
      payment_mode?: string
      payment_date: string
      notes?: string | null
    }) => api<Reglement>('/v1/reglements', { method: 'POST', body: JSON.stringify(body) }),
  },
  situations: {
    list: (params?: { dossier_id?: number }) => {
      const q = new URLSearchParams()
      if (params?.dossier_id) q.set('dossier_id', String(params.dossier_id))
      const s = q.toString()
      return api<SituationTravauxRow[]>(`/v1/situations-travaux${s ? `?${s}` : ''}`)
    },
    get: (id: number) => api<SituationTravauxRow>(`/v1/situations-travaux/${id}`),
    create: (body: {
      dossier_id: number
      invoice_id?: number | null
      label: string
      percent_complete?: number
      amount_ht?: number
      status?: string
    }) => api<SituationTravauxRow>('/v1/situations-travaux', { method: 'POST', body: JSON.stringify(body) }),
  },
  avoirs: {
    list: (params?: { client_id?: number; source_invoice_id?: number }) => {
      const q = new URLSearchParams()
      if (params?.client_id) q.set('client_id', String(params.client_id))
      if (params?.source_invoice_id) q.set('source_invoice_id', String(params.source_invoice_id))
      const s = q.toString()
      return api<InvoiceCredit[]>(`/v1/invoice-credits${s ? `?${s}` : ''}`)
    },
    get: (id: number) => api<InvoiceCredit>(`/v1/invoice-credits/${id}`),
    create: (body: {
      client_id: number
      source_invoice_id: number
      amount_ttc: number
      reason?: string | null
      status?: string
    }) => api<InvoiceCredit>('/v1/invoice-credits', { method: 'POST', body: JSON.stringify(body) }),
  },
}

export const brandingApi = {
  get: () => api<{ logo_url: string | null; logo_is_custom?: boolean }>('/branding'),
  async uploadLogo(file: File): Promise<{ logo_url: string | null; logo_is_custom?: boolean; logo_public_path?: string }> {
    const token = getToken()
    const fd = new FormData()
    fd.append('logo', file)
    const res = await fetch(`${API_BASE}/branding/logo`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}`, Accept: 'application/json' } : { Accept: 'application/json' },
      body: fd,
    })
    if (res.status === 401) {
      handleApiUnauthorized('/branding/logo', Boolean(token))
    }
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      let msg =
        typeof data.message === 'string' && data.message.trim() !== ''
          ? data.message.trim()
          : `Erreur ${res.status}`
      if (data.errors && typeof data.errors === 'object') {
        const parts = Object.values(data.errors)
          .flat(2)
          .filter((x): x is string => typeof x === 'string' && x.trim() !== '')
        if (parts.length) msg = parts.join(' ')
      }
      throw new Error(msg)
    }
    return data as { logo_url: string | null; logo_public_path?: string }
  },
  deleteLogo: () => api<{ logo_url: string | null; logo_is_custom?: boolean }>('/branding/logo', { method: 'DELETE' }),
}

export interface ReportPdfTemplateRow {
  id: number
  slug: string
  name: string
  blade_view: string
  is_default: boolean
  layout_config?: PdfLayoutConfig
}

export const reportPdfTemplatesApi = {
  list: () => api<{ data: ReportPdfTemplateRow[] }>('/report-pdf-templates'),
  update: (
    id: number,
    body: { is_default?: boolean; name?: string; layout_config?: PdfLayoutConfig },
  ) => api<ReportPdfTemplateRow>(`/report-pdf-templates/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
}

export interface ReportFormFieldDef {
  key: string
  label: string
  type: string
  /** v1.2.0 — métadonnées optionnelles consommées par DynamicForm. */
  unit?: string
  required?: boolean
  multiline?: boolean
  computed?: boolean
  columns?: { key: string; label: string }[]
  source?: string
  x?: string
  y?: string | string[]
  accept?: string
  defaultLat?: number
  defaultLng?: number
}

export interface ReportFormDefinitionRow {
  id: number
  slug: string
  name: string
  service_key?: string | null
  fields: ReportFormFieldDef[]
  active: boolean
}

export const reportFormDefinitionsApi = {
  list: (serviceKey?: string) => {
    const q = serviceKey ? `?service_key=${encodeURIComponent(serviceKey)}` : ''
    return api<{ data: ReportFormDefinitionRow[] }>(`/report-form-definitions${q}`)
  },
}

export const sitesApi = {
  /** Liste allégée pour les champs de choix : nom, référence, client, adresse. */
  options: (params?: { client_id?: number }) =>
    api<SiteOption[]>(`/sites?light=1${params?.client_id ? `&client_id=${params.client_id}` : ''}`),
  list: (params?: { search?: string; client_id?: number }) => {
    const q = new URLSearchParams()
    if (params?.search) q.set('search', params.search)
    if (params?.client_id) q.set('client_id', String(params.client_id))
    const s = q.toString()
    return api<Site[]>(`/sites${s ? `?${s}` : ''}`)
  },
  listPaginated: (params?: {
    search?: string
    client_id?: number
    page?: number
    per_page?: number
  } & ListQueryParams) => {
    const q = new URLSearchParams()
    if (params?.search) q.set('search', params.search)
    if (params?.client_id) q.set('client_id', String(params.client_id))
    q.set('page', String(params?.page ?? 1))
    q.set('per_page', String(params?.per_page ?? 20))
    appendListParams(q, params)
    return api<LaravelPaginator<Site>>(`/sites?${q.toString()}`)
  },
  get: (id: number) => api<Site>(`/sites/${id}`),
  create: (body: Partial<Site>) => api<Site>('/sites', { method: 'POST', body: JSON.stringify(body) }),
  update: (id: number, body: Partial<Site>) => api<Site>(`/sites/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  delete: (id: number) => api(`/sites/${id}`, { method: 'DELETE' }),
}

export type TestTypeParamInput = { id?: number; name: string; unit?: string; expected_type?: string }

export interface CalibrationRow {
  id: number
  equipment_id: number
  calibration_date: string
  next_due_date?: string | null
  certificate_path?: string | null
  provider?: string | null
  result: 'ok' | 'ok_with_reserve' | 'failed'
  notes?: string | null
  maintenance_plan_id?: number | null
}

export type EquipmentMaintenancePlanKind = 'etalonnage' | 'maintenance' | 'verification'

export interface EquipmentMaintenancePlanRow {
  id: number
  equipment_id: number
  label: string
  kind: EquipmentMaintenancePlanKind
  interval_months: number
  next_due_at: string
  last_performed_at?: string | null
  provider?: string | null
  notes?: string | null
  active: boolean
  equipment?: { id: number; code: string; name: string }
}

export interface EquipmentMaintenanceDueEvent {
  plan_id: number
  equipment_id: number
  date: string
  label: string
  kind: EquipmentMaintenancePlanKind
  interval_months: number
  equipment?: { id: number; code: string; name: string }
}

export interface MaterielAffectationRow {
  id: number
  equipment_id: number
  dossier_id?: number | null
  user_id?: number | null
  ordre_mission_id?: number | null
  date_debut: string
  date_retour_prevue?: string | null
  date_retour_effective?: string | null
  etat_depart?: 'bon' | 'usage' | 'degrade'
  etat_retour?: 'bon' | 'usage' | 'degrade' | null
  observations?: string | null
  user?: { id: number; name: string } | null
  dossier?: { id: number; reference?: string } | null
  equipment?: { id: number; code: string; name: string }
}

export interface EquipmentRow {
  id: number
  name: string
  code: string
  /** Numéro d'inventaire (parc matériel) */
  numero_inventaire?: string | null
  type?: string | null
  brand?: string | null
  model?: string | null
  serial_number?: string | null
  location?: string | null
  agency_id?: number | null
  purchase_date?: string | null
  status: string
  meta?: Record<string, unknown> | null
  agency?: { id: number; name: string } | null
  test_types?: Array<{ id: number; name: string }>
  calibrations?: CalibrationRow[]
  maintenance_plans?: EquipmentMaintenancePlanRow[]
  affectations?: MaterielAffectationRow[]
  planning_slots?: PlanningEquipmentSlot[]
  article_requirements?: ArticleEquipmentRequirement[]
}

export const equipmentsApi = {
  list: (params?: { status?: string; due_within?: number } & ListQueryParams) => {
    const q = new URLSearchParams()
    if (params?.status) q.set('status', params.status)
    if (params?.due_within != null) q.set('due_within', String(params.due_within))
    appendListParams(q, params)
    const s = q.toString()
    return api<EquipmentRow[]>(`/equipments${s ? `?${s}` : ''}`)
  },
  get: (id: number) => api<EquipmentRow>(`/equipments/${id}`),
  create: (body: {
    name: string
    code: string
    type?: string | null
    brand?: string | null
    model?: string | null
    serial_number?: string | null
    location?: string | null
    agency_id?: number | null
    purchase_date?: string | null
    status?: string
    meta?: Record<string, unknown> | null
    test_type_ids?: number[]
  }) => api<EquipmentRow>('/equipments', { method: 'POST', body: JSON.stringify(body) }),
  update: (
    id: number,
    body: Partial<{
      name: string
      code: string
      type: string | null
      brand: string | null
      model: string | null
      serial_number: string | null
      location: string | null
      agency_id: number | null
      purchase_date: string | null
      status: string
      meta: Record<string, unknown> | null
      test_type_ids: number[]
    }>,
  ) => api<EquipmentRow>(`/equipments/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  delete: (id: number) => api(`/equipments/${id}`, { method: 'DELETE' }),
  listCalibrations: (equipmentId: number) =>
    api<CalibrationRow[]>(`/equipments/${equipmentId}/calibrations`),
  createCalibration: (
    equipmentId: number,
    body: {
      calibration_date: string
      next_due_date?: string | null
      certificate_path?: string | null
      provider?: string | null
      result: string
      notes?: string | null
    },
  ) =>
    api<CalibrationRow>(`/equipments/${equipmentId}/calibrations`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateCalibration: (
    equipmentId: number,
    calibrationId: number,
    body: Partial<{
      calibration_date: string
      next_due_date: string | null
      certificate_path: string | null
      provider: string | null
      result: string
      notes: string | null
    }>,
  ) =>
    api<CalibrationRow>(`/equipments/${equipmentId}/calibrations/${calibrationId}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  deleteCalibration: (equipmentId: number, calibrationId: number) =>
    api(`/equipments/${equipmentId}/calibrations/${calibrationId}`, { method: 'DELETE' }),
  listMaintenancePlans: (equipmentId: number) =>
    api<EquipmentMaintenancePlanRow[]>(`/equipments/${equipmentId}/maintenance-plans`),
  createMaintenancePlan: (
    equipmentId: number,
    body: {
      label: string
      kind?: EquipmentMaintenancePlanKind
      interval_months: number
      next_due_at: string
      last_performed_at?: string | null
      provider?: string | null
      notes?: string | null
      active?: boolean
    },
  ) =>
    api<EquipmentMaintenancePlanRow>(`/equipments/${equipmentId}/maintenance-plans`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateMaintenancePlan: (
    equipmentId: number,
    planId: number,
    body: Partial<{
      label: string
      kind: EquipmentMaintenancePlanKind
      interval_months: number
      next_due_at: string
      last_performed_at: string | null
      provider: string | null
      notes: string | null
      active: boolean
    }>,
  ) =>
    api<EquipmentMaintenancePlanRow>(`/equipments/${equipmentId}/maintenance-plans/${planId}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  deleteMaintenancePlan: (equipmentId: number, planId: number) =>
    api(`/equipments/${equipmentId}/maintenance-plans/${planId}`, { method: 'DELETE' }),
  recordMaintenancePlan: (
    equipmentId: number,
    planId: number,
    body: {
      performed_at: string
      result: CalibrationRow['result']
      provider?: string | null
      notes?: string | null
      next_due_at?: string | null
    },
  ) =>
    api<{ plan: EquipmentMaintenancePlanRow; calibration: CalibrationRow }>(
      `/equipments/${equipmentId}/maintenance-plans/${planId}/record`,
      { method: 'POST', body: JSON.stringify(body) },
    ),
  listAffectations: (equipmentId: number) =>
    api<MaterielAffectationRow[]>(`/equipments/${equipmentId}/affectations`),
  createAffectation: (
    equipmentId: number,
    body: {
      user_id?: number | null
      dossier_id?: number | null
      date_debut: string
      date_retour_prevue?: string | null
      date_retour_effective?: string | null
      observations?: string | null
    },
  ) =>
    api<MaterielAffectationRow>(`/equipments/${equipmentId}/affectations`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateAffectation: (
    equipmentId: number,
    affectationId: number,
    body: Partial<{
      user_id: number | null
      dossier_id: number | null
      date_debut: string
      date_retour_prevue: string | null
      date_retour_effective: string | null
      etat_retour: 'bon' | 'usage' | 'degrade' | null
      observations: string | null
    }>,
  ) =>
    api<MaterielAffectationRow>(`/equipments/${equipmentId}/affectations/${affectationId}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  deleteAffectation: (equipmentId: number, affectationId: number) =>
    api(`/equipments/${equipmentId}/affectations/${affectationId}`, { method: 'DELETE' }),
  maintenancePlansDue: (params: { from: string; to: string; equipment_id?: number }) => {
    const q = new URLSearchParams({ from: params.from, to: params.to })
    if (params.equipment_id != null) q.set('equipment_id', String(params.equipment_id))
    return api<EquipmentMaintenanceDueEvent[]>(`/equipments-maintenance-plans/due?${q}`)
  },
}

export const materielAffectationsApi = {
  list: (params?: { from?: string; to?: string; equipment_id?: number }) => {
    const q = new URLSearchParams()
    if (params?.from) q.set('from', params.from)
    if (params?.to) q.set('to', params.to)
    if (params?.equipment_id != null) q.set('equipment_id', String(params.equipment_id))
    const s = q.toString()
    return api<MaterielAffectationRow[]>(`/materiel/affectations${s ? `?${s}` : ''}`)
  },
}

export type NonConformityRow = {
  id: number
  reference: string
  detected_at: string
  detected_by: number
  sample_id: number | null
  equipment_id: number | null
  order_id: number | null
  severity: string
  description: string
  status: string
  meta?: Record<string, unknown> | null
  created_at: string
  updated_at: string
  detected_by_user?: { id: number; name: string; email: string }
  sample?: { id: number; reference: string } | null
  equipment?: { id: number; name: string; code: string } | null
  order?: { id: number; reference: string } | null
  corrective_actions?: CorrectiveActionRow[]
}

export type CorrectiveActionRow = {
  id: number
  non_conformity_id: number
  title: string
  responsible_user_id: number | null
  due_date: string | null
  status: string
  verification_notes: string | null
  created_at: string
  updated_at: string
  responsible_user?: { id: number; name: string; email: string } | null
}

export const nonConformitiesApi = {
  stats: () => api<{ open: number; closed: number; avg_resolution_days: number | null }>('/non-conformities/stats'),
  list: (params?: { status?: string; severity?: string }) => {
    const q = new URLSearchParams()
    if (params?.status) q.set('status', params.status)
    if (params?.severity) q.set('severity', params.severity)
    const s = q.toString()
    return api<NonConformityRow[]>(`/non-conformities${s ? `?${s}` : ''}`)
  },
  get: (id: number) => api<NonConformityRow>(`/non-conformities/${id}`),
  create: (body: {
    detected_at: string
    detected_by: number
    sample_id?: number | null
    equipment_id?: number | null
    order_id?: number | null
    severity: string
    description: string
    status: string
    meta?: Record<string, unknown> | null
  }) => api<NonConformityRow>('/non-conformities', { method: 'POST', body: JSON.stringify(body) }),
  update: (
    id: number,
    body: Partial<{
      detected_at: string
      detected_by: number
      sample_id: number | null
      equipment_id: number | null
      order_id: number | null
      severity: string
      description: string
      status: string
      meta: Record<string, unknown> | null
    }>,
  ) => api<NonConformityRow>(`/non-conformities/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  delete: (id: number) => api(`/non-conformities/${id}`, { method: 'DELETE' }),
  createAction: (
    ncId: number,
    body: {
      title: string
      responsible_user_id?: number | null
      due_date?: string | null
      status: string
      verification_notes?: string | null
    },
  ) =>
    api<CorrectiveActionRow>(`/non-conformities/${ncId}/corrective-actions`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateAction: (
    id: number,
    body: Partial<{
      title: string
      responsible_user_id: number | null
      due_date: string | null
      status: string
      verification_notes: string | null
    }>,
  ) => api<CorrectiveActionRow>(`/corrective-actions/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
}

export const testTypesApi = {
  list: () => api<TestType[]>('/test-types'),
  get: (id: number) => api<TestType>(`/test-types/${id}`),
  create: (body: {
    name: string
    norm?: string
    description?: string
    unit?: string
    unit_price: number
    thresholds?: Record<string, number>
    params?: TestTypeParamInput[]
    form_fields?: TestTypeFormField[]
    context?: 'terrain' | 'ingenieur' | 'labo'
    assignments?: Array<{ article_id: number; article_action_id?: number | null }>
  }) => api<TestType>('/test-types', { method: 'POST', body: JSON.stringify(body) }),
  update: (
    id: number,
    body: {
      name?: string
      norm?: string
      description?: string
      unit?: string
      unit_price?: number
      thresholds?: Record<string, number>
      params?: TestTypeParamInput[]
      form_fields?: TestTypeFormField[]
      context?: 'terrain' | 'ingenieur' | 'labo'
    },
  ) => api<TestType>(`/test-types/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  delete: (id: number) => api(`/test-types/${id}`, { method: 'DELETE' }),
  syncProducts: (id: number, assignments: Array<{ article_id: number; article_action_id?: number | null }>) =>
    api<TestType>(`/test-types/${id}/products`, { method: 'PUT', body: JSON.stringify({ assignments }) }),
}

export const ordersApi = {
  list: (params?: { status?: string; search?: string; page?: number; per_page?: number } & ListQueryParams) => {
    const q = new URLSearchParams()
    if (params?.status) q.set('status', params.status)
    if (params?.search) q.set('search', params.search)
    if (params?.page) q.set('page', String(params.page))
    if (params?.per_page) q.set('per_page', String(params.per_page))
    appendListParams(q, params)
    const s = q.toString()
    return api<LaravelPaginator<Order>>(`/orders${s ? `?${s}` : ''}`)
  },
  get: (id: number) => api<Order>(`/orders/${id}`),
  create: (body: OrderCreateBody) => api<Order>('/orders', { method: 'POST', body: JSON.stringify(body) }),
  update: (id: number, body: Partial<Order>) => api<Order>(`/orders/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  delete: (id: number) => api(`/orders/${id}`, { method: 'DELETE' }),
  samples: (orderId: number) => api<Sample[]>(`/orders/${orderId}/samples`),
  reports: (orderId: number) => api<Report[]>(`/orders/${orderId}/reports`),
  results: (orderId: number) => api<Sample[]>(`/orders/${orderId}/results`),
  generateReport: (orderId: number, body?: { pdf_template_id?: number; form_data?: Record<string, unknown> }) =>
    api<Report>(`/orders/${orderId}/reports`, { method: 'POST', body: JSON.stringify(body ?? {}) }),
}

export type SampleWriteBody = {
  order_item_id: number
  reference: string
  notes?: string
  borehole_id?: number | null
  depth_top_m?: number | null
  depth_bottom_m?: number | null
}

export type LabReceptionAttendu = {
  id: number
  libelle: string
  quantite_attendue: number
  quantite_en_transit: number
  quantite_recue: number
  quantite_manquante: number
  reception_complete: boolean
  /** « Nombre d'échantillons » saisi dans le formulaire de la mission terrain (préremplit le nombre d'étiquettes). */
  nombre_echantillons_formulaire?: number | null
  tasks: Array<{
    id: number
    unique_number?: string | null
    statut: string
    quantity_count?: number | null
    quantity_unit?: string | null
    pending_labels: number
    pv_numbers?: string[] | null
    assigned_user?: { id: number; name: string } | null
    reception_generated_at?: string | null
  }>
  article?: { id: number; code: string; libelle: string } | null
  technicien?: { id: number; name: string } | null
  bon_commande?: { id: number; numero: string; statut: string; date_commande?: string | null } | null
  dossier?: { id: number; reference: string; titre: string } | null
  chantier?: { id: number; name: string } | null
  client?: { id: number; name: string } | null
}

export type LabReceptionAttendusResponse = {
  data: LabReceptionAttendu[]
  stats: {
    produits: number
    produits_en_attente: number
    produits_complets: number
    essais_attendus: number
    essais_recus: number
    essais_en_transit: number
  }
}

export type ReceptionSample = {
  id: number
  /** Tâches labo qui traitent le FOLD (avec leur réf. labo par groupe d'articles). */
  lab_tasks?: { id: number; unique_number?: string | null; lab_reference?: string | null }[]
  labTasks?: { id: number; unique_number?: string | null; lab_reference?: string | null }[]
  task_id?: number | null
  fold_number?: string | null
  transco_number?: string | null
  reception_index?: number | null
  reception_batch_total?: number | null
  cancelled_at?: string | null
  cancellation_reason?: string | null
  status: string
  sample_type?: string | null
  nature_echantillon?: string | null
  dossier_id?: number | null
  bon_commande_ligne_id?: number | null
  product_id?: number | null
  collected_at?: string | null
  received_at?: string | null
  condition_state?: string | null
  storage_location?: string | null
  photo_path?: string | null
  weight_g?: number | null
  quantity?: number | null
  notes?: string | null
  origin_location?: string | null
  depth_m?: number | null
  dossier?: { id: number; reference: string; titre: string } | null
  product?: { id: number; code: string; libelle: string } | null
  collected_by?: { id: number; name: string } | null
  received_by?: { id: number; name: string } | null
  task?: {
    id: number
    unique_number?: string | null
    statut: string
    quantity_count?: number | null
    quantity_unit?: string | null
    pv_numbers?: string[] | null
  } | null
  cancelled_by?: { id: number; name: string } | null
  bon_commande_ligne?: {
    id: number
    libelle: string
    bon_commande_id: number
    bon_commande?: {
      id: number
      numero: string
      client?: { id: number; name: string; email?: string | null; phone?: string | null } | null
      dossier?: { id: number; reference: string; titre?: string | null } | null
    } | null
  } | null
}

export type SampleReceptionCancellation = {
  id: number
  bon_commande_ligne_id: number
  reception_index: number
  reception_batch_total: number
  reason?: string | null
  created_at?: string | null
  cancelled_by?: { id: number; name: string } | null
}

export type SampleLabelPayload = {
  fold?: string | null
  transco?: string | null
  lab_reference?: string | null
  reception_index?: number | null
  reception_batch_total?: number | null
  label_ref?: string | null
  received_at?: string | null
  received_by?: string | null
  from?: string | null
  product?: string | null
  product_code?: string | null
  dossier?: string | null
  dossier_titre?: string | null
  bc?: string | null
  devis?: string | null
  sample_type?: string | null
  nature_echantillon?: string | null
  /** N° de PV de la mission terrain (bandeau détachable de l’étiquette). */
  pv_numbers?: string[] | null
  jalon?: string | null
  jalon_prix_ht?: number | null
  tache?: string | null
  condition_state?: string | null
  storage_location?: string | null
  weight_g?: number | null
  quantity?: number | null
}

export type SampleLabelData = {
  payload: SampleLabelPayload
  qr_json: string
  barcode: string | null
}

export type SampleStatusLog = {
  id: number
  status_from: string | null
  status_to: string
  notes: string | null
  user: { id: number; name: string } | null
  created_at: string
}

export type SampleStatusStats = {
  en_transit: number
  receptionne: number
  imprime: number
  en_essai: number
  termine: number
  rejete: number
  annule: number
  perdu: number
  archive: number
  stocke: number
  receptionnes_today: number
}

export type ReceiveFromLineBody = {
  bon_commande_ligne_id: number
  condition_state: 'bon' | 'endommage' | 'insuffisant'
  storage_location?: string
  collected_by?: number
  sample_type?: string
  nature_echantillon?: string | null
  origin_location?: string
  depth_m?: number
  weight_g?: number
  quantity?: number
  notes?: string
  description?: string
  reception_index?: number
  reception_batch_total?: number
}

export type ReceiveSampleBody = {
  condition_state: 'bon' | 'endommage' | 'insuffisant'
  storage_location?: string
  collected_by?: number
  weight_g?: number
  quantity?: number
  notes?: string
  nature_echantillon?: string
}

export type LabJalonRecu = {
  key: string
  client: { id: number; name: string } | null
  chantier: { id: number; name: string } | null
  dossier: { id: number; reference: string; titre?: string | null } | null
  bon_commande: { id: number; numero: string }
  jalon: { id: string; code: string | null; label: string } | null
  libelle: string
  pv_numbers: string[]
  numeros_reception: string[]
  folds: string[]
  echantillons_recus: number
  echantillons_a_traiter: number
  derniere_reception_at: string | null
}

export type LabJalonsRecusResponse = {
  data: LabJalonRecu[]
  stats: { jalons: number; jalons_a_traiter: number; echantillons_recus: number; echantillons_a_traiter: number }
}

export const labReceptionApi = {
  jalonsRecus: (params?: { search?: string }) => {
    const q = new URLSearchParams()
    if (params?.search) q.set('search', params.search)
    const s = q.toString()
    return api<LabJalonsRecusResponse>(`/v1/lab/reception/jalons-recus${s ? `?${s}` : ''}`)
  },
  attendus: (params?: { search?: string }) => {
    const q = new URLSearchParams()
    if (params?.search) q.set('search', params.search)
    const s = q.toString()
    return api<LabReceptionAttendusResponse>(`/v1/lab/reception/attendus${s ? `?${s}` : ''}`)
  },
  stats: () =>
    api<{
      produits_attendus: number
      produits_en_attente: number
      essais_attendus: number
      essais_recus: number
      en_transit: number
      receptionne: number
      en_essai: number
      receptionnes_today: number
    }>('/v1/lab/reception/stats'),
}

export const samplesReceptionApi = {
  list: (params?: {
    status?: string
    fold?: string
    per_page?: number
    bon_commande_ligne_id?: number
    include_cancelled?: boolean
  }) => {
    const q = new URLSearchParams()
    if (params?.status) q.set('status', params.status)
    if (params?.fold) q.set('fold', params.fold)
    if (params?.per_page) q.set('per_page', String(params.per_page))
    if (params?.bon_commande_ligne_id) q.set('bon_commande_ligne_id', String(params.bon_commande_ligne_id))
    if (params?.include_cancelled) q.set('include_cancelled', '1')
    const s = q.toString()
    return api<LaravelPaginator<ReceptionSample>>(`/v1/samples${s ? `?${s}` : ''}`)
  },
  listCancellations: (bon_commande_ligne_id: number) =>
    api<{ data: SampleReceptionCancellation[] }>(
      `/v1/lab/reception/cancellations?bon_commande_ligne_id=${bon_commande_ligne_id}`,
    ),
  get: (id: number) => api<ReceptionSample>(`/v1/samples/${id}`),
  search: (fold: string) => api<{ data: ReceptionSample[] }>(`/v1/samples/search?fold=${encodeURIComponent(fold)}`),
  receiveFromLine: (body: ReceiveFromLineBody) =>
    api<ReceptionSample>('/v1/lab/reception/receive-from-line', { method: 'POST', body: JSON.stringify(body) }),
  receiveBatchFromLine: (body: {
    bon_commande_ligne_id: number
    batch_total: number
    samples: Omit<ReceiveFromLineBody, 'bon_commande_ligne_id'>[]
    cancelled_slots?: { reception_index: number; reason?: string }[]
  }) =>
    api<{ data: ReceptionSample[] }>('/v1/lab/reception/receive-batch-from-line', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  receive: (id: number, body: ReceiveSampleBody) =>
    api<ReceptionSample>(`/v1/samples/${id}/receive`, { method: 'PATCH', body: JSON.stringify(body) }),
  update: (id: number, body: Partial<ReceiveFromLineBody>) =>
    api<ReceptionSample>(`/v1/samples/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  delete: (id: number) => api(`/v1/samples/${id}`, { method: 'DELETE' }),
  cancel: (id: number, body?: { reason?: string }) =>
    api<ReceptionSample>(`/v1/samples/${id}/cancel`, { method: 'PATCH', body: JSON.stringify(body ?? {}) }),
  labelData: (id: number) => api<SampleLabelData>(`/v1/samples/${id}/label`),
  stats: () => api<SampleStatusStats>('/v1/samples/stats'),
  history: (id: number) => api<{ data: SampleStatusLog[] }>(`/v1/samples/${id}/history`),
  changeStatus: (id: number, status: string, notes?: string) =>
    api<ReceptionSample>(`/v1/samples/${id}/change-status`, {
      method: 'PATCH',
      body: JSON.stringify({ status, notes }),
    }),
  photoUrl: (id: number) => `/api/v1/samples/${id}/photo`,
  async uploadPhoto(id: number, file: File): Promise<{ photo_path: string; photo_url: string }> {
    const token = getToken()
    const fd = new FormData()
    fd.append('photo', file)
    const res = await fetch(`${API_BASE}/v1/samples/${id}/photo`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}`, Accept: 'application/json' } : { Accept: 'application/json' },
      body: fd,
    })
    if (res.status === 401) {
      handleApiUnauthorized(`/v1/samples/${id}/photo`, Boolean(token))
    }
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error((data as { message?: string }).message || `Erreur ${res.status}`)
    return data as { photo_path: string; photo_url: string }
  },
}

export const samplesApi = {
  get: (id: number) => api<Sample>(`/samples/${id}`),
  create: (body: SampleWriteBody) => api<Sample>('/samples', { method: 'POST', body: JSON.stringify(body) }),
  update: (id: number, body: Partial<SampleWriteBody> & Partial<Pick<Sample, 'status'>>) =>
    api<Sample>(`/samples/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  delete: (id: number) => api(`/samples/${id}`, { method: 'DELETE' }),
  results: (
    sampleId: number,
    results: Array<{ test_type_param_id: number; value: string; equipment_id?: number | null }>,
  ) => api<Sample>(`/samples/${sampleId}/results`, { method: 'POST', body: JSON.stringify({ results }) }),
}

export const reportsApi = {
  sign: (reportId: number, body: { signer_name: string; signature_image_data?: string }) =>
    api<Report>(`/reports/${reportId}/sign`, { method: 'POST', body: JSON.stringify(body) }),
  submitReview: (reportId: number) =>
    api<Report>(`/reports/${reportId}/submit-review`, { method: 'POST', body: '{}' }),
  approveReview: (reportId: number) =>
    api<Report>(`/reports/${reportId}/approve-review`, { method: 'POST', body: '{}' }),
  /** Lien signé (15 min) — ouvre le PDF dans un nouvel onglet (lab + client). */
  download: async (reportId: number) => {
    const { url } = await api<{ url: string }>(`/reports/${reportId}/pdf-link`)
    window.open(url, '_blank', 'noopener,noreferrer')
  },
}

export const invoicesApi = {
  list: (params?: {
    search?: string
    status?: string | string[]
    page?: number
    client_id?: number
    quick_filter?: '' | 'unpaid' | 'overdue' | 'relance'
  } & ListQueryParams) => {
    const q = new URLSearchParams()
    if (params?.search) q.set('search', params.search)
    if (params?.status) {
      if (Array.isArray(params.status)) {
        for (const st of params.status) q.append('status[]', st)
      } else {
        q.set('status', params.status)
      }
    }
    if (params?.page) q.set('page', String(params.page))
    if (params?.client_id) q.set('client_id', String(params.client_id))
    if (params?.quick_filter) q.set('quick_filter', params.quick_filter)
    appendListParams(q, params)
    const s = q.toString()
    return api<LaravelPaginator<Invoice>>(`/invoices${s ? `?${s}` : ''}`)
  },
  listUnpaid: (params?: { search?: string; page?: number; client_id?: number; status?: string | string[] }) => {
    const q = new URLSearchParams()
    if (params?.search) q.set('search', params.search)
    if (params?.page) q.set('page', String(params.page))
    if (params?.client_id) q.set('client_id', String(params.client_id))
    if (params?.status) {
      if (Array.isArray(params.status)) {
        for (const st of params.status) q.append('status[]', st)
      } else {
        q.set('status', params.status)
      }
    }
    const s = q.toString()
    return api<LaravelPaginator<Invoice> & { total_amount_due_ttc: string }>(
      `/invoices/unpaid${s ? `?${s}` : ''}`,
    )
  },
  getPdfLink: (id: number) => api<{ url: string }>(`/invoices/${id}/pdf-link`),
  fetchInvoicePdf: async (id: number) => {
    const { url } = await invoicesApi.getPdfLink(id)
    const res = await fetch(url)
    if (!res.ok) {
      throw new Error('Impossible de charger le PDF de la facture.')
    }
    return res.blob()
  },
  openInvoicePdf: async (id: number) => {
    const { url } = await api<{ url: string }>(`/invoices/${id}/pdf-link`)
    window.open(url, '_blank', 'noopener,noreferrer')
  },
  get: (id: number) => api<Invoice>(`/invoices/${id}`),
  fromOrders: (orderIds: number[], clientId?: number) =>
    api<Invoice>('/invoices/from-orders', {
      method: 'POST',
      body: JSON.stringify({ order_ids: orderIds, client_id: clientId }),
    }),
  eligibleBonsCommande: (params?: { search?: string; limit?: number }) => {
    const q = new URLSearchParams()
    if (params?.search) q.set('search', params.search)
    if (params?.limit) q.set('limit', String(params.limit))
    const s = q.toString()
    return api<{
      data: Array<{
        id: number
        numero: string
        statut: string
        date_commande: string
        montant_ht: string | number
        montant_ttc: string | number
        client?: { id: number; name: string } | null
        dossier?: { id: number; reference: string; titre: string } | null
      }>
    }>(`/invoices/eligible-bons-commande${s ? `?${s}` : ''}`)
  },
  fromBonsCommande: (bonCommandeIds: number[], clientId?: number) =>
    api<Invoice>('/invoices/from-bons-commande', {
      method: 'POST',
      body: JSON.stringify({ bon_commande_ids: bonCommandeIds, client_id: clientId }),
    }),
  update: (id: number, body: Partial<Invoice>) =>
    api<Invoice>(`/invoices/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  sendEmail: (
    id: number,
    body: { recipient_email?: string; recipient_name?: string; message?: string; pdf_template_id?: number },
  ) =>
    api<{ message?: string; invoice?: Invoice }>(`/invoices/${id}/send-email`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  sendReminder: (id: number, body?: { note?: string; next_reminder_date?: string }) =>
    api<{ message?: string; invoice?: Invoice }>(`/invoices/${id}/send-reminder`, {
      method: 'POST',
      body: JSON.stringify(body ?? {}),
    }),
  delete: (id: number) => api(`/invoices/${id}`, { method: 'DELETE' }),
}

export interface CadragePayload {
  types_essais_demarrage?: string[]
  normes_referentiels?: string[]
  perimetre?: string | null
  tracabilite_iso17025?: { audit_trail?: boolean; signatures?: boolean; etalonnages?: boolean }
  checklist_done?: Record<string, boolean>
  options?: CadrageOptions
}

export interface CadrageOptions {
  types_essais_demarrage: Array<{ value: string; label: string }>
  normes_referentiels: Array<{ value: string; label: string }>
  perimetre: Array<{ value: string; label: string }>
}

export const cadrageApi = {
  get: () => api<CadragePayload>('/cadrage'),
  update: (body: Partial<CadragePayload>) =>
    api<CadragePayload>('/cadrage', { method: 'PUT', body: JSON.stringify(body) }),
}

export interface BtpExempleCalcul {
  id: string
  titre: string
  norme: string
  formule: string
  description: string
  exemple_entree: unknown
  exemple_sortie: number | null
  unite: string
}

export const btpCalculationsApi = {
  exemples: () => api<BtpExempleCalcul[]>('/btp-calculations/exemples'),
  calculer: (id: string, valeurs: Record<string, unknown>) =>
    api<{ resultat: number }>('/btp-calculations/calculer', {
      method: 'POST',
      body: JSON.stringify({ id, valeurs }),
    }),
  granulometry: (points: Array<{ opening_mm: number; passing_percent: number }>) =>
    api<GranulometryResult>('/btp-calculations/granulometry', {
      method: 'POST',
      body: JSON.stringify({ points }),
    }),
}

export interface GranulometryResult {
  d10: number | null
  d30: number | null
  d60: number | null
  cu: number | null
  cc: number | null
}

export interface ActivityLogRow {
  id: number
  user_id?: number | null
  action: string
  subject_type?: string | null
  subject_id?: number | null
  properties?: Record<string, unknown> | null
  ip_address?: string | null
  user_agent?: string | null
  created_at: string
  user?: { id: number; name: string }
}

export const activityLogsApi = {
  list: (params?: { subject_type?: string; subject_id?: number; limit?: number }) => {
    const q = new URLSearchParams()
    if (params?.subject_type) q.set('subject_type', params.subject_type)
    if (params?.subject_id != null) q.set('subject_id', String(params.subject_id))
    if (params?.limit) q.set('limit', String(params.limit))
    const s = q.toString()
    return api<ActivityLogRow[]>(`/activity-logs${s ? `?${s}` : ''}`)
  },
}

export type MonitoringActivityRow = ActivityLogRow & {
  description?: string | null
  user?: { id: number; name: string; email?: string }
}

export interface MonitoringErrorRow {
  id: number
  status_code: number
  method: string
  url: string
  message?: string | null
  exception_class?: string | null
  ip_address?: string | null
  user_agent?: string | null
  created_at: string
  user?: { id: number; name: string; email?: string } | null
}

export interface MonitoringSecurityRow {
  id: number
  event_type: string
  email_attempted?: string | null
  ip_address?: string | null
  user_agent?: string | null
  properties?: Record<string, unknown> | null
  created_at: string
}

export interface MonitoringMobileAuditRow {
  id: number
  user_id: number | null
  user?: { id: number; name: string; email?: string } | null
  action: string
  latitude?: number | null
  longitude?: number | null
  accuracy?: number | null
  occurred_at: string
  details?: Record<string, unknown> | null
  ip_address?: string | null
  user_agent?: string | null
}

export interface MonitoringSessionRow {
  id: number
  token_id: number
  user_id: number
  ip_address?: string | null
  user_agent?: string | null
  current_page?: string | null
  last_seen_at: string
  created_at: string
  user?: { id: number; name: string; email?: string; role?: string } | null
}

export const monitoringApi = {
  activity: (params?: { limit?: number; category?: string; search?: string; entity?: string }) => {
    const q = new URLSearchParams()
    if (params?.limit) q.set('limit', String(params.limit))
    if (params?.category) q.set('category', params.category)
    if (params?.search) q.set('search', params.search)
    if (params?.entity) q.set('entity', params.entity)
    const s = q.toString()
    return api<MonitoringActivityRow[]>(`/admin/monitoring/activity${s ? `?${s}` : ''}`)
  },
  errors: (params?: { limit?: number; status_group?: '4xx' | '5xx' | '404' }) => {
    const q = new URLSearchParams()
    if (params?.limit) q.set('limit', String(params.limit))
    if (params?.status_group) q.set('status_group', params.status_group)
    const s = q.toString()
    return api<MonitoringErrorRow[]>(`/admin/monitoring/errors${s ? `?${s}` : ''}`)
  },
  security: (params?: { limit?: number }) => {
    const q = new URLSearchParams()
    if (params?.limit) q.set('limit', String(params.limit))
    const s = q.toString()
    return api<MonitoringSecurityRow[]>(`/admin/monitoring/security${s ? `?${s}` : ''}`)
  },
  sessions: (params?: { stale_minutes?: number }) => {
    const q = new URLSearchParams()
    if (params?.stale_minutes) q.set('stale_minutes', String(params.stale_minutes))
    const s = q.toString()
    return api<MonitoringSessionRow[]>(`/admin/monitoring/sessions${s ? `?${s}` : ''}`)
  },
  presence: (page: string) =>
    api<{ last_seen_at: string }>('/user/presence', {
      method: 'POST',
      body: JSON.stringify({ page }),
    }),
  mobileAudit: (params?: { limit?: number; user_id?: number; action?: string; from?: string; to?: string }) => {
    const q = new URLSearchParams()
    if (params?.limit) q.set('limit', String(params.limit))
    if (params?.user_id) q.set('user_id', String(params.user_id))
    if (params?.action) q.set('action', params.action)
    if (params?.from) q.set('from', params.from)
    if (params?.to) q.set('to', params.to)
    const s = q.toString()
    return api<MonitoringMobileAuditRow[]>(`/mobile/audit-logs${s ? `?${s}` : ''}`)
  },
}

export interface StatsEssaisParType {
  test_type_id: number
  test_type_name: string
  norm?: string
  count_essais: number
  count_resultats: number
  valeurs_par_param: Record<string, { values: number[]; unit?: string; min?: number; max?: number; moyenne?: number; count: number }>
  dernieres_valeurs: number[]
}

export interface StatsEssaisRecent {
  id: number
  date?: string
  order_reference: string
  sample_reference: string
  test_type_name: string
  param_name: string
  value: string
  unit?: string
}

export interface StatsEssaisPayload {
  par_type: StatsEssaisParType[]
  recent_results: StatsEssaisRecent[]
  evolution: Array<{ mois: string; count: number }>
}

export const statsApi = {
  essais: () => api<StatsEssaisPayload>('/stats/essais'),
  dashboard: () => api<DashboardStatsPayload>('/stats/dashboard'),
  kpi: () => api<KpiStatsPayload>('/stats/kpi'),
}

/** Métadonnées métier : indicateurs (valeurs suivies) et champs libres. */
export type EntityMetaPayload = {
  indicateurs?: Record<string, string>
  champs_perso?: Record<string, string>
  /** Ordre d'affichage : enchaîner lignes et jalons (produit, jalon, produit, …). */
  devis_parcours?: Array<{ kind: 'ligne' | 'jalon'; id: string }>
  /** Jalons devis (optionnel) : libellé, montant, lien offre ou article PROLAB */
  devis_jalons?: Array<{
    id?: string
    libelle: string
    /** Quantité forfait jalon */
    quantity?: number
    /** PU HT forfait jalon */
    prix_unitaire_ht?: number
    montant_ht?: number
    /** Forfait au jalon (devis détaillé mixte) ; omit = détaillé */
    mode?: string
    tva_rate?: number
    /** Unité affichée sur le PDF lorsque le jalon est forfait */
    unite?: string
    ref_article_id?: number | null
    commercial_offering_id?: number | null
    /** Clés row_key des lignes produit rattachées (catalogue S2G). */
    product_line_keys?: string[]
    /** Code article S2G (affichage). */
    s2g_code?: string | null
    /** IDs catalogue des produits rattachés (persistant après enregistrement). */
    product_ref_article_ids?: number[]
  }>
  /** Tarif forfaitaire lorsqu'il n'y a pas de lignes article (optionnel) */
  tarif_global_hors_lignes_ht?: number
  /** Désignation de la ligne forfaitaire globale (PDF) */
  tarif_global_designation?: string
  /** Quantité forfait document */
  tarif_global_quantity?: number
  /** PU HT forfait document */
  tarif_global_prix_unitaire_ht?: number
  /** Unité du montant forfaitaire global (PDF) */
  tarif_global_unite?: string
  /** Un booléen par ligne (même ordre) : ne pas afficher le prix sur le PDF */
  ligne_masque_prix_pdf?: boolean[]
  /** Frais complémentaires (brouillon / PDF — le recalcul API n'intègre que port & déplacement) */
  frais_supplementaires?: Array<{
    id?: string
    description: string
    montant_ht: number
    tva_rate: number
  }>
  /** Mode de tarification du devis : forfait = montant global, undefined = detaille */
  mode_devis?: string
  /** Mode remise sur step5 wizard : percent | amount */
  discount_mode?: string
  /** Mode de paiement */
  mode_paiement?: string
  /** Délai de paiement */
  delai_paiement?: string
  /** Conditions commerciales */
  conditions_commerciales?: string
  /** Agence filiale client (numérotation documents par trigramme) */
  filiale_agency_id?: number
}

export interface DashboardStatsPayload {
  counts: {
    clients: number
    sites: number
    orders: number
    orders_by_status: Record<string, number>
    quotes: number
    quotes_by_status: Record<string, number>
    invoices: number
    invoices_by_status: Record<string, number>
    reports_total: number
    reports_pending_review: number
    reports_approved: number
    samples_total: number
    samples_by_status: Record<string, number>
  }
  amounts: {
    invoices_ttc_total: number
    invoices_ttc_paid: number
    invoices_ttc_unpaid: number
    quotes_open_ttc: number
  }
  delays: {
    order_to_first_report_days_avg: number | null
    order_to_first_report_days_median: number | null
    order_to_first_report_sample_size: number
    order_delivery_cycle_days_avg: number | null
    order_delivery_cycle_days_median: number | null
    order_delivery_cycle_sample_size: number
    quote_to_site_delivery_days_avg: number | null
    quote_to_site_delivery_days_median: number | null
    quote_planning_sample_size: number
    sample_reception_days_avg: number | null
    sample_reception_days_median: number | null
    sample_reception_sample_size: number
  }
  ca_par_mois: Array<{ mois: string; ca_ttc: number }>
}

export interface KpiDelayMetric {
  avg: number | null
  median: number | null
  sample_size: number
}

export interface KpiStatsPayload {
  devis_ouverts: {
    count: number
    montant_ttc: number
    par_statut: Record<string, number>
    liste: Array<{
      id: number
      number: string | null
      status: string
      quote_date: string | null
      valid_until: string | null
      amount_ttc: number
      client_name: string | null | undefined
    }>
  }
  equipes: {
    terrain: { actifs: number; personnes: KpiTeamPerson[] }
    labo: { actifs: number; personnes: KpiTeamPerson[] }
    ingenieurs: { actifs: number; personnes: KpiTeamPerson[] }
  }
  volumes: {
    dossiers: number
    chantiers: number
    bons_commande: number
    bons_livraison: number
    rapports_labo: number
  }
  delais_chaine: {
    dossier_bc: KpiDelayMetric
    devis_bc: KpiDelayMetric
    bc_bl: KpiDelayMetric
    bl_facture: KpiDelayMetric
    facture_paiement: KpiDelayMetric
    bc_rapport: KpiDelayMetric
    devis_livraison_chantier: KpiDelayMetric
  }
  essais: {
    duree_moyenne_jours: number | null
    duree_mediane_jours: number | null
    sample_size: number
    depassant_2j: number
    depassant_7j: number
    en_cours_depasse_2j: number
    en_cours_depasse_7j: number
    alertes: Array<{
      sample_id: number
      reference: string | null
      fold_number: string | null
      transco_number: string | null
      dossier_reference: string | null | undefined
      status: string
      jours: number
      niveau: 'warning' | 'critical'
      en_cours: boolean
    }>
  }
}

export interface KpiTeamPerson {
  id: number
  name: string
  email: string
  role: string
  poste: string | null
  poste_label: string
  affectations_count?: number
}

export interface CommercialOffering {
  id: number
  code: string | null
  name: string
  description: string | null
  kind: 'product' | 'service'
  unit: string | null
  purchase_price_ht: number
  sale_price_ht: number
  default_tva_rate: number
  stock_quantity: number
  track_stock: boolean
  active: boolean
  /** Lien optionnel vers une fiche matériel (inventaire) */
  equipment_id?: number | null
  equipment?: Pick<EquipmentRow, 'id' | 'name' | 'code' | 'numero_inventaire' | 'serial_number'> | null
}

/** Mouvement de stock d'un produit suivi (sortie BL, entrée, sortie, inventaire). */
export type StockMovementRow = {
  id: number
  kind: 'sortie_bl' | 'entree' | 'sortie' | 'ajustement'
  quantity: string | number
  stock_after: string | number
  notes: string | null
  created_at: string
  user?: { id: number; name: string } | null
  bon_livraison_ligne?: { id: number; bon_livraison_id: number; bon_livraison?: { id: number; numero: string } | null } | null
}

export const commercialOfferingsApi = {
  list: (params?: {
    search?: string
    kind?: string
    active_only?: boolean
    track_stock?: boolean
    per_page?: number
    page?: number
  } & ListQueryParams) => {
    const q = new URLSearchParams()
    if (params?.search) q.set('search', params.search)
    if (params?.kind) q.set('kind', params.kind)
    if (params?.active_only) q.set('active_only', '1')
    if (params?.track_stock != null) q.set('track_stock', params.track_stock ? '1' : '0')
    if (params?.per_page) q.set('per_page', String(params.per_page))
    if (params?.page) q.set('page', String(params.page))
    appendListParams(q, params)
    const s = q.toString()
    return api<LaravelPaginator<CommercialOffering>>(`/commercial-offerings${s ? `?${s}` : ''}`)
  },
  get: (id: number) => api<CommercialOffering>(`/commercial-offerings/${id}`),
  stockMovements: (id: number) => api<StockMovementRow[]>(`/commercial-offerings/${id}/stock-movements`),
  addStockMovement: (id: number, body: { kind: 'entree' | 'sortie' | 'ajustement'; quantity: number; notes?: string | null }) =>
    api<{ movement: StockMovementRow | null; offering: CommercialOffering }>(`/commercial-offerings/${id}/stock-movements`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  create: (body: Partial<CommercialOffering> & { name: string; kind: 'product' | 'service' }) =>
    api<CommercialOffering>('/commercial-offerings', { method: 'POST', body: JSON.stringify(body) }),
  update: (id: number, body: Partial<CommercialOffering>) =>
    api<CommercialOffering>(`/commercial-offerings/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  delete: (id: number) => api(`/commercial-offerings/${id}`, { method: 'DELETE' }),
}

export interface QuoteLine {
  id?: number
  commercial_offering_id?: number | null
  commercial_offering?: CommercialOffering | null
  ref_article_id?: number | null
  ref_package_id?: number | null
  /** libre | catalogue | commentaire */
  type_ligne?: string | null
  line_code?: string | null
  description: string
  unite?: string | null
  quantity: number
  unit_price: number
  tva_rate?: number
  discount_percent?: number
  total?: number
}

export interface Quote {
  id: number
  number: string
  client_id: number
  contact_id?: number | null
  site_id?: number
  dossier_id?: number | null
  lab_centre_group_id?: number | null
  centre_group?: LabCentreGroup | null
  quote_date: string
  order_date?: string
  site_delivery_date?: string
  valid_until?: string
  amount_ht: number
  amount_ttc: number
  currency_code?: string | null
  exchange_rate?: number | null
  exchange_rate_date?: string | null
  amount_ht_base?: number | null
  amount_ttc_base?: number | null
  tva_rate: number
  discount_percent?: number
  discount_amount?: number
  shipping_amount_ht?: number
  shipping_tva_rate?: number
  travel_fee_ht?: number
  travel_fee_tva_rate?: number
  billing_address_id?: number
  delivery_address_id?: number
  pdf_template_id?: number
  status: string
  notes?: string
  meta?: EntityMetaPayload | null
  client?: Client
  client_contact?: ClientContactRow
  site?: Site
  dossier?: Pick<DossierRow, 'id' | 'reference' | 'titre'> & { site?: Pick<Site, 'id' | 'name'> | null }
  billing_address?: ClientAddress
  delivery_address?: ClientAddress
  quote_lines?: QuoteLine[]
  bon_commande?: QuoteBonCommandeChain | null
  bonCommande?: QuoteBonCommandeChain | null
  bons_commande?: QuoteBonCommandeChain[]
  bonsCommande?: QuoteBonCommandeChain[]
}

export type QuoteBonCommandeChain = {
  id: number
  numero: string
  dossier_id?: number
  bons_livraison_count?: number
  invoices_count?: number
}

export const quotesApi = {
  list: (params?: { search?: string; status?: string; page?: number; per_page?: number; eligible_bc?: boolean } & ListQueryParams) => {
    const q = new URLSearchParams()
    if (params?.search) q.set('search', params.search)
    if (params?.status) q.set('status', params.status)
    if (params?.page) q.set('page', String(params.page))
    if (params?.per_page) q.set('per_page', String(params.per_page))
    if (params?.eligible_bc) q.set('eligible_bc', '1')
    appendListParams(q, params)
    const s = q.toString()
    return api<LaravelPaginator<Quote>>(`/quotes${s ? `?${s}` : ''}`)
  },
  /** Devis signés/acceptés avec dossier — pour « Créer depuis un devis » (plusieurs BC possibles). */
  listEligibleForBc: (params?: { search?: string; per_page?: number }) =>
    quotesApi.list({
      eligible_bc: true,
      per_page: params?.per_page ?? 100,
      search: params?.search,
    }),
  get: (id: number) => api<Quote>(`/quotes/${id}`),
  create: (body: QuoteCreateBody) => api<Quote>('/quotes', { method: 'POST', body: JSON.stringify(body) }),
  update: (id: number, body: Partial<QuoteCreateBody> & { status?: string; meta?: EntityMetaPayload | null }) =>
    api<Quote>(`/quotes/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  delete: (id: number) => api(`/quotes/${id}`, { method: 'DELETE' }),
  sendEmail: (
    id: number,
    body: {
      recipient_email: string
      recipient_name: string
      message?: string | null
      pdf_template_id?: number
    },
  ) => api<{ message?: string }>(`/quotes/${id}/send-email`, { method: 'POST', body: JSON.stringify(body) }),
}

export interface QuoteCreateBody {
  client_id: number
  contact_id?: number | null
  filiale_agency_id?: number
  site_id?: number
  dossier_id?: number | null
  lab_centre_group_id?: number | null
  meta?: EntityMetaPayload | null
  quote_date: string
  order_date?: string
  site_delivery_date?: string
  valid_until?: string
  tva_rate?: number
  discount_percent?: number
  discount_amount?: number
  shipping_amount_ht?: number
  shipping_tva_rate?: number
  travel_fee_ht?: number
  travel_fee_tva_rate?: number
  apply_site_travel?: boolean
  billing_address_id?: number
  delivery_address_id?: number
  pdf_template_id?: number
  notes?: string
  lines: Array<{
    commercial_offering_id?: number | null
    ref_article_id?: number | null
    ref_package_id?: number | null
    type_ligne?: string
    line_code?: string | null
    description: string
    unite?: string | null
    quantity: number
    unit_price: number
    tva_rate?: number
    discount_percent?: number
  }>
}

export const pdfApi = {
  templates: () => api<{ data: PdfTemplate[] }>('/pdf/templates'),
  downloadExample: async (slug: string) => {
    const token = getToken()
    const res = await fetch(`${API_BASE}/pdf/examples/${slug}`, {
      headers: {
        Accept: 'application/pdf',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    })
    if (res.status === 401) {
      handleApiUnauthorized(`/pdf/examples/${slug}`, Boolean(token))
    }
    if (!res.ok) {
      const data = await res.json().catch(() => ({}))
      throw new Error(data.message || 'Téléchargement impossible')
    }
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `exemple-${slug}.pdf`
    a.click()
    URL.revokeObjectURL(url)
  },
  getPreviewLink: (type: string, id: number, templateId?: number) => {
    const q = new URLSearchParams({ type, id: String(id) })
    if (templateId != null) q.set('template_id', String(templateId))
    return api<{ url: string }>(`/pdf/preview-link?${q.toString()}`)
  },
  fetchGenerate: async (type: string, id: number, templateId?: number) => {
    const token = getToken()
    const res = await fetch(`${API_BASE}/pdf/generate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/pdf,*/*',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ type, id, template_id: templateId }),
    })
    if (res.status === 401) {
      handleApiUnauthorized('/pdf/generate', Boolean(token))
    }
    if (!res.ok) {
      const data = await res.json().catch(() => ({}))
      throw new Error(data.message || 'Erreur génération PDF')
    }
    return res.blob()
  },
  downloadBlob: (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    a.click()
    URL.revokeObjectURL(url)
  },
  generate: async (type: string, id: number, templateId?: number) => {
    const blob = await pdfApi.fetchGenerate(type, id, templateId)
    pdfApi.downloadBlob(blob, `document-${type}-${id}.pdf`)
  },
}

export interface PdfTemplate {
  id: string
  label: string
  resource: string
}

export interface MailTemplate {
  id: number
  name: string
  subject: string
  body: string
  description?: string
}

export interface MailLog {
  id: number
  to: string
  subject: string
  template_name?: string
  status: string
  error_message?: string
  sent_at: string
  user?: { id: number; name: string }
}

export const mailApi = {
  templates: () => api<{ data: MailTemplate[] }>('/mail/templates'),
  logs: (page?: number) =>
    api<{ data: MailLog[]; current_page: number; last_page: number }>(
      page ? `/mail/logs?page=${page}` : '/mail/logs'
    ),
  send: (body: { to: string; subject: string; body: string; template_name?: string }) =>
    api<{ message: string }>('/mail/send', { method: 'POST', body: JSON.stringify(body) }),
}

export const mailTemplatesApi = {
  list: () => api<{ data: MailTemplate[] }>('/mail-templates'),
  create: (body: { name: string; subject: string; body: string; description?: string }) =>
    api<MailTemplate>('/mail-templates', { method: 'POST', body: JSON.stringify(body) }),
  update: (id: number, body: Partial<{ name: string; subject: string; body: string; description: string }>) =>
    api<MailTemplate>(`/mail-templates/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  delete: (id: number) => api(`/mail-templates/${id}`, { method: 'DELETE' }),
}

export interface User {
  id: number
  name: string
  email: string
  phone?: string | null
  poste?: string | null
  expense_taux_km?: number | null
  expense_plafond_repas?: number | null
  expense_forfait_repas?: number | null
  role: string
  client_id?: number
  site_id?: number
  agency_id?: number | null
  agency?: Pick<Agency, 'id' | 'name' | 'code'> | null
  client?: Client
  site?: Site
  access_groups?: AccessGroupRow[]
  agencies?: AgencyRow[]
  lab_centre_groups?: Array<{ id: number; code: string; name: string }>
  effective_permissions?: string[]
  two_factor?: TwoFactorState
  /** Modules portail activés (rôles client / contact chantier). */
  effective_portal_modules?: string[]
  is_portal_user?: boolean
}

export interface RegisterBody {
  name: string
  email: string
  password: string
  password_confirmation: string
  role: 'client' | 'site_contact'
  client_id?: number
  site_id?: number
}

export interface ClientReferent {
  id: number
  name: string
  email?: string
}

export interface Client {
  id: number
  name: string
  /** Code tiers import PROLAB (ex. TI0002) */
  prolab_code?: string | null
  country?: string | null
  /** ISO 4217 — devise des devis / factures client (défaut MAD). */
  currency_code?: string | null
  address?: string
  city?: string | null
  postal_code?: string | null
  email?: string
  phone?: string
  whatsapp?: string | null
  siret?: string
  /** Maroc — Identifiant Commun de l'Entreprise */
  ice?: string | null
  /** Régime TVA CA annuel : 25 % récupérable, 75 % reversée à l'État */
  ca_annuel_tva_regime?: boolean
  rc?: string | null
  patente?: string | null
  if_number?: string | null
  legal_form?: string | null
  cnss_employer?: string | null
  capital_social?: number | string | null
  meta?: EntityMetaPayload | null
  // Référents S2G
  commercial_id?: number | null
  responsable_technique_id?: number | null
  responsable_facturation_id?: number | null
  responsable_recouvrement_id?: number | null
  commercial?: ClientReferent | null
  responsable_technique?: ClientReferent | null
  responsable_facturation?: ClientReferent | null
  responsable_recouvrement?: ClientReferent | null
  // GPS
  lat?: number | null
  lng?: number | null
  // Centre labo
  lab_centre_group_id?: number | null
  centre_group?: { id: number; code: string; name: string } | null
  created_at?: string
  sites?: Site[]
  addresses?: ClientAddress[]
  contacts?: ClientContactRow[]
  /** Agences labo autorisées (vide = toutes). */
  visible_lab_agencies?: Pick<Agency, 'id' | 'name' | 'code' | 'is_siege'>[]
  /** Modules portail client activés (vide = défaut dossiers + interventions + rapports). */
  portal_modules?: string[] | null
}

export interface Site {
  id: number
  client_id: number
  agency_id?: number | null
  agency?: AgencyRow | null
  name: string
  address?: string
  latitude?: number | string | null
  longitude?: number | string | null
  reference?: string
  /** Workflow chantier : not_started | in_progress | blocked | delivered | archived */
  status?: string | null
  travel_fee_quote_ht?: number
  travel_fee_invoice_ht?: number
  travel_fee_label?: string
  meta?: EntityMetaPayload | null
  client?: Client
  created_at?: string
  updated_at?: string
}

/** Mission géotechnique sur un chantier (terrain / forages). */
export interface Mission {
  id: number
  site_id: number
  dossier_id?: number | null
  bon_commande_id?: number | null
  reference?: string | null
  title?: string | null
  mission_status?: string | null
  maitre_ouvrage_name?: string | null
  maitre_ouvrage_email?: string | null
  maitre_ouvrage_phone?: string | null
  notes?: string | null
  meta?: EntityMetaPayload | null
  site?: Site
  dossier?: DossierRow
  bon_commande?: BonCommande
  created_at?: string
  updated_at?: string
}

export interface Borehole {
  id: number
  mission_id: number
  code?: string | null
  latitude?: number | string | null
  longitude?: number | string | null
  ground_level_m?: number | string | null
  notes?: string | null
  created_at?: string
  updated_at?: string
}

export interface LithologyLayer {
  id: number
  borehole_id: number
  depth_from_m?: number | string | null
  depth_to_m?: number | string | null
  description?: string | null
  rqd?: number | string | null
  sort_order?: number | null
  created_at?: string
  updated_at?: string
}

export const missionsApi = {
  listAll: (params?: { dossier_id?: number; bon_commande_id?: number }) => {
    const q = new URLSearchParams()
    if (params?.dossier_id) q.set('dossier_id', String(params.dossier_id))
    if (params?.bon_commande_id) q.set('bon_commande_id', String(params.bon_commande_id))
    const s = q.toString()
    return api<Mission[]>(`/missions${s ? `?${s}` : ''}`)
  },
  createGlobal: (body: Partial<Mission> & { source_type: 'dossier' | 'bon_commande'; source_id: number }) =>
    api<Mission>('/missions', { method: 'POST', body: JSON.stringify(body) }),
  list: (siteId: number) => api<Mission[]>(`/sites/${siteId}/missions`),
  create: (siteId: number, body: Partial<Mission>) =>
    api<Mission>(`/sites/${siteId}/missions`, { method: 'POST', body: JSON.stringify(body) }),
  get: (id: number) => api<Mission>(`/missions/${id}`),
  update: (id: number, body: Partial<Mission>) =>
    api<Mission>(`/missions/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  delete: (id: number) => api(`/missions/${id}`, { method: 'DELETE' }),
}

export const boreholesApi = {
  list: (missionId: number) => api<Borehole[]>(`/missions/${missionId}/boreholes`),
  create: (missionId: number, body: Partial<Borehole>) =>
    api<Borehole>(`/missions/${missionId}/boreholes`, { method: 'POST', body: JSON.stringify(body) }),
  get: (id: number) => api<Borehole>(`/boreholes/${id}`),
  update: (id: number, body: Partial<Borehole>) =>
    api<Borehole>(`/boreholes/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  delete: (id: number) => api(`/boreholes/${id}`, { method: 'DELETE' }),
}

export const lithologyLayersApi = {
  list: (boreholeId: number) => api<LithologyLayer[]>(`/boreholes/${boreholeId}/lithology-layers`),
  create: (boreholeId: number, body: Partial<LithologyLayer>) =>
    api<LithologyLayer>(`/boreholes/${boreholeId}/lithology-layers`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  get: (id: number) => api<LithologyLayer>(`/lithology-layers/${id}`),
  update: (id: number, body: Partial<LithologyLayer>) =>
    api<LithologyLayer>(`/lithology-layers/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  delete: (id: number) => api(`/lithology-layers/${id}`, { method: 'DELETE' }),
}

export interface TestTypeParam {
  id: number
  name: string
  unit?: string
  expected_type: string
}

export interface TestType {
  id: number
  name: string
  norm?: string
  description?: string
  unit?: string
  unit_price: number
  thresholds?: Record<string, number>
  params?: TestTypeParam[]
  form_fields?: TestTypeFormField[]
  context?: 'terrain' | 'ingenieur' | 'labo' | null
  articles?: Array<{ id: number; code: string; libelle: string; pivot?: { article_action_id: number | null } }>
}

export interface TestTypeFormField {
  key: string
  label: string
  help?: string
  type: 'number' | 'text' | 'date' | 'select' | 'boolean' | 'duration' | 'time' | 'photo' | 'checkboxes' | 'table' | 'formula'
  required: boolean
  unit?: string
  options?: string[]
  list_id?: number | null
  formula?: string
  columns?: TestTypeFormColumn[]
  chart?: { x: string; y: string } | null
}

export interface TestTypeFormColumn extends Omit<TestTypeFormField, 'columns' | 'type'> {
  type: 'number' | 'text' | 'date' | 'select' | 'boolean' | 'duration' | 'time' | 'formula'
}

export interface FormOptionList { id: number; name: string; options: string[] }

export const formOptionListsApi = {
  list: () => api<FormOptionList[]>('/form-option-lists'),
  create: (body: { name: string; options: string[] }) => api<FormOptionList>('/form-option-lists', { method: 'POST', body: JSON.stringify(body) }),
  update: (id: number, body: { name: string; options: string[] }) => api<FormOptionList>(`/form-option-lists/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  delete: (id: number) => api<void>(`/form-option-lists/${id}`, { method: 'DELETE' }),
}

export interface TaskTestFormSummary {
  test_type: { id: number; name: string; norm?: string | null; description?: string | null }
  form_fields: TestTypeFormField[]
  submission: null | {
    id: number
    status: 'draft' | 'submitted' | 'correction_requested' | 'validated'
    answers: Record<string, unknown>
    correction_note?: string | null
    photos?: Array<{ id: number; field_key: string; original_name: string }>
  }
}

export interface LaboTaskTestFormRow {
  id: number | string
  status: 'not_started' | 'draft' | 'submitted' | 'correction_requested' | 'validated'
  updated_at: string
  ref_date?: string | null
  is_late?: boolean
  test_type: { id: number; name: string; norm?: string | null; context?: string | null } | null
  task: { id: number; unique_number?: string | null; assigned_user?: string | null; assigned_user_id?: number | null } | null
  fold_numbers?: string[]
  pv_numbers?: string[]
}

export interface LaboTaskTestFormStats {
  total: number
  by_status: Record<'not_started' | 'draft' | 'submitted' | 'correction_requested' | 'validated', number>
  today_total: number
  today_started: number
  late: number
}

export type LaboTaskTestFormListResponse = LaravelPaginator<LaboTaskTestFormRow> & { stats: LaboTaskTestFormStats }

export const taskTestFormsApi = {
  list: (taskId: number) => api<{ task_id: number; forms: TaskTestFormSummary[] }>(`/mobile/task-forms/tasks/${taskId}`),
  listAll: (params?: { status?: string; context?: string; user_id?: number; sort?: string; dir?: 'asc' | 'desc'; page?: number }) => {
    const q = new URLSearchParams()
    if (params?.status) q.set('status', params.status)
    if (params?.context) q.set('context', params.context)
    if (params?.user_id) q.set('user_id', String(params.user_id))
    if (params?.sort) q.set('sort', params.sort)
    if (params?.dir) q.set('dir', params.dir)
    if (params?.page) q.set('page', String(params.page))
    const s = q.toString()
    return api<LaboTaskTestFormListResponse>(`/mobile/task-forms${s ? `?${s}` : ''}`)
  },
  save: (taskId: number, typeId: number, answers: Record<string, unknown>) =>
    api<{ answers: Record<string, unknown> }>(`/mobile/task-forms/tasks/${taskId}/types/${typeId}`, { method: 'PUT', body: JSON.stringify({ answers }) }),
  submit: (taskId: number, typeId: number) =>
    api<{ answers: Record<string, unknown> }>(`/mobile/task-forms/tasks/${taskId}/types/${typeId}/submit`, { method: 'POST' }),
  uploadPhoto: async (taskId: number, typeId: number, fieldKey: string, file: File) => {
    const data = new FormData()
    data.append('field_key', fieldKey)
    data.append('photo', file)
    const token = getToken()
    const res = await fetch(`${API_BASE}/mobile/task-forms/tasks/${taskId}/types/${typeId}/photos`, {
      method: 'POST',
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: data,
    })
    if (res.status === 401) handleApiUnauthorized(`/mobile/task-forms/tasks/${taskId}/types/${typeId}/photos`, Boolean(token))
    if (!res.ok) throw await parseApiErrorResponse(res)
    return res.json()
  },
  deletePhoto: (photoId: number) => api(`/mobile/task-forms/photos/${photoId}`, { method: 'DELETE' }),
  review: (taskId: number, typeId: number, decision: 'validate' | 'correction', correction_note?: string) =>
    api(`/mobile/task-forms/tasks/${taskId}/types/${typeId}/review`, { method: 'POST', body: JSON.stringify({ decision, correction_note }) }),
  photo: async (photoId: number): Promise<Blob> => {
    const response = await fetch(`/api/mobile/task-forms/photos/${photoId}`, {
      headers: { Authorization: `Bearer ${getToken() ?? ''}`, Accept: 'image/*' },
    })
    if (!response.ok) throw new Error('Photo indisponible')
    return response.blob()
  },
  downloadReport: async (taskId: number, typeId: number, format: 'docx' | 'xlsx') => {
    const token = getToken()
    const res = await fetch(`${API_BASE}/mobile/task-forms/tasks/${taskId}/types/${typeId}/report.${format}`, {
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    })
    if (res.status === 401) handleApiUnauthorized(`/mobile/task-forms/tasks/${taskId}/types/${typeId}/report.${format}`, Boolean(token))
    if (!res.ok) throw new Error('Téléchargement du rapport impossible')
    const disposition = res.headers.get('content-disposition') ?? ''
    const match = /filename="([^"]+)"/.exec(disposition)
    const filename = match?.[1] ?? `rapport.${format}`
    const blob = await res.blob()
    pdfApi.downloadBlob(blob, filename)
  },
}

export interface OrderItem {
  id: number
  order_id: number
  test_type_id: number
  quantity: number
  test_type?: TestType
  samples?: Sample[]
}

export interface Order {
  id: number
  reference: string
  client_id: number
  site_id?: number
  status: string
  order_date: string
  delivery_date?: string
  billing_address_id?: number
  delivery_address_id?: number
  notes?: string
  meta?: EntityMetaPayload | null
  client?: Client
  site?: Site
  order_items?: OrderItem[]
  reports?: Report[]
}

export interface OrderCreateBody {
  client_id: number
  site_id?: number
  order_date: string
  notes?: string
  items: Array<{ test_type_id: number; quantity: number }>
}

export interface Sample {
  id: number
  order_item_id: number
  reference: string
  received_at?: string
  status: string
  notes?: string
  borehole_id?: number | null
  depth_top_m?: number | string | null
  depth_bottom_m?: number | string | null
  order_item?: OrderItem
  test_results?: TestResult[]
  borehole?: Borehole
}

export interface TestResult {
  id: number
  sample_id: number
  test_type_param_id: number
  equipment_id?: number | null
  value: string
  test_type_param?: TestTypeParam
  equipment?: Pick<EquipmentRow, 'id' | 'name' | 'code' | 'status'>
}

export interface Report {
  id: number
  order_id: number
  pdf_template_id?: number
  file_path: string
  filename: string
  generated_at: string
  form_data?: Record<string, unknown>
  signed_at?: string | null
  signer_name?: string | null
  signature_image_data?: string | null
  signed_by_user_id?: number | null
  review_status?: string | null
  reviewed_at?: string | null
  reviewed_by_user_id?: number | null
  pdf_template?: ReportPdfTemplateRow
  signed_by_user?: { id: number; name: string }
  reviewed_by_user?: { id: number; name: string }
}

export interface Invoice {
  id: number
  number: string
  client_id: number
  contact_id?: number | null
  invoice_date: string
  order_date?: string
  site_delivery_date?: string
  due_date?: string
  amount_ht: number
  amount_ttc: number
  currency_code?: string | null
  exchange_rate?: number | null
  exchange_rate_date?: string | null
  amount_ht_base?: number | null
  amount_ttc_base?: number | null
  tva_rate: number
  discount_percent?: number
  discount_amount?: number
  shipping_amount_ht?: number
  shipping_tva_rate?: number
  travel_fee_ht?: number
  travel_fee_tva_rate?: number
  billing_address_id?: number
  delivery_address_id?: number
  pdf_template_id?: number
  status: string
  notes?: string | null
  last_reminder_sent_at?: string | null
  reminder_count?: number
  next_reminder_date?: string | null
  reminder_notes?: string | null
  meta?: EntityMetaPayload | null
  lab_centre_group_id?: number | null
  centre_group?: LabCentreGroup | null
  client?: Client
  client_contact?: ClientContactRow
  orders?: Order[]
  invoice_lines?: InvoiceLine[]
  billing_address?: ClientAddress
  delivery_address?: ClientAddress
}

export interface InvoiceLine {
  id: number
  description: string
  quantity: number
  unit_price: number
  tva_rate?: number
  discount_percent?: number
  total: number
}

export interface ClientCommercialOverview {
  client: Client & { addresses?: ClientAddress[]; attachments?: Attachment[] }
  quotes: Quote[]
  invoices: Invoice[]
  stats: {
    quotes_by_status: Record<string, number>
    invoices_by_status: Record<string, number>
    amount_due_ttc: number
    total_invoiced_ttc: number
    total_quotes_ttc: number
    open_quotes_count: number
  }
  document_links: CommercialDocumentLink[]
}

// ── Ordres de mission ─────────────────────────────────────────────────────────

export interface ActionMeasureConfig {
  id: number
  article_action_id: number
  field_name: string
  field_type: 'number' | 'text' | 'select' | 'date' | 'file' | 'boolean'
  unit?: string | null
  min_value?: number | null
  max_value?: number | null
  select_options?: string[] | null
  is_required: boolean
  placeholder?: string | null
  help_text?: string | null
  ordre: number
}

export interface ArticleAction {
  id: number
  ref_article_id: number
  type: 'technicien' | 'ingenieur' | 'labo'
  libelle: string
  description?: string | null
  duree_heures: number
  ordre: number
  measure_configs?: ActionMeasureConfig[]
  created_at?: string
  updated_at?: string
}

export interface ArticleEquipmentRequirement {
  id: number
  ref_article_id: number
  equipment_id: number
  quantite: number
  notes?: string | null
  equipment?: { id: number; name: string; code?: string; type?: string }
  article?: Pick<RefArticleRow, 'id' | 'code' | 'libelle' | 'kind' | 'actif'>
}

export interface OdmJalon {
  id: number
  ordre: number
  libelle: string
  ref_article_id?: number | null
  quantite_totale: number
  quantite_generee: number
  quantite_restante: number
  article?: { id: number; code: string; libelle: string } | null
  date_debut_prevue?: string | null
  date_fin_prevue?: string | null
  notes?: string | null
}

export interface OrdreMissionLigne {
  id: number
  ordre_mission_id: number
  bon_commande_ligne_id?: number | null
  /** Jalon du devis d'une tâche ajoutée à la main (sans ligne de BC source). */
  devis_jalon_id?: string | null
  ref_article_id?: number | null
  article_action_id?: number | null
  libelle: string
  quantite: number
  statut: 'planifie' | 'replanifie' | 'en_cours' | 'freeze' | 'annule' | 'attente_validation' | 'cloture' | 'a_faire' | 'realise'
  assigned_user_id?: number | null
  equipment_id?: number | null
  date_prevue?: string | null
  date_realisation?: string | null
  duree_reelle_heures?: number | null
  notes?: string | null
  ordre: number
  assignedUser?: { id: number; name: string } | null
  equipment?: { id: number; name: string; code?: string } | null
  articleAction?: ArticleAction | null
  article?: { id: number; code: string; libelle: string; unite?: string | null } | null
  mission_tasks?: MissionTask[]
}

/** Un jalon du devis (ou une ligne hors jalon) d'un ordre de mission, avec son état de réception. */
export interface OrdreMissionReceptionGroupe {
  key: string
  jalon: { id: string; code: string | null; label: string } | null
  libelle: string
  taches: number
  taches_receptionnees: number
  recu: boolean
  /** Mission terrain terminée, étiquettes pas encore générées par la réception. */
  en_attente_reception?: boolean
  folds: string[]
  numeros_transco: string[]
  pv_numbers: string[]
  lab_references?: string[]
  derniere_reception_at: string | null
}

export interface OrdreMissionReception {
  taches: number
  taches_receptionnees: number
  jalons: number
  jalons_receptionnes: number
  /** Jalons dont la mission terrain est terminée mais pas encore réceptionnés (étiquettes à générer). */
  jalons_en_attente_reception?: number
  pv_numbers: string[]
  numeros_reception: string[]
  /** Réf. labo par groupe d'articles (ex. 0005/CC/2026). */
  lab_references?: string[]
  groupes: OrdreMissionReceptionGroupe[]
}

export interface OrdreMission {
  id: number
  numero: string
  /** Suivi de réception (liste + fiche), regroupé par jalon du devis. numeros_reception = n° transco. */
  reception?: OrdreMissionReception
  unique_number?: string
  bon_commande_id: number
  dossier_id?: number | null
  client_id: number
  site_id?: number | null
  type: 'labo' | 'technicien' | 'ingenieur'
  statut: 'brouillon' | 'planifie' | 'en_cours' | 'termine' | 'annule'
  date_prevue?: string | null
  date_debut?: string | null
  date_fin?: string | null
  responsable_id?: number | null
  notes?: string | null
  created_at?: string
  client?: { id: number; name: string } | null
  site?: { id: number; name: string } | null
  dossier?: { id: number; reference: string; titre?: string | null; site?: { id: number; name: string } | null; date_debut?: string | null; date_fin_prevue?: string | null } | null
  responsable?: { id: number; name: string } | null
  bonCommande?: {
    id: number
    numero: string
    dossier_id?: number | null
    quote_id?: number | null
    quote?: { id: number; number: string } | null
    lignes?: BonCommandeLigne[]
    dossier?: { id: number; reference: string; titre?: string | null; site?: { id: number; name: string } | null } | null
  } | null
  /** Sérialisation Laravel (snake_case) */
  bon_commande?: OrdreMission['bonCommande']
  lignes?: OrdreMissionLigne[]
  lab_centre_group_id?: number | null
  centre_group?: { id: number; code: string; name: string } | null
}

/** Ligne de déplacement km — stockée dans expense_lines (note de frais / NDF). */
export type FraisType = 'repas' | 'deplacement' | 'autres'

export interface FraisDeplacement {
  id: number
  ordre_mission_id: number
  expense_report_id: number
  expense_report_number: string
  ndf_statut: ExpenseReportStatut
  type: FraisType
  category?: string
  user_id: number
  date: string
  lieu_depart?: string | null
  lieu_arrivee?: string | null
  distance_km?: number | null
  taux_km?: number | null
  montant: number
  amount?: number
  payment_method?: ExpensePaymentMethod | null
  description?: string | null
  type_transport?: string
  notes?: string | null
  receipt_path?: string | null
  receipt_filename?: string | null
  is_validated?: boolean
  /** Alias legacy — préférer ndf_statut */
  statut: 'draft' | 'valide' | 'rembourse'
  user?: { id: number; name: string } | null
}

export interface ArticleSectionProductAssignment {
  id: number
  ordre: number
  quantite: number
  product_article_id: number
  product?: Pick<RefArticleRow, 'id' | 'code' | 'libelle' | 'unite' | 'prix_unitaire_ht' | 'kind' | 'actif'> | null
}

export type ArticleSectionProductsGrouped = {
  technicien: ArticleSectionProductAssignment[]
  ingenieur: ArticleSectionProductAssignment[]
  labo: ArticleSectionProductAssignment[]
}

export const articleSectionProductsApi = {
  list: (articleId: number) => api<ArticleSectionProductsGrouped>(`/articles/${articleId}/section-products`),
  add: (
    articleId: number,
    body: { section_type: 'technicien' | 'ingenieur' | 'labo'; product_article_id: number; quantite?: number },
  ) =>
    api<ArticleSectionProductsGrouped>(`/articles/${articleId}/section-products`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateQuantite: (articleId: number, assignmentId: number, quantite: number) =>
    api<ArticleSectionProductsGrouped>(`/articles/${articleId}/section-products/${assignmentId}`, {
      method: 'PATCH',
      body: JSON.stringify({ quantite }),
    }),
  remove: (articleId: number, assignmentId: number) =>
    api<ArticleSectionProductsGrouped>(`/articles/${articleId}/section-products/${assignmentId}`, {
      method: 'DELETE',
    }),
  sync: (
    articleId: number,
    body: { section_type: 'technicien' | 'ingenieur' | 'labo'; product_article_ids: number[] },
  ) =>
    api<ArticleSectionProductsGrouped>(`/articles/${articleId}/section-products`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
}

export const articleActionsApi = {
  list: (articleId: number) =>
    api<ArticleAction[]>(`/articles/${articleId}/actions`),
  create: (articleId: number, body: Partial<ArticleAction>) =>
    api<ArticleAction>(`/articles/${articleId}/actions`, { method: 'POST', body: JSON.stringify(body) }),
  update: (articleId: number, id: number, body: Partial<ArticleAction>) =>
    api<ArticleAction>(`/articles/${articleId}/actions/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  delete: (articleId: number, id: number) =>
    api<void>(`/articles/${articleId}/actions/${id}`, { method: 'DELETE' }),
  equipmentList: (articleId: number) =>
    api<ArticleEquipmentRequirement[]>(`/articles/${articleId}/equipment-requirements`),
  equipmentAdd: (articleId: number, body: { equipment_id: number; quantite?: number; notes?: string }) =>
    api<ArticleEquipmentRequirement>(`/articles/${articleId}/equipment-requirements`, { method: 'POST', body: JSON.stringify(body) }),
  equipmentRemove: (articleId: number, reqId: number) =>
    api<void>(`/articles/${articleId}/equipment-requirements/${reqId}`, { method: 'DELETE' }),
}

export const ordresMissionApi = {
  list: (params?: { type?: string; statut?: string; bon_commande_id?: number; date_from?: string; date_to?: string } & ListQueryParams) => {
    const s = params ? new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)])).toString() : ''
    return api<OrdreMission[]>(`/ordres-mission${s ? `?${s}` : ''}`)
  },
  get: (id: number) => api<OrdreMission>(`/ordres-mission/${id}`),
  update: (id: number, body: Partial<OrdreMission>) =>
    api<OrdreMission>(`/ordres-mission/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  delete: (id: number) =>
    api<void>(`/ordres-mission/${id}`, { method: 'DELETE' }),
  getBonCommandeLignesForGeneration: (bcId: number) =>
    api<{ bon_commande_id: number; jalons: OdmJalon[]; devis_display_meta?: EntityMetaPayload | null }>(`/bons-commande/${bcId}/ordres-mission-jalons`),
  generateFromBC: (bcId: number, lignes?: Array<{ id: number; quantite: number }>) =>
    api<OrdreMission[]>(
      `/bons-commande/${bcId}/generate-ordres-mission`,
      { method: 'POST', body: lignes ? JSON.stringify({ lignes }) : undefined }
    ),
  createLigne: (
    omId: number,
    body: {
      libelle?: string
      quantite?: number
      ref_article_id?: number | null
      article_action_id?: number | null
      assigned_user_id?: number | null
      date_prevue?: string | null
      statut?: OrdreMissionLigne['statut']
    },
  ) =>
    api<OrdreMissionLigne>(`/ordres-mission/${omId}/lignes`, { method: 'POST', body: JSON.stringify(body) }),
  createLignesBatch: (
    omId: number,
    body: { devis_jalon_id?: string | null; items: Array<{ ref_article_id: number; quantite: number }> },
  ) =>
    api<OrdreMissionLigne[]>(`/ordres-mission/${omId}/lignes/batch`, { method: 'POST', body: JSON.stringify(body) }),
  updateLigne: (omId: number, ligneId: number, body: Partial<OrdreMissionLigne>) =>
    api<OrdreMissionLigne>(`/ordres-mission/${omId}/lignes/${ligneId}`, { method: 'PUT', body: JSON.stringify(body) }),
  updateLignes: (omId: number, lignes: Array<Partial<OrdreMissionLigne> & { id: number }>) =>
    api<OrdreMissionLigne[]>(`/ordres-mission/${omId}/lignes`, {
      method: 'PUT',
      body: JSON.stringify({ lignes }),
    }),
  deleteLigne: (omId: number, ligneId: number) =>
    api<void>(`/ordres-mission/${omId}/lignes/${ligneId}`, { method: 'DELETE' }),
  planning: (params?: { type?: string; from?: string; to?: string }) => {
    const s = params ? new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)])).toString() : ''
    return api<OrdreMission[]>(`/ordres-mission/planning${s ? `?${s}` : ''}`)
  },
  fraisList: (omId: number) => api<FraisDeplacement[]>(`/ordres-mission/${omId}/frais`),
  fraisCreate: (omId: number, body: Partial<FraisDeplacement>) =>
    api<FraisDeplacement>(`/ordres-mission/${omId}/frais`, { method: 'POST', body: JSON.stringify(body) }),
  fraisUpdate: (omId: number, fraisId: number, body: Partial<FraisDeplacement>) =>
    api<FraisDeplacement>(`/ordres-mission/${omId}/frais/${fraisId}`, { method: 'PUT', body: JSON.stringify(body) }),
  fraisDelete: (omId: number, fraisId: number) =>
    api<void>(`/ordres-mission/${omId}/frais/${fraisId}`, { method: 'DELETE' }),
}

// ── Measure configs ────────────────────────────────────────────────────────
export const measureConfigsApi = {
  list: (articleId: number, actionId: number) =>
    api<ActionMeasureConfig[]>(`/articles/${articleId}/actions/${actionId}/measures`),
  create: (articleId: number, actionId: number, body: Partial<ActionMeasureConfig>) =>
    api<ActionMeasureConfig>(`/articles/${articleId}/actions/${actionId}/measures`, { method: 'POST', body: JSON.stringify(body) }),
  update: (articleId: number, actionId: number, id: number, body: Partial<ActionMeasureConfig>) =>
    api<ActionMeasureConfig>(`/articles/${articleId}/actions/${actionId}/measures/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  delete: (articleId: number, actionId: number, id: number) =>
    api<void>(`/articles/${articleId}/actions/${actionId}/measures/${id}`, { method: 'DELETE' }),
}

// ── Mission Tasks ──────────────────────────────────────────────────────────
export interface TaskMeasure {
  id: number
  mission_task_id: number
  measure_config_id: number
  value?: string | null
  value_numeric?: number | null
  is_conform?: boolean | null
  attachment_path?: string | null
  measure_config?: ActionMeasureConfig
  created_by?: number | null
  created_at?: string | null
}

export interface TaskResult {
  id: number
  mission_task_id: number
  is_conform: boolean
  value_final?: number | null
  conclusion?: string | null
  observations?: string | null
  validated_by?: number | null
  validated_at?: string | null
  rapport_path?: string | null
  validatedBy?: { id: number; name: string }
}

export interface MissionTask {
  id: number
  test_forms_count?: number
  test_forms_available_count?: number
  unique_number?: string
  ordre_mission_ligne_id: number
  assigned_user_id?: number | null
  statut: 'todo' | 'in_progress' | 'paused' | 'frozen' | 'rescheduled' | 'done' | 'validated' | 'rejected'
  planned_date?: string | null
  due_date?: string | null
  started_at?: string | null
  completed_at?: string | null
  validated_at?: string | null
  validated_by?: number | null
  notes?: string | null
  /** Réf. labo par groupe d'articles et année (ex. 0001/ID/2026), attribuée à la réception du jalon. */
  lab_reference?: string | null
  /** Natures des échantillons saisies par le technicien (une étiquette par échantillon). */
  sample_natures?: string[] | null
  pv_numbers?: string[] | null
  quantity_unit?: string | null
  quantity_count?: number | null
  reception_generated_at?: string | null
  ordered_quantity?: number
  received_quantity?: number
  remaining_quantity?: number
  is_conform?: boolean | null
  no_fold_required?: boolean
  jalon_context?: { id: string; label: string; code?: string | null } | null
  samples?: MissionTaskSample[]
  assignedUser?: { id: number; name: string; email?: string }
  ordreMissionLigne?: OrdreMissionLigne & {
    ordreMission?: OrdreMission
    article?: { id: number; code: string; libelle: string; unite?: string | null }
    articleAction?: ArticleAction & { measure_configs?: ActionMeasureConfig[] }
  }
  measures?: TaskMeasure[]
  result?: TaskResult | null
}

export interface MissionTaskSample {
  id: number
  fold_number?: string | null
  transco_number?: string | null
  description?: string | null
  sample_type?: string | null
  received_at?: string | null
  task_id?: number | null
  bon_commande_ligne_id?: number | null
  status?: string | null
  /** Mission terrain qui a produit ce FOLD (PV, statut). */
  task?: { id: number; unique_number?: string | null; statut?: string | null; pv_numbers?: string[] | null } | null
  pivot?: { forced?: boolean }
}

type MissionTaskApiRaw = Record<string, unknown>

function asRecord(value: unknown): MissionTaskApiRaw | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as MissionTaskApiRaw)
    : undefined
}

/** Laravel sérialise les relations en snake_case — normalise pour le front camelCase. */
export function normalizeMissionTask(raw: MissionTaskApiRaw): MissionTask {
  const ligneRaw = asRecord(raw.ordreMissionLigne ?? raw.ordre_mission_ligne)
  let ordreMissionLigne: MissionTask['ordreMissionLigne']

  if (ligneRaw) {
    const omRaw = asRecord(ligneRaw.ordreMission ?? ligneRaw.ordre_mission)
    const articleActionRaw = asRecord(ligneRaw.articleAction ?? ligneRaw.article_action)
    const articleRaw = asRecord(ligneRaw.article)

    ordreMissionLigne = {
      ...(ligneRaw as unknown as OrdreMissionLigne),
      ordreMission: omRaw
        ? ({
            ...(omRaw as unknown as OrdreMission),
            client: asRecord(omRaw.client) as OrdreMission['client'],
            site: asRecord(omRaw.site) as OrdreMission['site'],
            dossier: asRecord(omRaw.dossier) as OrdreMission['dossier'],
            bonCommande: (() => {
              const bc = asRecord(omRaw.bonCommande ?? omRaw.bon_commande)
              if (!bc) return undefined
              return {
                ...(bc as unknown as NonNullable<OrdreMission['bonCommande']>),
                dossier: asRecord(bc.dossier) as OrdreMission['dossier'],
              }
            })(),
          } as OrdreMission)
        : undefined,
      article: articleRaw as { id: number; code: string; libelle: string; unite?: string | null } | undefined,
      articleAction: articleActionRaw
        ? ({
            ...(articleActionRaw as unknown as ArticleAction),
            measure_configs: (articleActionRaw.measure_configs
              ?? articleActionRaw.measureConfigs) as ActionMeasureConfig[] | undefined,
          })
        : undefined,
    }
  }

  const measuresRaw = Array.isArray(raw.measures) ? raw.measures : []
  const measures = measuresRaw.map((m) => {
    const row = asRecord(m) ?? {}
    const cfg = asRecord(row.measure_config ?? row.measureConfig)
    return {
      ...(row as unknown as TaskMeasure),
      measure_config: cfg as ActionMeasureConfig | undefined,
    }
  })

  const resultRaw = asRecord(raw.result)
  const validatedBy = resultRaw
    ? asRecord(resultRaw.validatedBy ?? resultRaw.validated_by)
    : undefined

  return {
    ...(raw as unknown as MissionTask),
    assignedUser: (asRecord(raw.assignedUser ?? raw.assigned_user) ?? undefined) as MissionTask['assignedUser'],
    ordreMissionLigne,
    measures,
    result: resultRaw
      ? ({
          ...(resultRaw as unknown as TaskResult),
          validatedBy: validatedBy as TaskResult['validatedBy'],
        })
      : raw.result === null
        ? null
        : undefined,
  }
}

function normalizeMissionTasks(rows: MissionTaskApiRaw[]): MissionTask[] {
  return rows.map(normalizeMissionTask)
}

export type GeocodeResult = {
  label: string
  lat: number | null
  lon: number | null
  road: string | null
  house_number: string | null
  postcode: string | null
  city: string | null
}

export const geocodeApi = {
  search: (query: string) => api<GeocodeResult[]>(`/geocode/search?q=${encodeURIComponent(query)}`),
}

export const missionTasksApi = {
  list: async (params?: { assigned_user_id?: number; statut?: string; type?: string; ordre_mission_id?: number; dossier_id?: number; date_from?: string; date_to?: string }) => {
    const s = params ? new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)])).toString() : ''
    const rows = await api<MissionTaskApiRaw[]>(`/mission-tasks${s ? `?${s}` : ''}`)
    return normalizeMissionTasks(rows)
  },
  laboBoard: async (params?: { user_id?: number; statut?: string }) => {
    const s = params ? new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)])).toString() : ''
    const rows = await api<MissionTaskApiRaw[]>(`/mission-tasks/labo${s ? `?${s}` : ''}`)
    return normalizeMissionTasks(rows)
  },
  terrainBoard: async (params?: { user_id?: number; type?: string; statut?: string; active_only?: boolean }) => {
    const s = params ? new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)])).toString() : ''
    const rows = await api<MissionTaskApiRaw[]>(`/mission-tasks/terrain${s ? `?${s}` : ''}`)
    return normalizeMissionTasks(rows)
  },
  terrainMeasuresBoard: async (params?: {
    user_id?: number
    type?: string
    statut?: string
    dossier_id?: number
    date_from?: string
    date_to?: string
    search?: string
  }) => {
    const s = params ? new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)])).toString() : ''
    const rows = await api<MissionTaskApiRaw[]>(`/mission-tasks/terrain/measures${s ? `?${s}` : ''}`)
    return normalizeMissionTasks(rows)
  },
  terrainHistory: async (params?: {
    user_id?: number
    type?: string
    statut?: string
    dossier_id?: number
    date_from?: string
    date_to?: string
    search?: string
  }) => {
    const s = params ? new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)])).toString() : ''
    const rows = await api<MissionTaskApiRaw[]>(`/mission-tasks/terrain/history${s ? `?${s}` : ''}`)
    return normalizeMissionTasks(rows)
  },
  get: async (id: number) => normalizeMissionTask(await api<MissionTaskApiRaw>(`/mission-tasks/${id}`)),
  update: async (id: number, body: Partial<MissionTask>) =>
    normalizeMissionTask(await api<MissionTaskApiRaw>(`/mission-tasks/${id}`, { method: 'PUT', body: JSON.stringify(body) })),
  bulkValidate: (body: { task_ids: number[]; is_conform?: boolean; conclusion?: string }) =>
    api<{ validated: number[]; skipped: { id: number; numero: string; motif: string }[] }>('/mission-tasks/bulk-validate', { method: 'POST', body: JSON.stringify(body) }),
  closeReception: async (id: number, body: { pv_numbers: string[]; quantity_unit: string; quantity_count: number; sample_natures?: string[] }) => {
    const result = await api<{ task: MissionTaskApiRaw; samples_created: number; remaining_quantity: number }>(`/mission-tasks/${id}/close-reception`, { method: 'POST', body: JSON.stringify(body) })
    return { ...result, task: normalizeMissionTask(result.task) }
  },
  duplicate: async (id: number) =>
    normalizeMissionTask(await api<MissionTaskApiRaw>(`/mission-tasks/${id}/duplicate`, { method: 'POST' })),
  submitMeasures: async (id: number, measures: Array<{ measure_config_id: number; value?: string; value_numeric?: number; attachment_path?: string }>) =>
    normalizeMissionTask(await api<MissionTaskApiRaw>(`/mission-tasks/${id}/measures`, { method: 'POST', body: JSON.stringify({ measures }) })),
  validate: async (id: number, body: { is_conform: boolean; value_final?: number; conclusion?: string; observations?: string; rapport_path?: string }) =>
    normalizeMissionTask(await api<MissionTaskApiRaw>(`/mission-tasks/${id}/validate`, { method: 'POST', body: JSON.stringify(body) })),
  delete: (id: number) => api<void>(`/mission-tasks/${id}`, { method: 'DELETE' }),
  availableSamples: (id: number, force?: boolean) =>
    api<MissionTaskSample[]>(`/mission-tasks/${id}/available-samples${force ? '?force=1' : ''}`),
  attachSamples: async (id: number, sampleIds: number[], forced?: boolean) =>
    normalizeMissionTask(await api<MissionTaskApiRaw>(`/mission-tasks/${id}/samples`, {
      method: 'POST',
      body: JSON.stringify({ sample_ids: sampleIds, forced: forced || undefined }),
    })),
  detachSample: async (id: number, sampleId: number) =>
    normalizeMissionTask(await api<MissionTaskApiRaw>(`/mission-tasks/${id}/samples/${sampleId}`, { method: 'DELETE' })),
}

// ── Planning & Stock ───────────────────────────────────────────────────────
export interface PlanningHuman {
  id: number
  user_id: number
  mission_task_id?: number | null
  date_debut: string
  date_fin: string
  heure_debut?: string | null
  heure_fin?: string | null
  type_evenement: 'tache' | 'conge' | 'formation' | 'absent' | 'autre'
  notes?: string | null
  user?: { id: number; name: string; email?: string }
  missionTask?: { id: number; statut: string }
}

export interface PlanningEquipmentSlot {
  id: number
  equipment_id: number
  mission_task_id?: number | null
  user_id?: number | null
  date_debut: string
  date_fin: string
  type_evenement: 'utilisation' | 'maintenance' | 'indispo' | 'autre'
  notes?: string | null
  equipment?: { id: number; name: string; code?: string }
  missionTask?: { id: number; statut: string }
  user?: { id: number; name: string }
}

export interface StockPersonnel {
  id: number
  user_id: number
  date_debut: string
  date_fin: string
  motif: 'conge' | 'maladie' | 'formation' | 'autre'
  is_validated: boolean
  notes?: string | null
  user?: { id: number; name: string }
}

export interface StockEquipmentEntry {
  id: number
  equipment_id: number
  date_debut: string
  date_fin: string
  motif: 'maintenance' | 'panne' | 'calibration' | 'autre'
  is_validated: boolean
  notes?: string | null
  equipment?: { id: number; name: string; code?: string }
}

export type PlanningTerrainBcSlot = {
  id: number
  user_id: number
  date_debut: string
  date_fin: string
  notes?: string | null
  user?: { id: number; name: string }
  bon_commande_ligne?: {
    id: number
    libelle: string
    bon_commande?: { id: number; numero: string; dossier_id: number }
  }
}

export interface PlanningOverview {
  events: PlanningEvent[]
  humans: PlanningHuman[]
  equipments: PlanningEquipmentSlot[]
  stock_personnels: StockPersonnel[]
  stock_equipments: StockEquipmentEntry[]
  terrain_bc?: PlanningTerrainBcSlot[]
}

export interface PlanningEvent {
  id: number
  source_type: string
  source_id: number
  user_id: number | null
  equipment_id: number | null
  mission_task_id: number | null
  bon_commande_ligne_id: number | null
  dossier_id: number | null
  ordre_mission_id: number | null
  date_debut: string
  date_fin: string
  type_evenement: string
  notes: string | null
  is_validated?: boolean
  user?: { id: number; name: string } | null
  equipment?: { id: number; name: string; code?: string } | null
  mission_task?: {
    id: number
    unique_number?: string | null
    statut?: 'todo' | 'in_progress' | 'paused' | 'frozen' | 'rescheduled' | 'done' | 'validated' | 'rejected'
    ordre_mission_ligne?: {
      id: number
      libelle: string
      ordre_mission?: {
        id: number
        numero: string
        bon_commande_id: number | null
        client?: { id: number; name: string } | null
        site?: { id: number; name: string } | null
      } | null
    } | null
  } | null
  bon_commande_ligne?: {
    id: number
    libelle: string
    bon_commande?: {
      id: number
      numero: string
      dossier?: { id: number; reference: string; client?: { id: number; name: string } | null; site?: { id: number; name: string } | null } | null
    } | null
  } | null
}

export const planningApi = {
  overview: (from?: string, to?: string) => {
    const s = new URLSearchParams()
    if (from) s.set('from', from)
    if (to) s.set('to', to)
    return api<PlanningOverview>(`/planning/overview${s.toString() ? `?${s}` : ''}`)
  },
  humans: {
    list: (params?: { from?: string; to?: string; user_id?: number }) => {
      const s = params ? new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)])).toString() : ''
      return api<PlanningHuman[]>(`/planning/humans${s ? `?${s}` : ''}`)
    },
    create: (body: Partial<PlanningHuman>) =>
      api<PlanningHuman>('/planning/humans', { method: 'POST', body: JSON.stringify(body) }),
    delete: (id: number) =>
      api<void>(`/planning/humans/${id}`, { method: 'DELETE' }),
  },
  equipments: {
    list: (params?: { from?: string; to?: string; equipment_id?: number }) => {
      const s = params ? new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)])).toString() : ''
      return api<PlanningEquipmentSlot[]>(`/planning/equipments${s ? `?${s}` : ''}`)
    },
    create: (body: Partial<PlanningEquipmentSlot>) =>
      api<PlanningEquipmentSlot>('/planning/equipments', { method: 'POST', body: JSON.stringify(body) }),
    delete: (id: number) =>
      api<void>(`/planning/equipments/${id}`, { method: 'DELETE' }),
  },
  stockPersonnel: {
    list: (params?: { from?: string; to?: string; user_id?: number }) => {
      const s = params ? new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)])).toString() : ''
      return api<StockPersonnel[]>(`/planning/stock/personnel${s ? `?${s}` : ''}`)
    },
    create: (body: Partial<StockPersonnel>) =>
      api<StockPersonnel>('/planning/stock/personnel', { method: 'POST', body: JSON.stringify(body) }),
    delete: (id: number) =>
      api<void>(`/planning/stock/personnel/${id}`, { method: 'DELETE' }),
  },
  stockEquipment: {
    list: (params?: { from?: string; to?: string; equipment_id?: number }) => {
      const s = params ? new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)])).toString() : ''
      return api<StockEquipmentEntry[]>(`/planning/stock/equipment${s ? `?${s}` : ''}`)
    },
    create: (body: Partial<StockEquipmentEntry>) =>
      api<StockEquipmentEntry>('/planning/stock/equipment', { method: 'POST', body: JSON.stringify(body) }),
    delete: (id: number) =>
      api<void>(`/planning/stock/equipment/${id}`, { method: 'DELETE' }),
  },
}

// ── Notes de frais ────────────────────────────────────────────────────────────

export const EXPENSE_CATEGORIES = ['Essence', 'Hotel', 'Voyage', 'Repas', 'Peage', 'Parking', 'Divers'] as const
export type ExpenseCategory = typeof EXPENSE_CATEGORIES[number]

export const EXPENSE_PAYMENT_METHODS = ['especes', 'cb', 'virement', 'cheque', 'autre'] as const
export type ExpensePaymentMethod = typeof EXPENSE_PAYMENT_METHODS[number]

export const EXPENSE_PAYMENT_METHOD_LABELS: Record<ExpensePaymentMethod, string> = {
  especes: 'Espèces',
  cb: 'Carte bancaire',
  virement: 'Virement',
  cheque: 'Chèque',
  autre: 'Autre',
}

export const EXPENSE_TRANSPORT_TYPES = ['voiture', 'moto', 'velo', 'transports_commun', 'autre'] as const
export type ExpenseTransportType = typeof EXPENSE_TRANSPORT_TYPES[number]

export interface ExpenseLine {
  id: number
  expense_report_id: number
  user_id: number
  user?: { id: number; name: string }
  category: ExpenseCategory
  amount: number
  payment_method?: ExpensePaymentMethod | null
  date: string
  description?: string
  receipt_path?: string | null
  receipt_filename?: string | null
  lieu_depart?: string | null
  lieu_arrivee?: string | null
  distance_km?: number | null
  taux_km?: number | null
  type_transport?: ExpenseTransportType | null
  is_validated?: boolean
  created_at: string
  updated_at: string
}

export function isExpenseDeplacementLine(line: Pick<ExpenseLine, 'category' | 'distance_km'>): boolean {
  return line.category === 'Voyage' && line.distance_km != null
}

export type ExpenseReportStatut = 'brouillon' | 'soumis' | 'valide' | 'rembourse' | 'rejete'

export const EXPENSE_STATUT_LABELS: Record<ExpenseReportStatut, string> = {
  brouillon: 'Brouillon',
  soumis: 'Soumis',
  valide: 'Validé',
  rembourse: 'Remboursé',
  rejete: 'Rejeté',
}

export const EXPENSE_STATUT_OPTIONS: { value: ExpenseReportStatut; label: string }[] = (
  Object.entries(EXPENSE_STATUT_LABELS) as [ExpenseReportStatut, string][]
).map(([value, label]) => ({ value, label }))

export interface ExpenseReport {
  id: number
  unique_number: string
  ordre_mission_id?: number | null
  user_id?: number | null
  user?: { id: number; name: string }
  ordre_mission?: {
    id: number
    unique_number?: string
    numero: string
    type: string
    statut: string
    dossier?: { id: number; reference?: string; titre?: string }
    client?: { id: number; name: string }
    site?: { id: number; nom?: string; name?: string }
  }
  statut: ExpenseReportStatut
  notes?: string
  private_notes?: string
  advance_amount?: number | null
  lines_count?: number
  lines_validated_count?: number
  created_by?: number
  created_by_user?: { id: number; name: string }
  validated_by?: number
  validated_by_user?: { id: number; name: string }
  validated_at?: string
  total?: number
  lines?: ExpenseLine[]
  created_at: string
  updated_at: string
}

export const expenseReportsApi = {
  eligibleOMs: () => api<OrdreMission[]>('/expense-reports/eligible-oms'),

  list: (params?: { statut?: string; ordre_mission_id?: number; search?: string; page?: number } & ListQueryParams) => {
    const q = new URLSearchParams()
    if (params?.statut) q.set('statut', params.statut)
    if (params?.ordre_mission_id != null) q.set('ordre_mission_id', String(params.ordre_mission_id))
    if (params?.search) q.set('search', params.search)
    if (params?.page != null) q.set('page', String(params.page))
    appendListParams(q, params)
    const s = q.toString()
    return api<LaravelPaginator<ExpenseReport>>(`/expense-reports${s ? `?${s}` : ''}`)
  },

  get: (id: number) => api<ExpenseReport>(`/expense-reports/${id}`),

  create: (body: { ordre_mission_id?: number | null; user_id?: number | null; notes?: string }) =>
    api<ExpenseReport>('/expense-reports', { method: 'POST', body: JSON.stringify(body) }),

  update: (id: number, body: Partial<Pick<ExpenseReport, 'statut' | 'notes' | 'private_notes' | 'advance_amount'>>) =>
    api<ExpenseReport>(`/expense-reports/${id}`, { method: 'PUT', body: JSON.stringify(body) }),

  sendEmail: (id: number, body: {
    recipient_email: string
    recipient_name?: string
    message?: string
    pdf_template_id?: number
  }) =>
    api<{ message: string }>(`/expense-reports/${id}/send-email`, { method: 'POST', body: JSON.stringify(body) }),

  delete: (id: number) => api<void>(`/expense-reports/${id}`, { method: 'DELETE' }),

  addLine: (reportId: number, body: Omit<ExpenseLine, 'id' | 'expense_report_id' | 'created_at' | 'updated_at'>) =>
    api<ExpenseLine>(`/expense-reports/${reportId}/lines`, { method: 'POST', body: JSON.stringify(body) }),

  updateLine: (reportId: number, lineId: number, body: Partial<ExpenseLine>) =>
    api<ExpenseLine>(`/expense-reports/${reportId}/lines/${lineId}`, { method: 'PUT', body: JSON.stringify(body) }),

  deleteLine: (reportId: number, lineId: number) =>
    api<void>(`/expense-reports/${reportId}/lines/${lineId}`, { method: 'DELETE' }),

  async uploadLineReceipt(reportId: number, lineId: number, file: File): Promise<ExpenseLine> {
    const token = getToken()
    const fd = new FormData()
    fd.append('file', file)
    const path = `/expense-reports/${reportId}/lines/${lineId}/receipt`
    const res = await fetch(`${API_BASE}${path}`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}`, Accept: 'application/json' } : { Accept: 'application/json' },
      body: fd,
    })
    if (res.status === 401) {
      handleApiUnauthorized(path, Boolean(token))
    }
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error((data as { message?: string }).message || `Erreur ${res.status}`)
    return data as ExpenseLine
  },

  async downloadLineReceipt(reportId: number, lineId: number, filename: string): Promise<void> {
    const token = getToken()
    const path = `/expense-reports/${reportId}/lines/${lineId}/receipt`
    const res = await fetch(`${API_BASE}${path}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
    if (res.status === 401) {
      handleApiUnauthorized(path, Boolean(token))
    }
    if (!res.ok) throw new Error('Justificatif introuvable')
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    a.click()
    URL.revokeObjectURL(url)
  },

  deleteLineReceipt: (reportId: number, lineId: number) =>
    api<ExpenseLine>(`/expense-reports/${reportId}/lines/${lineId}/receipt`, { method: 'DELETE' }),
}

// ─── Lab Reports ────────────────────────────────────────────────────────────

export type LabReportSection = {
  id: number
  report_id: number
  sample_id: number | null
  essai_article_id: number | null
  technician_id: number | null
  equipment_id: number | null
  ordre: number
  performed_at: string | null
  temperature_c: number | null
  humidity_pct: number | null
  data: Record<string, unknown> | null
  conformity: 'conforme' | 'non_conforme' | 'en_attente'
  conclusion: string | null
  essai_article?: { id: number; code: string; libelle: string; normes?: string[] }
  sample?: { id: number; fold_number: string }
  technician?: { id: number; name: string }
}

export type LabReport = {
  id: number
  number: string
  bc_id: number | null
  dossier_id: number | null
  client_id: number | null
  site_id: number | null
  agency_id: number | null
  technician_id: number | null
  validator_id: number | null
  status: 'brouillon' | 'en_validation' | 'valide' | 'signe' | 'emis'
  title: string
  conclusion: string | null
  notes_internes: string | null
  signed_at: string | null
  emitted_at: string | null
  sections?: LabReportSection[]
  technician?: { id: number; name: string }
  validator?: { id: number; name: string }
  dossier?: { id: number; reference: string; titre?: string | null }
  bc?: { id: number; numero: string } | null
  client?: { id: number; name: string } | null
  created_at: string
}

export const labReportsApi = {
  list: (params?: { status?: string; bc_id?: number; search?: string; page?: number; per_page?: number } & ListQueryParams) => {
    const q = new URLSearchParams()
    if (params?.status) q.set('status', params.status)
    if (params?.bc_id) q.set('bc_id', String(params.bc_id))
    if (params?.search?.trim()) q.set('search', params.search.trim())
    if (params?.page) q.set('page', String(params.page))
    if (params?.per_page) q.set('per_page', String(params.per_page))
    appendListParams(q, params)
    const s = q.toString()
    return api<LaravelPaginator<LabReport>>(`/lab-reports${s ? `?${s}` : ''}`)
  },
  get: (id: number) => api<LabReport>(`/lab-reports/${id}`),
  create: (body: Partial<LabReport> & { title: string }) =>
    api<LabReport>('/lab-reports', { method: 'POST', body: JSON.stringify(body) }),
  update: (id: number, body: Partial<LabReport>) =>
    api<LabReport>(`/lab-reports/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  transition: (id: number, status: string) =>
    api<LabReport>(`/lab-reports/${id}/transition`, { method: 'POST', body: JSON.stringify({ status }) }),
  addSection: (id: number, body: Partial<LabReportSection>) =>
    api<LabReportSection>(`/lab-reports/${id}/sections`, { method: 'POST', body: JSON.stringify(body) }),
  updateSection: (id: number, sid: number, body: Partial<LabReportSection>) =>
    api<LabReportSection>(`/lab-reports/${id}/sections/${sid}`, { method: 'PUT', body: JSON.stringify(body) }),
  removeSection: (id: number, sid: number) =>
    api<void>(`/lab-reports/${id}/sections/${sid}`, { method: 'DELETE' }),
  delete: (id: number) => api<void>(`/lab-reports/${id}`, { method: 'DELETE' }),
}

// ─── Agences (internes BDC) ──────────────────────────────────────────────────

export type Agency = {
  id: number
  name: string
  code: string
  address: string | null
  city: string | null
  phone: string | null
  email: string | null
  is_siege: boolean
  active: boolean
  users_count?: number
}

export const agencesApi = {
  list: async () => {
    const res = await api<LaravelPaginator<Agency> | Agency[]>('/agences?per_page=200')
    return Array.isArray(res) ? res : res.data
  },
  get: (id: number) => api<Agency>(`/agences/${id}`),
  create: (body: Partial<Agency>) => api<Agency>('/agences', { method: 'POST', body: JSON.stringify(body) }),
  update: (id: number, body: Partial<Agency>) => api<Agency>(`/agences/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  delete: (id: number) => api<void>(`/agences/${id}`, { method: 'DELETE' }),
  assignUser: (agencyId: number, userId: number) => api<void>(`/agences/${agencyId}/assign-user`, { method: 'POST', body: JSON.stringify({ user_id: userId }) }),
  users: (agencyId: number) => api<{ id: number; name: string; email: string; role: string }[]>(`/agences/${agencyId}/users`),
}

// ─── Rapport BC ──────────────────────────────────────────────────────────────

export type RapportBCVersion = {
  id: number
  version_number: number
  /** upload (dépôt libre), source (rapport joint par le responsable), final (page de garde + rapport) */
  kind?: 'upload' | 'source' | 'final'
  original_filename: string | null
  file_size: number | null
  file_hash: string | null
  upload_notes: string | null
  has_file: boolean
  uploaded_by: { id: number; name: string } | null
  created_at: string
}

export type RapportBC = {
  id: number
  numero: string
  titre: string | null
  statut: string
  /** Droits issus du circuit de validation paramétré (parametre = false : comportement d'origine). */
  circuit?: { parametre: boolean; statut_label: string; modification: boolean; impression: boolean; transitions: Array<{ code: string; libelle: string }> | null }
  notes: string | null
  bon_commande_id: number
  bon_commande: { id: number; numero: string } | null
  created_by: { id: number; name: string } | null
  taches_count?: number
  tache_ids?: number[]
  versions: RapportBCVersion[]
  latest_version?: RapportBCVersion | null
  created_at: string
  updated_at: string
  /** Signalétique (rapport de mission) */
  ordre_mission_id?: number | null
  ordre_mission?: { id: number; numero: string; type: string } | null
  jalon_article_id?: number | null
  jalon?: { id: number; code: string; libelle: string; groupe_code: string | null; groupe_libelle: string | null } | null
  numero_pv?: string | null
  reference_labo?: string | null
  charge_affaires_id?: number | null
  charge_affaires?: { id: number; name: string } | null
  page_garde_type?: string | null
  reference_rapport?: string | null
  ref_groupe_code?: string | null
  client?: { id: number; name: string } | null
  chantier?: { id: number; name: string } | null
  jalon_label?: string | null
  mission_task_id?: number | null
}

/** Champs de signalétique modifiables d'un rapport de mission. */
export type RapportBCSignaletique = {
  ordre_mission_id?: number | null
  jalon_article_id?: number | null
  numero_pv?: string | null
  reference_labo?: string | null
  charge_affaires_id?: number | null
  page_garde_type?: string | null
  ref_groupe_code?: string | null
  reference_rapport?: string | null
}

export type RapportBCOrdreMissionOption = {
  id: number
  numero: string
  type: string
  statut: string
  bon_commande: { id: number; numero: string } | null
  client: { id: number; name: string } | null
  chantier: { id: number; name: string } | null
  centre_code: string | null
}

export type RapportBCSignaletiqueOptions = {
  ordres_mission: RapportBCOrdreMissionOption[]
  charges_affaires: Array<{ id: number; name: string; initiales: string }>
  page_garde_types: Array<{ value: string; label: string }>
}

export type RapportBCJalonOption = {
  id: number
  code: string
  libelle: string
  groupe_code: string | null
  groupe_libelle: string | null
  suggested: boolean
}

export type RapportBCTask = {
  id: number
  measurements_count?: number
  libelle: string | null
  statut: string
  planned_date: string | null
  completed_at: string | null
  assigned_user: { id: number; name: string } | null
  created_at: string
}

export type RapportBCBonCommande = {
  id: number
  numero: string
  statut: string
  client_id: number
  client: { id: number; name: string } | null
  dossier_id?: number | null
  dossier?: { id: number; reference: string } | null
  rapport_b_cs_count: number
  finished_tasks_count: number
  created_at: string
}

export type RapportBCSuivi = {
  id: number
  type: 'note' | 'statut_change' | 'upload' | 'validation'
  message: string
  statut_from: string | null
  statut_to: string | null
  user: { id: number; name: string } | null
  created_at: string
}

export const rapportBCApi = {
  list: (params?: { q?: string; statut?: string }) => {
    const qs = params ? '?' + new URLSearchParams(Object.entries(params).filter(([, v]) => v) as [string, string][]).toString() : ''
    return api<RapportBC[]>(`/rapport-bc${qs}`)
  },
  statuts: () => api<string[]>('/rapport-bc/statuts'),
  updateStatuts: (statuts: string[]) =>
    api<string[]>('/rapport-bc/statuts', { method: 'PUT', body: JSON.stringify({ statuts }) }),
  listBCs: () => api<RapportBCBonCommande[]>('/rapport-bc/bons-commande'),
  bcTaches: (bcId: number) => api<RapportBCTask[]>(`/rapport-bc/bons-commande/${bcId}/taches`),
  listByBc: (bcId: number) => api<RapportBC[]>(`/rapport-bc/bons-commande/${bcId}`),
  create: (bcId: number, body: { titre?: string; statut?: string; notes?: string; tache_ids?: number[] } & RapportBCSignaletique) =>
    api<RapportBC>(`/rapport-bc/bons-commande/${bcId}`, { method: 'POST', body: JSON.stringify(body) }),
  signaletiqueOptions: () => api<RapportBCSignaletiqueOptions>('/rapport-bc/signaletique-options'),
  jalons: (params: { ordre_mission_id?: number | null; bon_commande_id?: number | null }) => {
    const q = new URLSearchParams()
    if (params.ordre_mission_id) q.set('ordre_mission_id', String(params.ordre_mission_id))
    if (params.bon_commande_id) q.set('bon_commande_id', String(params.bon_commande_id))
    return api<RapportBCJalonOption[]>(`/rapport-bc/jalons?${q.toString()}`)
  },
  referencePreview: (params: {
    rapport_id?: number | null
    bon_commande_id?: number | null
    ordre_mission_id?: number | null
    jalon_article_id?: number | null
    charge_affaires_id?: number | null
    ref_groupe_code?: string | null
  }) => {
    const q = new URLSearchParams()
    Object.entries(params).forEach(([k, v]) => { if (v !== null && v !== undefined && v !== '') q.set(k, String(v)) })
    return api<{ reference: string | null; missing: string[]; parts: { centre: string | null; initiales: string | null; groupe: string | null } }>(
      `/rapport-bc/reference-preview?${q.toString()}`,
    )
  },
  /** Rapport de la tâche + n° PV et réf. labo repris des autres tâches de l'opération. */
  byTask: (taskId: number) =>
    api<{ rapport: RapportBC | null; numero_pv: string | null; reference_labo: string | null }>(`/rapport-bc/by-task/${taskId}`),
  sendToReferencement: async (
    taskId: number,
    body: { file?: File | null; titre?: string; numero_pv?: string; reference_labo?: string; page_garde_type?: string },
  ): Promise<RapportBC> => {
    const token = getToken()
    const fd = new FormData()
    if (body.file) fd.append('file', body.file)
    for (const k of ['titre', 'numero_pv', 'reference_labo', 'page_garde_type'] as const) {
      const v = body[k]
      if (v) fd.append(k, v)
    }
    const res = await fetch(`${API_BASE}/mission-tasks/${taskId}/referencement`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}`, Accept: 'application/json' } : { Accept: 'application/json' },
      body: fd,
    })
    if (res.status === 401) handleApiUnauthorized(`/mission-tasks/${taskId}/referencement`, Boolean(token))
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error((data as { message?: string }).message || `Erreur ${res.status}`)
    return data as RapportBC
  },
  referencer: (id: number, body: { charge_affaires_id: number; page_garde_type?: string | null; ref_groupe_code?: string | null }) =>
    api<{ rapport: RapportBC; merged: boolean; message: string | null }>(`/rapport-bc/${id}/referencer`, { method: 'POST', body: JSON.stringify(body) }),
  pageGardeUrl: (id: number) => `/api/rapport-bc/${id}/page-garde`,
  /** Ouvre (PDF dans un nouvel onglet) ou télécharge un fichier du rapport avec le jeton de session. */
  /**
   * Ouvre (nouvel onglet), télécharge ou imprime un fichier du rapport avec le jeton de session.
   * L'onglet est ouvert dès le clic (sinon le navigateur le bloque comme popup) ; l'URL du fichier
   * n'est libérée qu'après coup (la libérer tout de suite annule le téléchargement).
   */
  openFile: async (path: string, filename: string, mode: 'open' | 'download' | 'print' = 'download') => {
    const win = mode === 'open' ? window.open('', '_blank') : null
    try {
      const token = getToken()
      const res = await fetch(`${API_BASE}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      if (res.status === 401) handleApiUnauthorized(path, Boolean(token))
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error((data as { message?: string }).message || `Erreur ${res.status}`)
      }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob.type ? blob : new Blob([blob], { type: 'application/pdf' }))
      setTimeout(() => URL.revokeObjectURL(url), 120_000)
      if (mode === 'open' && win) {
        win.location.href = url
        return
      }
      if (mode === 'print') {
        const frame = document.createElement('iframe')
        frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;'
        frame.src = url
        frame.onload = () => {
          try {
            frame.contentWindow?.focus()
            frame.contentWindow?.print()
          } catch {
            window.open(url, '_blank')
          }
          setTimeout(() => frame.remove(), 120_000)
        }
        document.body.appendChild(frame)
        return
      }
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      a.style.display = 'none'
      document.body.appendChild(a)
      a.click()
      a.remove()
    } catch (e) {
      win?.close()
      window.alert(e instanceof Error ? e.message : 'Fichier indisponible.')
    }
  },
  /** Document complet : page de garde du type choisi + rapport joint, fusionnés (généré à la volée). */
  finalPdfPath: (id: number) => `/rapport-bc/${id}/final-pdf`,
  get: (id: number) => api<RapportBC>(`/rapport-bc/${id}`),
  update: (id: number, body: { titre?: string; statut?: string; notes?: string; tache_ids?: number[] } & RapportBCSignaletique) =>
    api<RapportBC>(`/rapport-bc/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  delete: (id: number) => api<void>(`/rapport-bc/${id}`, { method: 'DELETE' }),
  recap: (id: number) => api<{ rapport: RapportBC; bc_statuts: Record<string, number>; taches: RapportBCTask[] }>(`/rapport-bc/${id}/recap`),
  addTaskMeasurementsPdf: (id: number, taskId: number) =>
    api<RapportBCVersion>(`/rapport-bc/${id}/taches/${taskId}/mesures-pdf`, { method: 'POST' }),
  uploadVersion: async (id: number, file: File, notes?: string): Promise<RapportBCVersion> => {
    const token = getToken()
    const fd = new FormData()
    fd.append('file', file)
    if (notes) fd.append('upload_notes', notes)
    const res = await fetch(`${API_BASE}/rapport-bc/${id}/versions`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}`, Accept: 'application/json' } : { Accept: 'application/json' },
      body: fd,
    })
    if (res.status === 401) handleApiUnauthorized(`/rapport-bc/${id}/versions`, Boolean(token))
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error((data as { message?: string }).message || `Erreur ${res.status}`)
    return data as RapportBCVersion
  },
  downloadVersionUrl: (id: number, versionId: number) => `/api/rapport-bc/${id}/versions/${versionId}/download`,
  deleteVersion: (id: number, versionId: number) => api<RapportBC>(`/rapport-bc/${id}/versions/${versionId}`, { method: 'DELETE' }),
  listSuivis: (id: number) => api<RapportBCSuivi[]>(`/rapport-bc/${id}/suivis`),
  addSuivi: (id: number, message: string) => api<RapportBCSuivi>(`/rapport-bc/${id}/suivis`, { method: 'POST', body: JSON.stringify({ message }) }),
  requestValidation: (id: number, body: { validator_id?: number; message?: string }) =>
    api<RapportBC>(`/rapport-bc/${id}/request-validation`, { method: 'POST', body: JSON.stringify(body) }),
}

/** Fenêtre Opérations (Planification) : un jalon planifié avec ses tâches, son rapport et son BLC. */
export type OperationRow = {
  key: string
  jalon_key: string
  /** Opération = jalon × chaîne d'ordres de mission (OM terrain + OM labo liés par le FOLD). */
  chain_ordre_mission_id?: number
  ordres_mission?: { id: number; numero: string | null }[]
  jalon: { label: string; code: string | null; groupe_code: string | null }
  quantite: number
  unite: string | null
  bon_commande: { id: number; numero: string; date_commande: string | null }
  client: { id: number; name: string } | null
  chantier: { id: number; name: string } | null
  centre_code: string | null
  date: string | null
  taches_total: number
  taches_validees: number
  numero_pv: string | null
  reference_labo: string | null
  reference_rapport: string | null
  rapport: {
    id: number
    numero: string
    statut: string
    reference_rapport: string | null
    page_garde_type: string | null
    download_version_id: number | null
    has_final: boolean
  } | null
  bon_livraison: { id: number; numero: string; statut: string } | null
  etat: 'execute' | 'en_cours' | 'cloture'
  blc_ready: boolean
  blc_blockers: string[]
}

export const operationsApi = {
  list: (params: { client_id?: number | null; date_from?: string; date_to?: string; search?: string }) => {
    const q = new URLSearchParams()
    if (params.client_id) q.set('client_id', String(params.client_id))
    if (params.date_from) q.set('date_from', params.date_from)
    if (params.date_to) q.set('date_to', params.date_to)
    if (params.search?.trim()) q.set('search', params.search.trim())
    const s = q.toString()
    return api<{ data: OperationRow[]; counts: Record<'execute' | 'en_cours' | 'cloture', number> }>(`/operations${s ? `?${s}` : ''}`)
  },
  transformerEnBlc: (keys: string[]) =>
    api<{ id: number; numero: string }>('/operations/blc', { method: 'POST', body: JSON.stringify({ keys }) }),
}

/** Module Facturation (lot 1) : ligne de la fenêtre « Rapports ». */
export type FacturationRapportRow = {
  id: number
  numero: string
  reference_rapport: string | null
  titre: string | null
  statut: string
  jalon_label: string | null
  client: { id: number; name: string } | null
  chantier: { id: number; name: string } | null
  dossier: { id: number; reference: string } | null
  bon_commande: { id: number; numero: string } | null
  devis: { id: number; number: string } | null
  attachements: Array<{ id: number; numero: string; statut: string }>
  factures: Array<{ id: number; number: string; status: string }>
  facture: boolean
}

export type AttachementRapportOption = {
  id: number
  numero: string
  reference_rapport: string | null
  titre: string | null
  statut: string
  numero_pv: string | null
  reference_labo: string | null
  attachements: Array<{ id: number; numero: string; statut: string }>
  selectable: boolean
  selected?: boolean
  motif: string | null
}

export type AttachementJalon = {
  bon_commande_id: number
  bon_commande_numero: string
  quote_number: string | null
  jalon_key: string
  bon_commande_ligne_id: number | null
  label: string
  code: string | null
  quantite_devis: number | null
  unite: string | null
  prix_unitaire_ht: number | null
  rapports: AttachementRapportOption[]
}

export type AttachementPreparation = {
  client: { id: number; name: string }
  chantier: { id: number; name: string } | null
  devis: Array<{ id: number; number: string }>
  bons_commande: Array<{ id: number; numero: string; quote_id: number; reference_bc_client: string | null; date_commande: string | null }>
  jalons: AttachementJalon[]
  contacts: Array<{ id: number; name: string; email: string | null }>
  contact_id: number | null
}

export const facturationApi = {
  rapports: () =>
    api<{ data: FacturationRapportRow[]; counts: { factures: number; non_factures: number } }>('/facturation/rapports'),
  preparerAttachement: (quoteIds: number[]) => {
    const q = new URLSearchParams()
    quoteIds.forEach((id) => q.append('quote_ids[]', String(id)))
    return api<AttachementPreparation>(`/attachements/preparer?${q.toString()}`)
  },
  creerAttachement: (payload: {
    quote_ids: number[]
    contact_id?: number | null
    notes?: string | null
    jalons: Array<{ bon_commande_id: number; jalon_key: string; rapport_ids: number[] }>
  }) => api<{ id: number; numero: string }>('/attachements', { method: 'POST', body: JSON.stringify(payload) }),
  attachements: (params: { statut?: string; agent_id?: number | string } = {}) => {
    const q = new URLSearchParams()
    if (params.statut) q.set('statut', params.statut)
    if (params.agent_id) q.set('agent_id', String(params.agent_id))
    const s = q.toString()
    return api<{ data: AttachementRow[]; responsable: boolean; agents: Array<{ id: number; name: string }> }>(
      `/attachements${s ? `?${s}` : ''}`,
    )
  },
  attachement: (id: number) => api<AttachementFiche>(`/attachements/${id}`),
  preparerFacture: (ids: number[]) => {
    const q = new URLSearchParams()
    ids.forEach((id) => q.append('ids[]', String(id)))
    return api<AttachementFacturePreview>(`/attachements/facture/preparer?${q.toString()}`)
  },
  facturerAttachements: (payload: { ids: number[]; commentaire?: string | null }) =>
    api<{ id: number; number: string; amount_ht: number; amount_ttc: number }>('/attachements/facture', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  attachementEdition: (id: number) => api<AttachementPreparation>(`/attachements/${id}/edition`),
  modifierAttachement: (
    id: number,
    payload: { contact_id?: number | null; agent_id?: number | null; notes?: string | null; commentaire?: string | null },
  ) => api<AttachementFiche>(`/attachements/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  statutAttachement: (id: number, payload: { statut: AttachementStatut; commentaire?: string | null }) =>
    api<AttachementFiche>(`/attachements/${id}/statut`, { method: 'POST', body: JSON.stringify(payload) }),
  referencesAttachement: (
    id: number,
    payload: { commentaire?: string | null; jalons: Array<{ bon_commande_id: number; jalon_key: string; rapport_ids: number[] }> },
  ) => api<AttachementFiche>(`/attachements/${id}/references`, { method: 'PUT', body: JSON.stringify(payload) }),
}

export type AttachementStatut = 'en_cours' | 'envoye' | 'valide' | 'cloture'

export const ATTACHEMENT_STATUT_LABELS: Record<AttachementStatut, string> = {
  en_cours: 'En cours',
  envoye: 'Envoyé',
  valide: 'Validé',
  cloture: 'Clôturé',
}

export type AttachementRow = {
  id: number
  numero: string
  date: string | null
  statut: AttachementStatut
  statut_label: string
  client: { id: number; name: string } | null
  chantier: { id: number; name: string } | null
  dossier: { id: number; reference: string } | null
  montant_ht: number
  montant_tva: number
  montant_ttc: number
  references: string[]
  bons_commande: Array<{
    id: number
    numero: string
    reference_bc_client: string | null
    date_commande: string | null
    quote: { id: number; number: string } | null
  }>
  interlocuteur: { id: number; name: string } | null
  agent: { id: number; name: string } | null
  createur: { id: number; name: string } | null
  factures: Array<{ id: number; number: string; status: string }>
}

export type AttachementFacturePreview = {
  client: { id: number; name: string } | null
  chantier: { id: number; name: string } | null
  attachements: AttachementRow[]
  lignes: Array<{
    label: string
    unite: string | null
    quantite: number
    prix_unitaire_ht: number
    tva_rate: number
    montant_ht: number
    montant_tva: number
    montant_ttc: number
    attachements: string[]
    bons_commande: string[]
    references: string[]
  }>
  montant_ht: number
  montant_tva: number
  montant_ttc: number
}

export type AttachementFicheJalon = {
  bon_commande_id: number
  bon_commande_numero: string | null
  quote_number: string | null
  jalon_key: string
  label: string
  unite: string | null
  quantite: number
  prix_unitaire_ht: number | null
  montant_ht: number
  tva_rate: number
  montant_tva: number
  montant_ttc: number
  references: Array<{ ligne_id: number; rapport_id: number; reference: string }>
}

export type AttachementFiche = AttachementRow & {
  notes: string | null
  statut_bl: string
  jalons: AttachementFicheJalon[]
  historique: Array<{
    id: number
    date: string | null
    user: { id: number; name: string } | null
    action: string
    description: string
    commentaire: string | null
  }>
  contacts: Array<{ id: number; name: string }>
  agents: Array<{ id: number; name: string }>
  droits: { responsable: boolean; modifier: boolean; transitions: AttachementStatut[] }
}

/** Mesure saisie sur l'application mobile (formulaire de mesure d'une commande ou d'un chantier). */
export type MobileMeasureSubmissionRow = {
  id: number
  dossier_kind: 'order' | 'site'
  dossier_id: number
  dossier_label: string
  form_template_id: number
  form_name: string
  submitted_at: string | null
  user: { id: number; name: string } | null
  values: Array<{ key: string; label: string; unit: string | null; value: unknown }>
  photos_count: number
}

export const mobileMeasureSubmissionsApi = {
  list: (params: { kind?: string; search?: string; page?: number; per_page?: number } & ListQueryParams = {}) => {
    const q = new URLSearchParams()
    if (params.kind) q.set('kind', params.kind)
    if (params.search?.trim()) q.set('search', params.search.trim())
    if (params.page) q.set('page', String(params.page))
    if (params.per_page) q.set('per_page', String(params.per_page))
    appendListParams(q, params)
    const s = q.toString()
    return api<{ data: MobileMeasureSubmissionRow[]; current_page: number; last_page: number; total: number }>(
      `/mobile-measure-submissions${s ? `?${s}` : ''}`,
    )
  },
}

/* ——— Module « Essai de compactage » ——— */
export type CompactageCalcul = Record<'volume_trou' | 'masse_humide' | 'masse_seche' | 'masse_eau' | 'teneur_eau' | 'masse_volumique_humide' | 'masse_volumique_seche'
  | 'pourcentage_20mm' | 'masse_volumique_proctor' | 'masse_volumique_corrigee' | 'indice_compactage', number | null>
export type CompactagePoint = { id?: number; ordre: number; numero: string; point_implantation: string | null; implantation: string | null; nature: string | null; mesures: Record<string, number | string | null>; calcul: CompactageCalcul }
export type CompactagePvResume = {
  id: number
  numero_pv: string
  reference_labo: string | null
  date_prelevement: string | null
  situation: string
  client: { id: number; name: string } | null
  chantier: { id: number; name: string } | null
  entreprise: string | null
  technicien: { id: number; name: string } | null
  centre: { id: number; code: string } | null
  proctor: { id: number | null; reference: string | null; sigle: string | null; norme: string | null; masse_volumique: number | null; teneur_eau: number | null }
  nombre_points: number
  complet: boolean
  statut: string | null
  statut_label: string
  signe: boolean
  cloture: boolean
}
export type CompactagePv = CompactagePvResume & {
  code_client: string | null
  date_emission: string | null
  notes: string | null
  compactage_commentaire_id: number | null
  commentaire_code: string | null
  points_commentaire: string[]
  commentaire: string | null
  commentaire_manuel: boolean
  points: CompactagePoint[]
  droits: { modifier: boolean; imprimer: boolean; traiter: boolean; transitions: Array<{ code: string; libelle: string }> }
  signataires: Record<'page1' | 'page2', { fonction: string; nom: string; date_depot: string; signature?: string; qr: string | null }>
  historique: Array<{ id: number; action: string; de: string | null; vers: string | null; detail: string | null; par: string | null; le: string | null }>
}
export type CompactagePvPayload = Partial<{
  numero_pv: string; date_prelevement: string; date_emission: string | null; situation: string; client_id: number | null; site_id: number | null
  entreprise: string | null; technicien_id: number | null; lab_centre_group_id: number | null; proctor_pv_id: number | null; notes: string | null
  compactage_commentaire_id: number | null; points_commentaire: string[]; commentaire: string | null
  points: Array<{ point_implantation: string | null; implantation: string | null; nature: string | null; mesures: Record<string, number | null> }>
}>
export type CompactageCommentaire = { id: number; code: string; libelle: string; actif: boolean }
export type CompactageOptions = {
  mesures: string[]
  commentaires: CompactageCommentaire[]
  techniciens: Array<{ id: number; name: string }>
  centres: Array<{ id: number; code: string; name: string }>
  statuts: Array<{ value: string; label: string }>
  peut_configurer: boolean
}
const compactageQuery = (params: Record<string, string | undefined>) => {
  const q = new URLSearchParams()
  Object.entries(params).forEach(([k, v]) => { if (v) q.set(k, v) })
  const s = q.toString()
  return s ? `?${s}` : ''
}
export const compactageApi = {
  options: () => api<CompactageOptions>('/compactage/options'),
  pvs: (params: { client_id?: string; du?: string; au?: string; numero?: string } = {}) => api<{ data: CompactagePvResume[] }>(`/compactage/pvs${compactageQuery(params)}`),
  pv: (id: number) => api<CompactagePv>(`/compactage/pvs/${id}`),
  creer: (payload: CompactagePvPayload) => api<CompactagePv>('/compactage/pvs', { method: 'POST', body: JSON.stringify(payload) }),
  modifier: (id: number, payload: CompactagePvPayload) => api<CompactagePv>(`/compactage/pvs/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  supprimer: (id: number) => api<{ ok: boolean }>(`/compactage/pvs/${id}`, { method: 'DELETE' }),
  statut: (id: number, vers: string, note?: string) => api<CompactagePv>(`/compactage/pvs/${id}/statut`, { method: 'POST', body: JSON.stringify({ vers, note: note || null }) }),
  rapports: (params: { onglet: string; statut?: string; numero?: string; du?: string; au?: string }) =>
    api<{ data: CompactagePvResume[]; statuts: Array<{ value: string; label: string }> }>(`/compactage/rapports${compactageQuery(params)}`),
  suivant: (ids: number[]) => api<{ traites: Array<{ id: number; reference: string; de: string; vers: string }>; refus: Array<{ id: number; reference: string; message: string }> }>(
    '/compactage/rapports/suivant', { method: 'POST', body: JSON.stringify({ ids }) }),
  commentaires: () => api<{ data: CompactageCommentaire[] }>('/compactage/commentaires'),
  modifierCommentaire: (id: number, payload: { libelle: string; actif: boolean }) => api<CompactageCommentaire>(`/compactage/commentaires/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
}

/* ——— Module « Essai Proctor » ——— */
export type ProctorCalculLigne = {
  masse_sol_humide: number | null
  masse_sol_sec: number | null
  masse_sol_sec_teneur?: number | null
  masse_eau: number | null
  masse_volumique_humide: number | null
  masse_volumique_seche: number | null
  teneur_eau: number | null
}
export type ProctorEchantillon = { id?: number; ordre: number; numero: string; mesures: Record<string, number | string | null>; calcul: ProctorCalculLigne; sr100: number | null; sr80: number | null }
export type ProctorPvResume = {
  id: number
  reference_labo: string | null
  reference_rapport: string | null
  norme: 'nf_p94_093' | 'en_13286_2'
  norme_label: string
  type_proctor: 'normal' | 'modifie'
  type_proctor_label: string
  sigle: 'OPN' | 'OPM'
  client: { id: number; name: string } | null
  chantier: { id: number; name: string } | null
  dossier_id: number | null
  centre: { id: number; code: string } | null
  technicien: { id: number; name: string } | null
  date_prelevement: string | null
  lieu_prelevement: string | null
  date_essai: string | null
  nature_materiau: string | null
  nombre_echantillons: number
  masse_volumique_seche_max: number | null
  teneur_eau_optimale: number | null
}
export type ProctorPv = ProctorPvResume & {
  code_client: string | null
  date_reception: string | null
  date_emission: string | null
  profondeur: string | null
  couleur: string | null
  etat_reception: string | null
  preleve_par: string
  preleve_par_autre: string | null
  designation_materiau: string | null
  provenance: string | null
  destination: string | null
  refus: Record<string, string>
  ps: number
  dmax: string | null
  type_ps: string | null
  dame: string | null
  moule: string | null
  courbe_type: 1 | 2
  masse_volumique_corrigee: number | null
  teneur_eau_corrigee: number | null
  commentaire: string | null
  commentaire_manuel: boolean
  notes: string | null
  echantillons: ProctorEchantillon[]
  signataires: Record<'page1' | 'page2', { fonction: string; nom: string; date_depot: string; signature?: string; qr: string | null }>
}
export type ProctorPvPayload = Partial<{
  reference_labo: string | null; reference_rapport: string | null; norme: string; type_proctor: string
  client_id: number | null; site_id: number | null; lab_centre_group_id: number | null; technicien_id: number | null
  date_prelevement: string | null; date_reception: string | null; date_essai: string | null; date_emission: string | null
  lieu_prelevement: string | null; profondeur: string | null; nature_materiau: string | null; couleur: string | null; etat_reception: string | null
  preleve_par: string; preleve_par_autre: string | null; designation_materiau: string | null; provenance: string | null; destination: string | null
  refus: Record<string, string>; ps: number | null; dmax: string | null; type_ps: string | null; dame: string | null; moule: string | null
  courbe_type: number; masse_volumique_corrigee: number | null; teneur_eau_corrigee: number | null; commentaire: string | null; notes: string | null
  echantillons: Array<{ mesures: Record<string, number | null> }>
}>
export type ProctorOptions = {
  normes: Array<{ value: string; label: string }>
  types: Array<{ value: string; label: string }>
  preleve_par: Array<{ value: string; label: string }>
  refus: Record<string, string[]>
  lettres: string[]
  types_ps: Array<{ value: string; label: string }>
  techniciens: Array<{ id: number; name: string }>
  centres: Array<{ id: number; code: string; name: string }>
}
export const proctorApi = {
  options: () => api<ProctorOptions>('/proctor/options'),
  pvs: (params: { client_id?: string; site_id?: string; norme?: string; type_proctor?: string; du?: string; au?: string; numero?: string } = {}) => {
    const q = new URLSearchParams()
    Object.entries(params).forEach(([k, v]) => { if (v) q.set(k, v) })
    const s = q.toString()
    return api<{ data: ProctorPvResume[]; admin?: boolean }>(`/proctor/pvs${s ? `?${s}` : ''}`)
  },
  pv: (id: number) => api<ProctorPv>(`/proctor/pvs/${id}`),
  creer: (payload: ProctorPvPayload) => api<ProctorPv>('/proctor/pvs', { method: 'POST', body: JSON.stringify(payload) }),
  modifier: (id: number, payload: ProctorPvPayload) => api<ProctorPv>(`/proctor/pvs/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  supprimer: (id: number) => api<{ ok: boolean }>(`/proctor/pvs/${id}`, { method: 'DELETE' }),
}

/* ——— Module « Contrôle de béton » (lot A) ——— */
export type BetonTypeEssai = 'compression' | 'fendage' | 'flexion' | 'convenance'
export type BetonEprouvetteStatut = 'en_attente' | 'saisi' | 'valide'
export const BETON_MESURES = ['d1', 'd2', 'd3', 'd4', 'd5', 'd6', 'h1', 'h2', 'h3', 'masse', 'charge'] as const
export type BetonMesure = (typeof BETON_MESURES)[number]

export type BetonEprouvette = {
  id: number
  ordre: number
  numero: string
  age_valeur: number
  age_unite: 'J' | 'H'
  age_heures: number
  age_label: string
  date_essai: string
  statut: BetonEprouvetteStatut
  moyen_diametre: number | null
  moyen_hauteur: number | null
  masse_volumique: number | null
  resistance: number | null
  etat_surface: string | null
  type_rupture: string | null
  etat_humidite: string | null
  date_ecrasement: string | null
} & Record<BetonMesure, number | null>

export type BetonEcrasementRow = BetonEprouvette & {
  pv_id: number
  numero_pv: string
  reference_labo: string | null
  dimension_nominale: string | null
  classe_beton: string | null
  classe_beton_rapport: string | null
  technicien: string | null
  centre: string | null
  client: string | null
  chantier: string | null
}

export type BetonCompositionLigne = { nature: string; dosage: string }
export type BetonAffaissementLigne = { st: string; heure: string; affaissement: string }
export type BetonImputation = { lieu: string; immeuble: string }
export type BetonReferentielType = 'entreprise' | 'livreur' | 'dimension'
export type BetonReferentiel = { id: number; type: BetonReferentielType; libelle: string; actif: boolean }
export type BetonChoix = { value: string; label: string }

export type BetonPv = {
  id: number
  numero_pv: string
  reference_labo: string | null
  type_essai: BetonTypeEssai
  type_essai_label: string
  type_prelevement: string | null
  client: { id: number; name: string } | null
  chantier: { id: number; name: string } | null
  centre: { id: number; code: string } | null
  technicien: { id: number; name: string } | null
  entreprise: string | null
  classe_beton: string | null
  dimension_nominale: string | null
  date_prelevement: string
  heure_coulage: string | null
  date_reception: string | null
  lieu: string | null
  immeuble: string | null
  temperature_beton: number | null
  temperature_ambiante: number | null
  affaissement: number | null
  notes: string | null
  nombre_eprouvettes: number
  ages: string
  eprouvettes_validees: number
  classe_beton_rapport: string | null
  antidate: boolean
  nature_controle: string
  type_beton: string
  composition: Record<string, BetonCompositionLigne>
  nombre_st: number | null
  affaissements: BetonAffaissementLigne[]
  affaissement_type: string
  imputations: BetonImputation[]
  reception_proposee: string
  reception_validee: boolean
  reception_validee_le: string | null
  verrouille: boolean
  rapport_infos?: Record<string, string>
  eprouvettes?: BetonEprouvette[]
  commentaires?: BetonPvCommentaire[]
}

export type BetonPvPayload = {
  numero_pv: string
  type_essai: BetonTypeEssai
  type_prelevement?: string | null
  client_id?: number | null
  site_id?: number | null
  lab_centre_group_id?: number | null
  technicien_id?: number | null
  entreprise?: string | null
  classe_beton?: string | null
  dimension_nominale?: string | null
  date_prelevement: string
  heure_coulage?: string | null
  date_reception?: string | null
  lieu?: string | null
  immeuble?: string | null
  temperature_beton?: number | null
  temperature_ambiante?: number | null
  affaissement?: number | null
  notes?: string | null
  classe_beton_rapport?: string | null
  antidate?: boolean
  nature_controle?: string
  type_beton?: string
  composition?: Record<string, BetonCompositionLigne>
  nombre_st?: number | null
  affaissements?: BetonAffaissementLigne[]
  affaissement_type?: string
  imputations?: BetonImputation[]
  rapport_infos?: Record<string, string>
  eprouvettes: Array<{ age_valeur: number; age_unite: 'J' | 'H'; age_heures?: number }>
}

export type BetonStatistiques = {
  n: number
  min: number | null
  max: number | null
  moyenne: number | null
  ecart_type: number | null
  cv: number | null
  etendue: number | null
  ratio_classe: number | null
}

export type BetonRapportLigne = {
  id: number
  reference: string
  numero_pv: string
  age_valeur: number
  age_unite: 'J' | 'H'
  age_label: string
  type_essai: BetonTypeEssai
  type_essai_label: string
  client: string | null
  chantier: string | null
  entreprise: string | null
  classe_beton: string | null
  lieu: string
  date_prelevement: string | null
  resistance_moyenne: number | null
  texte: string | null
  texte_manuel: boolean
  date_emission: string | null
  emis: boolean
  antidate: boolean
  statut: BetonRapportStatut
  statut_label: string
  /** Le statut autorise l'impression : les signatures et leurs QR codes sont apposés. */
  signe: boolean
  annexe: boolean
}
export type BetonRapportStatut = string
export type CircuitTransition = { code: string; libelle: string }
export type BetonRapportDroits = { resultats: boolean; commentaire: boolean; pv: boolean; imprimer: boolean; traiter: boolean; transitions: CircuitTransition[] }
export type BetonSignataire = { fonction: string; nom: string; date_depot: string; signature?: string }
/** Signataires d'un centre (clé = identifiant du centre, ou « defaut »), page 1 et page 2 du rapport. */
export type BetonSignataires = Record<string, Record<'page1' | 'page2', BetonSignataire>>

/** Circuit de validation paramétrable (rapports béton, rapports de mission). */
export type CircuitModule = 'beton' | 'compactage' | 'rapport_bc'
export type CircuitStatut = {
  code: string
  libelle: string
  modification: boolean
  modification_pv: boolean
  impression: boolean
  final: boolean
  groupes_consultation: number[]
  groupes_traitement: number[]
  utilisateurs_traitement: number[]
  transitions: Array<{ vers: string; groupes: number[] }>
}
export type Circuit = { module: CircuitModule; libelle: string; statuts: CircuitStatut[]; parametre: boolean; groupes: Array<{ id: number; name: string }>; utilisateurs: Array<{ id: number; name: string }>; peut_modifier: boolean }
export const circuitsApi = {
  get: (module: CircuitModule) => api<Circuit>(`/circuits/${module}`),
  save: (module: CircuitModule, statuts: CircuitStatut[]) => api<Circuit>(`/circuits/${module}`, { method: 'PUT', body: JSON.stringify({ statuts }) }),
}
export type BetonRapportEprouvette = {
  id: number
  numero: string
  date_essai: string | null
  age_valeur: number
  age_unite: 'J' | 'H'
  age_label: string
  /** Série de l'éprouvette (âge nominal, « 7 J ») : les éprouvettes d'une même série partagent leur moyenne. */
  serie: string
  courant: boolean
  moyenne: number | null
  verrouille: boolean
  etat_surface: string | null
  diametre: number | null
  hauteur: number | null
  masse_volumique: number | null
  type_rupture: string | null
  etat_humidite: string | null
  resistance: number | null
} & Record<BetonMesure, number | null>

export type BetonEvolutionPoint = {
  age_valeur: number
  age_unite: 'J' | 'H'
  age_label: string
  jours: number
  valeurs: number[]
  moyenne: number | null
}

export type BetonRapport = BetonRapportLigne & {
  pv: {
    id: number
    code_client: string | null
    type_prelevement: string | null
    dimension_nominale: string | null
    date_reception: string | null
    heure_coulage: string | null
    temperature_beton: number | null
    temperature_ambiante: number | null
    affaissement: number | null
    technicien: string | null
    nombre_eprouvettes: number
    infos: Record<string, string>
    classe_beton: string | null
    nature_controle: string
    type_beton: string
    affaissement_type: string
    affaissements: BetonAffaissementLigne[]
    composition: Array<{ cle: string; label: string; nature: string; dosage: string }> | null
    imputations: BetonImputation[]
  }
  norme: { essai: string; libelle: string; arrondi: string }
  seuil: number | null
  eprouvettes: BetonRapportEprouvette[]
  droits: BetonRapportDroits
  signataires: Record<'page1' | 'page2', BetonSignataire & { qr: string | null }>
  historique: Array<{ id: number; action: string; de: string | null; vers: string | null; detail: string | null; par: string | null; le: string | null }>
  statistiques: BetonStatistiques
  masse_volumique_moyenne: number | null
  evolution: BetonEvolutionPoint[]
}

export type BetonRecapAge = {
  age_valeur: number
  age_unite: 'J' | 'H'
  age_label: string
  date_essai: string | null
  valeurs: Array<number | null>
  moyenne: number | null
}
export type BetonRecapLigne = {
  id: number
  numero_pv: string
  date_prelevement: string | null
  type_essai: BetonTypeEssai
  type_essai_label: string
  type_prelevement: string | null
  client: string | null
  chantier: string | null
  entreprise: string | null
  classe_beton: string | null
  seuil: number | null
  lieu: string
  ages: BetonRecapAge[]
  moyenne_28: number | null
  conforme_28: boolean | null
}
export type BetonRecap = {
  data: BetonRecapLigne[]
  max_ages: number
  max_eprouvettes: number
  indicateurs: {
    pvs: number
    eprouvettes: number
    eprouvettes_validees: number
    pvs_28: number
    conformes_28: number
    non_conformes_28: number
    taux_conformite: number | null
    statistiques_28: BetonStatistiques
  }
  par_classe: Array<BetonStatistiques & { classe: string; pvs: number; pvs_28: number; conformes: number; non_conformes: number }>
}
export type BetonLieuPrelevement = {
  id: number
  numero_pv: string
  date_prelevement: string | null
  client: string | null
  chantier: string | null
  lieu: string | null
  immeuble: string | null
  classe_beton: string | null
  type_essai_label: string
  nombre_eprouvettes: number
  eprouvettes_validees: number
  resultats: string
}
export type BetonFiltresPv = { antidate?: string; client_id?: string; site_id?: string; type_essai?: string; type_prelevement?: string; entreprise?: string; du?: string; au?: string; numero?: string }

export type BetonPvCommentaire = {
  id: number
  numero_pv?: string
  age_valeur: number
  age_unite: 'J' | 'H'
  age_label: string
  resistance_moyenne: number | null
  texte: string | null
  code: string | null
}

export type BetonCommentaire = {
  id: number
  code: string
  libelle: string
  type_controle: string
  type_controle_label: string
  classe_beton: string | null
  age_valeur: number
  age_unite: 'J' | 'H'
  valeur_min: number
  valeur_max: number
  position: string | null
  actif: boolean
}
export type BetonCommentairePayload = Omit<BetonCommentaire, 'id' | 'type_controle_label'>
export type BetonLieu = { id: number; libelle: string; actif: boolean }

export type BetonOptions = {
  types: Array<{ value: BetonTypeEssai; label: string }>
  classes: string[]
  techniciens: Array<{ id: number; name: string }>
  centres: Array<{ id: number; code: string; name: string }>
  lieux: string[]
  rapport_infos_defaut: Record<string, string>
  types_controle: Array<{ value: string; label: string }>
  natures_controle: BetonChoix[]
  types_beton: BetonChoix[]
  affaissement_types: BetonChoix[]
  composition: BetonChoix[]
  methodes_serrage: string[]
  types_echantillon: string[]
  preparations: string[]
  entreprises: string[]
  livreurs: string[]
  dimensions: string[]
  statuts_rapport: BetonChoix[]
}
type BetonResultatSaisi = { id: number } & Partial<Record<BetonMesure, number | null>> & { etat_surface?: string | null; type_rupture?: string | null; etat_humidite?: string | null }

function betonQuery(params: Record<string, string | number | boolean | undefined | null>): string {
  const q = new URLSearchParams()
  Object.entries(params).forEach(([k, v]) => {
    if (v === undefined || v === null || v === '' || v === false) return
    q.set(k, v === true ? '1' : String(v))
  })
  const s = q.toString()
  return s ? `?${s}` : ''
}

export const betonApi = {
  options: () => api<BetonOptions>('/beton/options'),
  pvs: (params: { client_id?: string; site_id?: string; du?: string; au?: string; reception_du?: string; reception_au?: string; numero?: string; reception?: 'a_receptionner' | 'receptionnes' } = {}) =>
    api<{ data: BetonPv[]; admin?: boolean; peut_configurer?: boolean }>(`/beton/pvs${betonQuery(params)}`),
  pv: (id: number) => api<BetonPv>(`/beton/pvs/${id}`),
  creerPv: (payload: BetonPvPayload) => api<BetonPv>('/beton/pvs', { method: 'POST', body: JSON.stringify(payload) }),
  modifierPv: (id: number, payload: BetonPvPayload) => api<BetonPv>(`/beton/pvs/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  supprimerPv: (id: number) => api<{ ok: boolean }>(`/beton/pvs/${id}`, { method: 'DELETE' }),
  reception: (id: number, date_reception: string | null) =>
    api<BetonPv>(`/beton/pvs/${id}/reception`, { method: 'PUT', body: JSON.stringify({ date_reception }) }),
  ecrasement: (params: { type_essai: BetonTypeEssai; du?: string; au?: string; lab_centre_group_id?: string; retards?: boolean; historique?: boolean; antidate?: boolean }) =>
    api<{ data: BetonEcrasementRow[] }>(`/beton/ecrasement${betonQuery(params)}`),
  saisir: (eprouvettes: BetonResultatSaisi[], valider: boolean) =>
    api<{ enregistrees: number; validees: number; commentaires: BetonPvCommentaire[] }>('/beton/ecrasement', { method: 'POST', body: JSON.stringify({ eprouvettes, valider }) }),
  rapports: (params: BetonFiltresPv & { statut?: string; onglet?: 'a_traiter' | 'en_cours' | 'clotures' } = {}) => api<{ data: BetonRapportLigne[]; statuts?: BetonChoix[] }>(`/beton/rapports${betonQuery(params)}`),
  rapportsSuivant: (ids: number[]) =>
    api<{ traites: Array<{ id: number; reference: string; de: string; vers: string }>; refus: Array<{ id: number; reference: string; message: string }> }>(
      '/beton/rapports/statut-suivant', { method: 'POST', body: JSON.stringify({ ids }) }),
  rapport: (id: number) => api<BetonRapport>(`/beton/rapports/${id}`),
  modifierRapport: (id: number, payload: { texte?: string | null; date_emission?: string | null; annexe?: boolean }) =>
    api<BetonRapport>(`/beton/rapports/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  regenererRapport: (id: number) => api<BetonRapport>(`/beton/rapports/${id}/regenerer`, { method: 'POST' }),
  statutRapport: (id: number, vers: string, note?: string) => api<BetonRapport>(`/beton/rapports/${id}/statut`, { method: 'POST', body: JSON.stringify({ vers, note: note || null }) }),
  corrigerResultats: (id: number, eprouvettes: BetonResultatSaisi[]) => api<BetonRapport>(`/beton/rapports/${id}/resultats`, { method: 'PUT', body: JSON.stringify({ eprouvettes }) }),
  validerReception: (ids: number[], annuler = false) => api<{ valides: number }>('/beton/reception/valider', { method: 'POST', body: JSON.stringify({ ids, annuler }) }),
  signataires: () => api<{ signataires: BetonSignataires; peut_modifier: boolean }>('/beton/signataires'),
  modifierSignataires: (signataires: BetonSignataires) => api<{ signataires: BetonSignataires }>('/beton/signataires', { method: 'PUT', body: JSON.stringify({ signataires }) }),
  referentiels: () => api<{ data: BetonReferentiel[] }>('/beton/referentiels'),
  creerReferentiel: (type: BetonReferentielType, libelle: string) => api<BetonReferentiel>('/beton/referentiels', { method: 'POST', body: JSON.stringify({ type, libelle }) }),
  modifierReferentiel: (id: number, payload: { libelle: string; actif: boolean }) => api<BetonReferentiel>(`/beton/referentiels/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  supprimerReferentiel: (id: number) => api<{ ok: boolean }>(`/beton/referentiels/${id}`, { method: 'DELETE' }),
  recap: (params: BetonFiltresPv = {}) => api<BetonRecap>(`/beton/recap${betonQuery(params)}`),
  lieuxPrelevement: (params: BetonFiltresPv = {}) => api<{ data: BetonLieuPrelevement[] }>(`/beton/lieux-prelevement${betonQuery(params)}`),
  commentaires: () => api<{ data: BetonCommentaire[]; peut_modifier: boolean }>('/beton/commentaires'),
  creerCommentaire: (payload: BetonCommentairePayload) => api<BetonCommentaire>('/beton/commentaires', { method: 'POST', body: JSON.stringify(payload) }),
  modifierCommentaire: (id: number, payload: BetonCommentairePayload) => api<BetonCommentaire>(`/beton/commentaires/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  supprimerCommentaire: (id: number) => api<{ ok: boolean }>(`/beton/commentaires/${id}`, { method: 'DELETE' }),
  lieux: () => api<{ data: BetonLieu[]; peut_modifier: boolean }>('/beton/lieux'),
  creerLieu: (libelle: string) => api<BetonLieu>('/beton/lieux', { method: 'POST', body: JSON.stringify({ libelle }) }),
  modifierLieu: (id: number, payload: { libelle: string; actif: boolean }) => api<BetonLieu>(`/beton/lieux/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  supprimerLieu: (id: number) => api<{ ok: boolean }>(`/beton/lieux/${id}`, { method: 'DELETE' }),
}

// —— Facturation / Recouvrement / Règlement ——
export type FactureSuivi = {
  id: number; numero: string; date: string | null; client: { id: number; name: string } | null; chantier: string | null; dossiers: string | null
  bons_commande: string | null; attachements: string | null; montant_ht: number; tva: number; montant_ttc: number; adresse_facturation: string | null
  rib: string | null; modalites_paiement: string | null; transmis_par: string | null; suivi: string; suivi_label: string
  date_envoi: string | null; date_accuse: string | null; agent_suivi_id: number | null; charge_recouvrement_id: number | null
  montant_regle: number; reste: number; reglement: string; reglement_label: string
  reglements?: Array<{ id: number; numero: string; date: string; montant: number; mode: string; reference: string | null; encaissement: string | null }>
}
export type FactureSuiviPayload = Partial<{
  suivi: string; date_envoi: string | null; date_accuse: string | null; agent_suivi_id: number | null; charge_recouvrement_id: number | null
  rib: string; modalites_paiement: string; transmis_par: string; adresse_facturation_libre: string
}>
export type RecouvrementOptions = {
  suivi: Array<{ value: string; label: string }>; reglement: Array<{ value: string; label: string }>; modes: Array<{ value: string; label: string }>
  banques: string[]; ribs: string[]; agents: Array<{ id: number; name: string }>; responsable: boolean
}
export type FactureARegler = { id: number; numero: string; date: string | null; montant_ttc: number; montant_regle: number; reste: number }
export type EncaissementClient = {
  id: number; numero: string; client: string | null; date_reglement: string | null; date_echeance: string | null; reference: string | null; mode: string; mode_label: string
  banque: string | null; rib: string | null; beneficiaire: string | null; montant: number; affectations: Array<{ facture: string | null; invoice_id: number; montant: number }>
}
export type EncaissementPayload = {
  client_id: number; date_reglement: string; date_echeance: string | null; reference: string | null; mode: string; banque: string | null; rib: string | null
  beneficiaire: string | null; montant: number; affectations: Array<{ invoice_id: number; montant: number }>
}
export type RecouvrementListe = { id: number; type: 'banque' | 'rib'; libelle: string; actif: boolean }
export const recouvrementApi = {
  options: () => api<RecouvrementOptions>('/facturation/suivi/options'),
  factures: (params: Record<string, string> = {}) => api<{ data: FactureSuivi[] }>(`/facturation/suivi/factures${compactageQuery(params)}`),
  facture: (id: number) => api<FactureSuivi>(`/facturation/suivi/factures/${id}`),
  modifier: (id: number, payload: FactureSuiviPayload) => api<FactureSuivi>(`/facturation/suivi/factures/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  recouvrement: (params: Record<string, string> = {}) => api<{ data: FactureSuivi[] }>(`/recouvrement/factures${compactageQuery(params)}`),
  affecter: (ids: number[], charge_recouvrement_id: number | null) => api<{ affectees: number }>('/recouvrement/affectation', { method: 'POST', body: JSON.stringify({ ids, charge_recouvrement_id }) }),
  aRegler: (clientId: number) => api<{ data: FactureARegler[] }>(`/reglements-clients/a-regler?client_id=${clientId}`),
  encaissements: (params: Record<string, string> = {}) => api<{ data: EncaissementClient[] }>(`/reglements-clients${compactageQuery(params)}`),
  encaisser: (payload: EncaissementPayload) => api<{ id: number }>('/reglements-clients', { method: 'POST', body: JSON.stringify(payload) }),
  listes: () => api<{ data: RecouvrementListe[] }>('/recouvrement/listes'),
  creerListe: (payload: { type: 'banque' | 'rib'; libelle: string }) => api<RecouvrementListe>('/recouvrement/listes', { method: 'POST', body: JSON.stringify(payload) }),
  modifierListe: (id: number, payload: { libelle: string; actif: boolean }) => api<RecouvrementListe>(`/recouvrement/listes/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
}
