import SearchableSelect, { type SearchableSelectOption } from './SearchableSelect'

type Props = {
  options: SearchableSelectOption[]
  value: number | string | '' | null | undefined
  /** Reçoit l'identifiant choisi sous forme de texte, '' si rien — comme un <select>. */
  onChange: (value: string) => void
  emptyLabel?: string
  placeholder?: string
  required?: boolean
  disabled?: boolean
  /** Nom du champ, pour les formulaires lus avec FormData. */
  name?: string
}

/**
 * Remplace un <select> sur une grande liste (clients, chantiers, dossiers) : on tape quelques
 * lettres, seuls les premiers résultats s'affichent. Garde la validation « obligatoire » du
 * navigateur et le nom du champ.
 */
export default function SelectRecherche({
  options,
  value,
  onChange,
  emptyLabel = 'Choisir…',
  placeholder,
  required = false,
  disabled = false,
  name,
}: Props) {
  const valeur = value == null || value === 0 ? '' : String(value)
  return (
    <div className="select-recherche">
      <SearchableSelect
        options={options}
        value={valeur}
        onChange={(v) => onChange(v === '' ? '' : String(v))}
        emptyLabel={emptyLabel}
        placeholder={placeholder}
        disabled={disabled}
      />
      {(required || name) && (
        <input
          className="select-recherche__valeur"
          name={name}
          value={valeur}
          onChange={() => {}}
          required={required}
          tabIndex={-1}
          aria-hidden="true"
        />
      )}
    </div>
  )
}
