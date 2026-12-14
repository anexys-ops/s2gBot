import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query'
import { bonsLivraisonApi, type BonLivraison } from '../../api/client'
import ConfirmDialog from '../../components/ConfirmDialog'
import ClickableStatusBadge from '../../components/ds/ClickableStatusBadge'
import StatusBadge, { bonLivraisonStatutBadgeProps, BON_LIVRAISON_STATUT_LABELS } from '../../components/ds/StatusBadge'
import ListTableToolbar from '../../components/ListTableToolbar'
import { ListTablePanelHeader } from '../../components/ListTablePanel'
import ModuleEntityShell from '../../components/module/ModuleEntityShell'
import StatusChangeModal from '../../components/StatusChangeModal'
import TableRowActions from '../../components/TableRowActions'
import { useAuth } from '../../contexts/AuthContext'
import { canConfirmCommercialDocs } from '../../lib/rolePermissions'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { usePersistedColumnVisibility } from '../../hooks/usePersistedColumnVisibility'
import { useListControls } from '../../hooks/useListControls'
import { formatAppDate } from '../../lib/appLocale'
import { shouldIgnoreTableRowClick } from '../../lib/tableRowInteraction'

const STATUT_LABELS: Record<string, string> = BON_LIVRAISON_STATUT_LABELS

const statusOptions = Object.entries(STATUT_LABELS).map(([value, label]) => ({ value, label }))

export default function BonsLivraisonListPage() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { user } = useAuth()
  const isLab = user?.role === 'lab_admin' || user?.role === 'lab_technician'

  const [searchInput, setSearchInput] = useState('')
  const debouncedSearch = useDebouncedValue(searchInput, 300)
  const [statutFilter, setStatutFilter] = useState('')
  const listControls = useListControls('bons-livraison')
  const [deleteTarget, setDeleteTarget] = useState<BonLivraison | null>(null)
  const [statusModalBl, setStatusModalBl] = useState<{ id: number; numero: string; statut: string } | null>(null)

  const { visible, toggle } = usePersistedColumnVisibility('bons-livraison-v8', {
    number: true,
    date: true,
    bc: true,
    status: true,
    client: true,
    chantier: true,
    adresse: true,
    montant: true,
    centre: true,
    transmis: true,
    actions: true,
  })

  const { data, isLoading, error } = useQuery({
    queryKey: ['bons-livraison', debouncedSearch, statutFilter || 'all', listControls.params],
    queryFn: () =>
      bonsLivraisonApi.list({
        statut: statutFilter || undefined,
        search: debouncedSearch.trim() || undefined,
        ...listControls.params,
      }),
    placeholderData: keepPreviousData,
  })

  const deleteMut = useMutation({
    mutationFn: (id: number) => bonsLivraisonApi.delete(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['bons-livraison'] })
      setDeleteTarget(null)
    },
  })

  const statusMut = useMutation({
    mutationFn: ({ id, statut }: { id: number; statut: string }) => bonsLivraisonApi.update(id, { statut }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['bons-livraison'] })
      setStatusModalBl(null)
    },
  })

  const bls = data ?? []
  const hasActiveFilters = searchInput.trim() !== '' || statutFilter !== ''

  const shellProps = {
    shellClassName: 'module-shell--crm' as const,
    breadcrumbs: [
      { label: 'Accueil', to: '/' },
      { label: 'Commercial', to: '/crm' },
      { label: 'Bons de livraison' },
    ],
    moduleBarLabel: 'Commercial — Bons de livraison',
    title: 'Bons de livraison',
    subtitle: 'Bons de livraison client (BLC) : suivi par dossier, BC source et statuts de livraison.',
  }

  if (isLoading && !data) {
    return (
      <ModuleEntityShell {...shellProps} subtitle="Chargement…">
        <p className="text-muted">Chargement des bons de livraison…</p>
      </ModuleEntityShell>
    )
  }

  if (error) {
    return (
      <ModuleEntityShell {...shellProps}>
        <p className="error">Erreur : {(error as Error).message}</p>
      </ModuleEntityShell>
    )
  }

  return (
    <ModuleEntityShell {...shellProps}>
      {isLab ? (
        <p className="text-muted" style={{ margin: '0 0 0.75rem' }}>
          Les BLC se créent depuis <Link to="/planning/operations" className="link-inline">Planification › Opérations</Link> (onglet Exécuté, « Transformer en BLC »).
        </p>
      ) : null}

      <ListTableToolbar
        searchValue={searchInput}
        onSearchChange={setSearchInput}
        searchPlaceholder="N° BL, BC, client, référence ou titre dossier…"
        statusValue={statutFilter}
        onStatusChange={setStatutFilter}
        statusOptions={statusOptions}
        listControls={listControls}
        sortOptions={['created_at', { key: 'date', label: 'Date de livraison' }, 'numero', 'client', 'statut']}
        clientFilter={isLab}
        periodFilter
        columns={[
          { id: 'number', label: 'Code BLC' },
          { id: 'date', label: 'Date BLC' },
          { id: 'bc', label: 'Code BCC' },
          { id: 'status', label: 'Statut BLC' },
          { id: 'client', label: 'Client' },
          { id: 'chantier', label: 'Chantier' },
          { id: 'adresse', label: 'Adresse de livraison' },
          { id: 'montant', label: 'Montant HT' },
          { id: 'centre', label: 'Centre' },
          { id: 'transmis', label: 'Transmis par' },
          { id: 'actions', label: 'Actions' },
        ]}
        visibleColumns={visible}
        onToggleColumn={toggle}
        footer={
          hasActiveFilters ? (
            <>
              <span className="list-table-toolbar__footer-label">Filtres actifs</span>
              {searchInput.trim() !== '' ? (
                <span className="list-table-toolbar__chip">
                  <span className="list-table-toolbar__chip-text">Recherche : « {searchInput.trim()} »</span>
                  <button
                    type="button"
                    className="list-table-toolbar__chip-remove"
                    onClick={() => setSearchInput('')}
                    aria-label="Effacer la recherche"
                  >
                    ×
                  </button>
                </span>
              ) : null}
              {statutFilter ? (
                <span className="list-table-toolbar__chip">
                  <span className="list-table-toolbar__chip-text">
                    {STATUT_LABELS[statutFilter] ?? statutFilter}
                  </span>
                  <button
                    type="button"
                    className="list-table-toolbar__chip-remove"
                    onClick={() => setStatutFilter('')}
                    aria-label="Effacer le filtre statut"
                  >
                    ×
                  </button>
                </span>
              ) : null}
            </>
          ) : null
        }
      />

      <div className="card dossier-tab-panel dossier-tab-panel--table">
        <ListTablePanelHeader title="Bons de livraison" count={bls.length} />
        {bls.length > 0 ? (
          <div className="table-wrap">
            <table className="data-table data-table--compact">
              <thead>
                <tr>
                  {visible.number !== false && <th className="data-table__code">Code BLC</th>}
                  {visible.date !== false && <th>Date BLC</th>}
                  {visible.bc !== false && <th className="data-table__code">Code BCC</th>}
                  {visible.status !== false && <th>Statut BLC</th>}
                  {visible.client !== false && <th>Client</th>}
                  {visible.chantier !== false && <th>Chantier</th>}
                  {visible.adresse !== false && <th>Adresse de livraison</th>}
                  {visible.montant !== false && <th className="data-table__num">Montant HT</th>}
                  {visible.centre !== false && <th>Centre</th>}
                  {visible.transmis !== false && <th>Transmis par</th>}
                  {visible.actions !== false && isLab && <th className="data-table__actions">Actions</th>}
                </tr>
              </thead>
              <tbody>
                {bls.map((bl) => {
                  const st = bonLivraisonStatutBadgeProps(bl.statut)
                  const canDelete = isLab && bl.statut === 'brouillon'
                  return (
                    <tr
                      key={bl.id}
                      className="table-row-link"
                      onClick={(e) => {
                        if (shouldIgnoreTableRowClick(e.target)) return
                        navigate(`/bons-livraison/${bl.id}`)
                      }}
                    >
                      {visible.number !== false && (
                        <td className="data-table__code">
                          <Link
                            to={`/bons-livraison/${bl.id}`}
                            className="link-inline"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <code className="code-badge">{bl.numero}</code>
                          </Link>
                        </td>
                      )}
                      {visible.date !== false && <td>{formatAppDate(bl.date_livraison)}</td>}
                      {visible.bc !== false && (
                        <td className="data-table__code">
                          {bl.bon_commande_id ? (
                            <Link
                              to={`/bons-commande/${bl.bon_commande_id}`}
                              className="link-inline"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {bl.bonCommande?.numero ?? `#${bl.bon_commande_id}`}
                            </Link>
                          ) : (
                            '—'
                          )}
                        </td>
                      )}
                      {visible.status !== false && (
                        <td className="data-table__status">
                          {canConfirmCommercialDocs(user) ? (
                            <ClickableStatusBadge
                              variant={st.variant}
                              size="sm"
                              ariaLabel={`Changer le statut du bon ${bl.numero}`}
                              onClick={() => setStatusModalBl({ id: bl.id, numero: bl.numero, statut: bl.statut })}
                            >
                              {st.label}
                            </ClickableStatusBadge>
                          ) : (
                            <StatusBadge variant={st.variant} size="sm">
                              {st.label}
                            </StatusBadge>
                          )}
                        </td>
                      )}
                      {visible.client !== false && (
                        <td>{bl.dossier?.client?.name ?? bl.client?.name ?? '—'}</td>
                      )}
                      {visible.chantier !== false && <td>{bl.chantier?.name ?? '—'}</td>}
                      {visible.adresse !== false && <td>{bl.adresse_livraison ?? '—'}</td>}
                      {visible.montant !== false && (
                        <td className="data-table__num">
                          {bl.montant_ht != null ? `${Number(bl.montant_ht).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} DH` : '—'}
                        </td>
                      )}
                      {visible.centre !== false && <td>{bl.centre?.code ?? bl.centre_group?.code ?? '—'}</td>}
                      {visible.transmis !== false && <td>{bl.transmis_par?.name ?? '—'}</td>}
                      {visible.actions !== false && isLab ? (
                        <td className="data-table__actions" onClick={(e) => e.stopPropagation()}>
                          {canDelete ? (
                            <TableRowActions
                              onDelete={() => setDeleteTarget(bl)}
                              deleteLabel={`Supprimer le bon ${bl.numero}`}
                            />
                          ) : null}
                        </td>
                      ) : null}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="dossier-tab-empty">
            {hasActiveFilters
              ? 'Aucun bon de livraison ne correspond aux filtres.'
              : 'Aucun bon de livraison pour le moment.'}
          </p>
        )}
      </div>

      {statusModalBl ? (
        <StatusChangeModal
          title={`Statut — ${statusModalBl.numero}`}
          initialValue={statusModalBl.statut}
          options={statusOptions}
          isPending={statusMut.isPending}
          error={statusMut.isError ? (statusMut.error as Error).message : null}
          onClose={() => setStatusModalBl(null)}
          onSave={(statut) => statusMut.mutate({ id: statusModalBl.id, statut })}
        />
      ) : null}

      {deleteTarget ? (
        <ConfirmDialog
          title="Supprimer le bon de livraison"
          message={
            <>
              Supprimer définitivement le bon <strong>{deleteTarget.numero}</strong> ?
            </>
          }
          confirmLabel="Supprimer"
          variant="danger"
          loading={deleteMut.isPending}
          error={deleteMut.isError ? (deleteMut.error as Error).message : null}
          onConfirm={() => deleteMut.mutate(deleteTarget.id)}
          onCancel={() => {
            if (!deleteMut.isPending) setDeleteTarget(null)
          }}
        />
      ) : null}
    </ModuleEntityShell>
  )
}
