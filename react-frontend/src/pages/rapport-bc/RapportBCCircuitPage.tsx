import { Link } from 'react-router-dom'
import ModuleEntityShell from '../../components/module/ModuleEntityShell'
import CircuitEditor from '../../components/circuit/CircuitEditor'

/** Rapports de mission — circuit de validation paramétrable : statuts, droits par statut, groupes et transitions. */
export default function RapportBCCircuitPage() {
  return (
    <ModuleEntityShell
      breadcrumbs={[{ label: 'Accueil', to: '/' }, { label: 'Rapports de mission', to: '/rapport-bc' }, { label: 'Circuit de validation' }]}
      moduleBarLabel="Rapports de mission"
      title="Circuit de validation des rapports de mission"
      subtitle="Même principe que pour les rapports béton : statuts libres, droits de modification et d’impression par statut, groupes et transitions."
      actions={<Link to="/rapport-bc" className="btn btn-secondary btn-sm">Tous les rapports</Link>}
    >
      <CircuitEditor module="rapport_bc" />
    </ModuleEntityShell>
  )
}
