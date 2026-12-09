import { useEffect, useMemo, useRef } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { HELP_PROCEDURES, HELP_SERVICES } from '../help/procedures'
import type { HelpLink, HelpProcedure, HelpServiceKey } from '../help/types'
import { useAuth } from '../contexts/AuthContext'

const OVERVIEW = 'apercu'
const BY_ID = new Map(HELP_PROCEDURES.map((p) => [p.id, p]))

/** Chaîne principale d'une affaire, affichée sur l'onglet « Vue d'ensemble ». */
const MAIN_CHAIN = ['client', 'chantier', 'dossier', 'devis', 'bon-commande', 'ordre-mission', 'tache', 'reception', 'rapport-essais', 'bon-livraison', 'facture']

function normalize(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

function searchableText(p: HelpProcedure): string {
  return normalize(
    [p.title, p.intro, p.where.label, p.numbering, ...(p.prerequisites ?? []), ...p.steps, ...(p.required ?? []),
      ...(p.statuses ?? []), ...(p.tips ?? [])].filter(Boolean).join(' '),
  )
}

function DocLinks({ links, onOpen }: { links: HelpLink[]; onOpen: (id: string) => void }) {
  return (
    <ul className="help-links">
      {links.map((l) => {
        const target = BY_ID.get(l.doc)
        return (
          <li key={l.doc + (l.note ?? '')}>
            {target ? (
              <button type="button" className="help-chip" onClick={() => onOpen(l.doc)}>
                {target.title}
              </button>
            ) : (
              <span className="help-chip help-chip--static">{l.doc}</span>
            )}
            {l.note && <span className="help-links__note">{l.note}</span>}
          </li>
        )
      })}
    </ul>
  )
}

function ProcedureCard({ p, open, onToggle, onOpen }: {
  p: HelpProcedure
  open: boolean
  onToggle: (id: string, open: boolean) => void
  onOpen: (id: string) => void
}) {
  const ref = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    if (open) ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [open])

  return (
    <details
      ref={ref}
      id={`aide-${p.id}`}
      className="help-proc card"
      open={open}
      onToggle={(e) => {
        const isOpen = (e.currentTarget as HTMLDetailsElement).open
        if (isOpen !== open) onToggle(p.id, isOpen)
      }}
    >
      <summary className="help-proc__summary">
        <span className="help-proc__title">{p.title}</span>
        <span className="help-proc__intro">{p.intro}</span>
      </summary>
      <div className="help-proc__body">
        <p className="help-proc__where">
          <span className="help-proc__label">Où</span>
          {p.where.to ? <Link to={p.where.to}>{p.where.label}</Link> : p.where.label}
          {p.numbering && (
            <>
              <span className="help-proc__label help-proc__label--inline">Numéro</span>
              <code>{p.numbering}</code>
            </>
          )}
        </p>

        {p.prerequisites && p.prerequisites.length > 0 && (
          <section>
            <h3 className="help-proc__h">Avant de commencer</h3>
            <ul>{p.prerequisites.map((t) => <li key={t}>{t}</li>)}</ul>
          </section>
        )}

        <section>
          <h3 className="help-proc__h">Étapes</h3>
          <ol className="help-steps">{p.steps.map((t) => <li key={t}>{t}</li>)}</ol>
        </section>

        {p.required && p.required.length > 0 && (
          <section>
            <h3 className="help-proc__h">Champs obligatoires</h3>
            <ul className="help-required">{p.required.map((t) => <li key={t}>{t}</li>)}</ul>
          </section>
        )}

        {(p.parents?.length || p.children?.length) ? (
          <section className="help-proc__rel">
            {p.parents && p.parents.length > 0 && (
              <div>
                <h3 className="help-proc__h">Rattaché à</h3>
                <DocLinks links={p.parents} onOpen={onOpen} />
              </div>
            )}
            {p.children && p.children.length > 0 && (
              <div>
                <h3 className="help-proc__h">Permet de créer / crée</h3>
                <DocLinks links={p.children} onOpen={onOpen} />
              </div>
            )}
          </section>
        ) : null}

        {p.statuses && p.statuses.length > 0 && (
          <section>
            <h3 className="help-proc__h">Statuts</h3>
            <p className="help-statuses">{p.statuses.map((s) => <span key={s} className="help-status">{s}</span>)}</p>
          </section>
        )}

        {p.tips && p.tips.length > 0 && (
          <section className="help-tips">
            <h3 className="help-proc__h">À savoir</h3>
            <ul>{p.tips.map((t) => <li key={t}>{t}</li>)}</ul>
          </section>
        )}
      </div>
    </details>
  )
}

export default function HelpCenterPage() {
  const { user } = useAuth()
  const [params, setParams] = useSearchParams()
  const query = params.get('q') ?? ''
  const openDoc = params.get('doc')
  const docService = openDoc ? BY_ID.get(openDoc)?.service : undefined
  const service = (params.get('service') ?? docService ?? OVERVIEW) as HelpServiceKey | typeof OVERVIEW

  const update = (next: Record<string, string | null>) => {
    const p = new URLSearchParams(params)
    for (const [k, v] of Object.entries(next)) {
      if (v) p.set(k, v)
      else p.delete(k)
    }
    setParams(p, { replace: true })
  }
  const openProcedure = (id: string) => update({ doc: id, service: BY_ID.get(id)?.service ?? null, q: null })

  const results = useMemo(() => {
    const words = normalize(query).split(/\s+/).filter(Boolean)
    if (words.length === 0) return null
    return HELP_PROCEDURES.filter((p) => {
      const text = searchableText(p)
      return words.every((w) => text.includes(w))
    })
  }, [query])

  const visible = results ?? HELP_PROCEDURES.filter((p) => p.service === service)
  const currentService = HELP_SERVICES.find((s) => s.key === service)

  return (
    <div className="reports-hub help-center">
      <header className="reports-hub__head">
        <p className="hub-kicker">Aide</p>
        <h1 className="reports-hub__title">Guide des procédures</h1>
        <p className="reports-hub__lead">
          Pour chaque service : comment créer chaque document, ce qu'il faut avant, et à quoi il est relié.
        </p>
      </header>

      <div className="help-search">
        <input
          type="search"
          className="input"
          placeholder="Rechercher une procédure (ex. facture, FOLD, reliquat…)"
          aria-label="Rechercher dans l'aide"
          value={query}
          onChange={(e) => update({ q: e.target.value || null, doc: null })}
        />
      </div>

      {!results && (
        <nav className="reports-hub__tabs" aria-label="Services">
          <button
            type="button"
            className={`reports-hub__tab${service === OVERVIEW ? ' reports-hub__tab--active' : ''}`}
            onClick={() => update({ service: null, doc: null })}
          >
            Vue d'ensemble
          </button>
          {HELP_SERVICES.map((s) => (
            <button
              key={s.key}
              type="button"
              className={`reports-hub__tab${service === s.key ? ' reports-hub__tab--active' : ''}`}
              onClick={() => update({ service: s.key, doc: null })}
            >
              {s.label}
            </button>
          ))}
        </nav>
      )}

      <div className="reports-hub__panel">
        {results && (
          <p className="help-count">
            {results.length === 0 ? 'Aucune procédure ne correspond à cette recherche.' : `${results.length} procédure(s) trouvée(s).`}
          </p>
        )}

        {!results && service === OVERVIEW && (
          <>
            <section className="card">
              <h2 className="card__title">Le parcours d'une affaire</h2>
              <p className="help-muted">Cliquez sur une étape pour ouvrir sa procédure.</p>
              <ol className="help-chain">
                {MAIN_CHAIN.map((id) => {
                  const p = BY_ID.get(id)
                  return p ? (
                    <li key={id}>
                      <button type="button" className="help-chain__step" onClick={() => openProcedure(id)}>
                        <strong>{p.title}</strong>
                        <small>{HELP_SERVICES.find((s) => s.key === p.service)?.label}</small>
                      </button>
                    </li>
                  ) : null
                })}
              </ol>
            </section>
            <section className="help-services">
              {HELP_SERVICES.map((s) => (
                <button key={s.key} type="button" className="card help-service" onClick={() => update({ service: s.key })}>
                  <strong>{s.label}</strong>
                  <span>{s.summary}</span>
                  <small>{HELP_PROCEDURES.filter((p) => p.service === s.key).length} procédure(s)</small>
                </button>
              ))}
            </section>
          </>
        )}

        {!results && currentService && <p className="help-muted help-service-lead">{currentService.summary}</p>}

        {(results || service !== OVERVIEW) && visible.map((p) => (
          <ProcedureCard
            key={p.id}
            p={p}
            open={openDoc === p.id || (results !== null && results.length === 1)}
            onToggle={(id, isOpen) => update({ doc: isOpen ? id : null })}
            onOpen={openProcedure}
          />
        ))}

        {user?.role === 'lab_admin' && (
          <p className="help-muted help-api-link">
            Documentation technique de l'API : <Link to="/aide/api">schéma OpenAPI</Link>.
          </p>
        )}
      </div>
    </div>
  )
}
