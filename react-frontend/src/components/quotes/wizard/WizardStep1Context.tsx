import { LETTRES_MIN, RESULTATS_MAX, SEUIL_RECHERCHE } from '../../ds/SearchableSelect'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { QuoteFormState, ContextMode } from '../QuoteFormFields'
import type { Site, DossierOption } from '../../../api/client'
import { useAuth } from '../../../contexts/AuthContext'
import ClientFilialeAgencyField from '../../agencies/ClientFilialeAgencyField'
import CentreGroupField from '../../centres/CentreGroupField'
import { resolveUniqueDossierForChantier } from '../../../lib/resolveDossierForChantier'

type Props = {
  form: QuoteFormState
  setForm: React.Dispatch<React.SetStateAction<QuoteFormState>>
  clients: { id: number; name: string }[]
  allSites: Site[]
  dossiers: DossierOption[]
}

const PICKER_HINT_THRESHOLD = 12

export default function WizardStep1Context({ form, setForm, clients, allSites, dossiers }: Props) {
  const { user } = useAuth()
  const searchRef = useRef<HTMLInputElement>(null)
  const [search, setSearch] = useState('')
  const [selectedClientId, setSelectedClientId] = useState<number | null>(
    form.client_id > 0 ? form.client_id : null,
  )

  const mode: ContextMode = form.contextMode

  const setMode = (m: ContextMode) => {
    setForm((f) => ({ ...f, contextMode: m }))
    setSearch('')
    setSelectedClientId(null)
  }

  const q = search.toLowerCase()

  // Grandes listes : rien avant LETTRES_MIN lettres, puis les RESULTATS_MAX premiers résultats.
  const enAttente = (total: number) => total > SEUIL_RECHERCHE && search.trim().length < LETTRES_MIN
  const limiter = <T,>(trouves: T[], total: number): T[] =>
    total > SEUIL_RECHERCHE ? (enAttente(total) ? [] : trouves.slice(0, RESULTATS_MAX)) : trouves

  const tousClients = clients.filter((c) => c.name.toLowerCase().includes(q))
  const tousSites = allSites.filter(
    (s) =>
      s.name.toLowerCase().includes(q) ||
      (s.reference ?? '').toLowerCase().includes(q) ||
      String(s.client_id).includes(q),
  )
  const tousDossiers = dossiers.filter(
    (d) =>
      d.reference?.toLowerCase().includes(q) ||
      d.titre?.toLowerCase().includes(q) ||
      String(d.client_id).includes(q),
  )
  /** Le choix en cours reste visible même sans recherche. */
  const avecChoix = <T extends { id: number }>(liste: T[], source: T[], id: number | null | undefined): T[] => {
    if (!id || liste.some((x) => x.id === id)) return liste
    const choisi = source.find((x) => x.id === id)
    return choisi ? [choisi, ...liste] : liste
  }
  const filteredClients = avecChoix(limiter(tousClients, clients.length), clients, form.client_id)
  const filteredSites = avecChoix(limiter(tousSites, allSites.length), allSites, form.site_id)
  const filteredDossiers = avecChoix(limiter(tousDossiers, dossiers.length), dossiers, form.dossier_id)

  const sitesForSelectedClient =
    selectedClientId != null
      ? allSites.filter((s) => s.client_id === selectedClientId)
      : []

  useEffect(() => {
    searchRef.current?.focus()
  }, [mode])

  const pickerCount =
    mode === 'client' ? tousClients.length : mode === 'chantier' ? tousSites.length : tousDossiers.length
  const shownCount =
    mode === 'client'
      ? filteredClients.length
      : mode === 'chantier'
        ? filteredSites.length
        : filteredDossiers.length

  const totalCount =
    mode === 'client' ? clients.length : mode === 'chantier' ? allSites.length : dossiers.length

  const showPickerHint = totalCount > PICKER_HINT_THRESHOLD && search.trim() === ''

  const linkedDossier =
    form.dossier_id != null ? dossiers.find((d) => d.id === form.dossier_id) : undefined

  const selectedSite = useMemo(
    () => allSites.find((s) => s.id === form.site_id) ?? null,
    [allSites, form.site_id],
  )

  /** Centre par défaut du dossier auto-lié (chantier avec un seul dossier) — reste modifiable ensuite. */
  const centreForDossierId = (dossierId: number | undefined): number | undefined =>
    dossierId != null ? (dossiers.find((d) => d.id === dossierId)?.lab_centre_group_id ?? undefined) : undefined

  return (
    <div className="qw-body">
      <p className="qw-section-title">Client &amp; Chantier</p>
      <p className="qw-section-sub">Sélectionnez le contexte du devis.</p>

      <div className="qw-mode-btns">
        <button
          type="button"
          className={`qw-mode-btn${mode === 'client' ? ' qw-mode-btn--active' : ''}`}
          onClick={() => setMode('client')}
        >
          Client
        </button>
        <button
          type="button"
          className={`qw-mode-btn${mode === 'chantier' ? ' qw-mode-btn--active' : ''}`}
          onClick={() => setMode('chantier')}
        >
          Chantier
        </button>
        <button
          type="button"
          className={`qw-mode-btn${mode === 'dossier' ? ' qw-mode-btn--active' : ''}`}
          onClick={() => setMode('dossier')}
        >
          Dossier
        </button>
      </div>

      <input
        ref={searchRef}
        className="qw-search"
        type="search"
        placeholder={
          mode === 'client'
            ? 'Filtrer par nom de client…'
            : mode === 'chantier'
              ? 'Filtrer par chantier ou n° client…'
              : 'Filtrer par référence, titre ou client…'
        }
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        aria-describedby="qw-picker-meta"
      />

      <p id="qw-picker-meta" className="qw-picker-meta">
        {enAttente(totalCount) ? (
          `Saisissez au moins ${LETTRES_MIN} lettres pour chercher parmi ${totalCount} choix.`
        ) : (
          <>
            {pickerCount} résultat{pickerCount !== 1 ? 's' : ''}
            {search.trim() !== '' ? ` pour « ${search.trim()} »` : ''}
            {shownCount < pickerCount ? ` — les ${shownCount} premiers sont affichés, précisez la recherche.` : ''}
            {showPickerHint ? ` — ${totalCount} au total, filtrez pour retrouver plus vite.` : ''}
          </>
        )}
      </p>

      {mode === 'client' && (
        <>
          <div className="qw-tiles qw-tiles--scroll">
            {filteredClients.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`qw-tile${form.client_id === c.id ? ' qw-tile--selected' : ''}`}
                onClick={() => {
                  setSelectedClientId(c.id)
                  setForm((f) => ({
                    ...f,
                    client_id: c.id,
                    site_id: undefined,
                    dossier_id: undefined,
                    contextMode: 'client',
                  }))
                }}
              >
                <div className="qw-tile__name">{c.name}</div>
                <div className="qw-tile__sub">#{c.id}</div>
              </button>
            ))}
            {filteredClients.length === 0 && (
              <p style={{ color: '#6b7280', fontSize: '.88rem' }}>Aucun client trouvé.</p>
            )}
          </div>

          {selectedClientId != null && sitesForSelectedClient.length > 0 && (
            <>
              <p style={{ marginTop: '1.5rem', fontWeight: 600, color: '#374151' }}>
                Chantier associé (optionnel)
              </p>
              <div className="qw-tiles qw-tiles--scroll">
                <button
                  type="button"
                  className={`qw-tile${!form.site_id ? ' qw-tile--selected' : ''}`}
                  onClick={() => setForm((f) => ({ ...f, site_id: undefined }))}
                >
                  <div className="qw-tile__name">Aucun chantier</div>
                  <div className="qw-tile__sub">Devis au niveau client</div>
                </button>
                {sitesForSelectedClient.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className={`qw-tile${form.site_id === s.id ? ' qw-tile--selected' : ''}`}
                    onClick={() =>
                      setForm((f) => {
                        const dossier_id = resolveUniqueDossierForChantier(dossiers, s.client_id, s.id)

                        return {
                          ...f,
                          site_id: s.id,
                          dossier_id,
                          lab_centre_group_id: centreForDossierId(dossier_id) ?? f.lab_centre_group_id,
                        }
                      })
                    }
                  >
                    <div className="qw-tile__name">{s.name}</div>
                    <div className="qw-tile__sub">#{s.id}</div>
                  </button>
                ))}
              </div>
            </>
          )}
        </>
      )}

      {mode === 'chantier' && (
        <div className="qw-tiles qw-tiles--scroll">
          {filteredSites.map((s) => {
            const clientName = clients.find((c) => c.id === s.client_id)?.name ?? `Client #${s.client_id}`
            return (
              <button
                key={s.id}
                type="button"
                className={`qw-tile${form.site_id === s.id ? ' qw-tile--selected' : ''}`}
                onClick={() =>
                  setForm((f) => {
                    const dossier_id = resolveUniqueDossierForChantier(dossiers, s.client_id, s.id)

                    return {
                      ...f,
                      site_id: s.id,
                      client_id: s.client_id,
                      dossier_id,
                      lab_centre_group_id: centreForDossierId(dossier_id) ?? f.lab_centre_group_id,
                      contextMode: 'chantier',
                    }
                  })
                }
              >
                <div className="qw-tile__name">{s.name}</div>
                <div className="qw-tile__sub">{clientName}</div>
              </button>
            )
          })}
          {filteredSites.length === 0 && (
            <p style={{ color: '#6b7280', fontSize: '.88rem' }}>Aucun chantier trouvé.</p>
          )}
        </div>
      )}

      {form.site_id != null && linkedDossier && (mode === 'chantier' || mode === 'client') && (
        <p className="qw-section-sub" style={{ marginTop: '0.75rem' }}>
          Rattaché au dossier{' '}
          <strong>
            {linkedDossier.reference ? `${linkedDossier.reference} — ` : ''}
            {linkedDossier.titre}
          </strong>
        </p>
      )}

      {form.client_id > 0 && (
        <div style={{ marginTop: '1rem' }}>
          <ClientFilialeAgencyField
            clientId={form.client_id}
            site={selectedSite}
            user={user ?? undefined}
            value={form.filiale_agency_id}
            onChange={(agencyId) => setForm((f) => ({ ...f, filiale_agency_id: agencyId }))}
            required
          />
        </div>
      )}

      {form.client_id > 0 && (
        <div style={{ marginTop: '1rem' }}>
          <CentreGroupField
            id="quote-centre-field"
            value={form.lab_centre_group_id}
            onChange={(centreGroupId) => setForm((f) => ({ ...f, lab_centre_group_id: centreGroupId }))}
            hint="Repris du dossier lié par défaut — modifiable si besoin."
          />
        </div>
      )}

      {mode === 'dossier' && (
        <div className="qw-tiles qw-tiles--scroll">
          {filteredDossiers.map((d) => {
            const clientName = clients.find((c) => c.id === d.client_id)?.name ?? `Client #${d.client_id}`
            return (
              <button
                key={d.id}
                type="button"
                className={`qw-tile${form.dossier_id === d.id ? ' qw-tile--selected' : ''}`}
                onClick={() =>
                  setForm((f) => ({
                    ...f,
                    dossier_id: d.id,
                    client_id: d.client_id,
                    site_id: d.site_id,
                    lab_centre_group_id: d.lab_centre_group_id ?? undefined,
                    contextMode: 'dossier',
                  }))
                }
              >
                <div className="qw-tile__name">
                  {d.reference ? `${d.reference} — ` : ''}
                  {d.titre}
                </div>
                <div className="qw-tile__sub">{clientName}</div>
              </button>
            )
          })}
          {filteredDossiers.length === 0 && (
            <p style={{ color: '#6b7280', fontSize: '.88rem' }}>Aucun dossier trouvé.</p>
          )}
        </div>
      )}
    </div>
  )
}
