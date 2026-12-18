<?php

namespace App\Services;

use App\Models\AttachementHistorique;
use App\Models\BonCommande;
use App\Models\BonLivraison;
use App\Models\BonLivraisonLigne;
use App\Models\ClientContact;
use App\Models\RapportBC;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Module Facturation (lot 2) : suivi des attachements.
 * - statuts En cours / Envoyé / Validé / Clôturé, avec commentaire à chaque étape ;
 * - agent chargé du suivi : chaque agent ne voit que ses attachements, le responsable voit tout et affecte ;
 * - modification (interlocuteur, agent, références par jalon) avec historique ;
 * - simulation de facture (PU, HT, TVA, TTC).
 */
class AttachementSuiviService
{
    public const STATUT_LABELS = [
        BonLivraison::ATT_EN_COURS => 'En cours',
        BonLivraison::ATT_ENVOYE => 'Envoyé',
        BonLivraison::ATT_VALIDE => 'Validé',
        BonLivraison::ATT_CLOTURE => 'Clôturé',
    ];

    private const DEFAULT_TVA = 20.0;

    public function __construct(
        private readonly AttachementService $attachements,
        private readonly InvoiceService $invoices,
    ) {}

    /** Responsable : voit tous les attachements, affecte les agents, revient en arrière, clôture. */
    public function isManager(User $user): bool
    {
        return $user->isLabAdmin() || $user->isResponsable();
    }

    public function mayList(User $user): bool
    {
        return $user->isInternal() || $user->isResponsable();
    }

    public function mayAccess(User $user, BonLivraison $bl): bool
    {
        if ($this->isManager($user)) {
            return true;
        }

        return $this->mayList($user) && $bl->agent_id !== null && (int) $bl->agent_id === (int) $user->id;
    }

    /**
     * @param  array{statut?: ?string, client_id?: ?int, agent_id?: ?int, search?: ?string}  $filters
     * @return list<array<string, mixed>>
     */
    public function list(User $user, array $filters): array
    {
        $q = $this->baseQuery()->orderByDesc('bons_livraison.id');
        if (! $this->isManager($user)) {
            $q->where('agent_id', $user->id);
        } elseif (! empty($filters['agent_id'])) {
            $q->where('agent_id', (int) $filters['agent_id']);
        }
        if (! empty($filters['statut'])) {
            $q->where('attachement_statut', $filters['statut']);
        }
        if (! empty($filters['client_id'])) {
            $q->where('client_id', (int) $filters['client_id']);
        }

        $rows = $q->get()->map(fn (BonLivraison $bl) => $this->summary($bl));
        $search = mb_strtolower(trim((string) ($filters['search'] ?? '')));
        if ($search !== '') {
            $rows = $rows->filter(function (array $r) use ($search) {
                $hay = mb_strtolower(implode(' ', [
                    $r['numero'], $r['client']['name'] ?? '', $r['chantier']['name'] ?? '',
                    implode(' ', $r['references']), implode(' ', array_column($r['bons_commande'], 'numero')),
                    implode(' ', array_filter(array_column($r['bons_commande'], 'reference_bc_client'))),
                ]));

                return str_contains($hay, $search);
            });
        }

        return $rows->values()->all();
    }

    /** Fiche : en-tête, jalons avec leurs références, simulation, historique, listes de choix. */
    public function detail(BonLivraison $bl, User $user): array
    {
        $bl = $this->baseQuery()->whereKey($bl->id)->firstOrFail();
        $row = $this->summary($bl);
        $row['notes'] = $bl->notes;
        $row['statut_bl'] = $bl->statut;
        $row['jalons'] = $this->jalons($bl);
        $row['historique'] = $bl->historiques()->with('user:id,name')->orderByDesc('id')->get()
            ->map(fn (AttachementHistorique $h) => [
                'id' => (int) $h->id,
                'date' => $h->created_at?->toIso8601String(),
                'user' => $h->user ? ['id' => (int) $h->user->id, 'name' => $h->user->name] : null,
                'action' => $h->action,
                'description' => $h->description,
                'commentaire' => $h->commentaire,
            ])->values()->all();
        $row['contacts'] = ClientContact::query()->where('client_id', $bl->client_id)->orderBy('id')
            ->get(['id', 'prenom', 'nom', 'email'])
            ->map(fn ($c) => ['id' => (int) $c->id, 'name' => $this->contactName($c)])->values()->all();
        $row['agents'] = $this->isManager($user) ? $this->agents() : [];
        $row['droits'] = [
            'responsable' => $this->isManager($user),
            'modifier' => $bl->attachement_statut === BonLivraison::ATT_EN_COURS,
            'transitions' => $this->allowedTransitions($bl, $user),
        ];

        return $row;
    }

    /** Agents affectables : personnel interne. @return list<array{id: int, name: string}> */
    public function agents(): array
    {
        return User::query()
            ->whereIn('role', array_values(array_unique(array_merge(User::ROLES_INTERNAL, [User::ROLE_RESPONSABLE]))))
            ->orderBy('name')
            ->get(['id', 'name'])
            ->map(fn (User $u) => ['id' => (int) $u->id, 'name' => $u->name])
            ->values()->all();
    }

    /** @return list<string> */
    public function allowedTransitions(BonLivraison $bl, User $user): array
    {
        $order = BonLivraison::ATT_STATUTS;
        $idx = array_search($bl->attachement_statut, $order, true);
        $idx = $idx === false ? 0 : $idx;
        $out = [];
        // Étape suivante : agent ou responsable, sauf la clôture (responsable, puis facture au lot 3).
        if (isset($order[$idx + 1]) && ($order[$idx + 1] !== BonLivraison::ATT_CLOTURE || $this->isManager($user))) {
            $out[] = $order[$idx + 1];
        }
        // Retour à l'étape précédente : responsable uniquement.
        if ($idx > 0 && $this->isManager($user)) {
            $out[] = $order[$idx - 1];
        }

        return $out;
    }

    public function changeStatut(BonLivraison $bl, string $statut, User $user, ?string $commentaire): BonLivraison
    {
        if (! in_array($statut, $this->allowedTransitions($bl, $user), true)) {
            throw new \InvalidArgumentException('Passage au statut « '.(self::STATUT_LABELS[$statut] ?? $statut).' » non autorisé depuis « '
                .(self::STATUT_LABELS[$bl->attachement_statut] ?? $bl->attachement_statut).' ».');
        }
        if ($statut !== BonLivraison::ATT_EN_COURS && ! $bl->lignes()->exists()) {
            throw new \InvalidArgumentException('L\'attachement ne contient aucune ligne.');
        }
        $avant = $bl->attachement_statut;
        $bl->update(['attachement_statut' => $statut]);
        $this->log($bl, $user, 'statut', 'Statut : '.(self::STATUT_LABELS[$avant] ?? $avant).' → '.self::STATUT_LABELS[$statut], $commentaire, [
            'avant' => $avant, 'apres' => $statut,
        ]);

        return $bl;
    }

    /** @param array{contact_id?: ?int, agent_id?: ?int, notes?: ?string, commentaire?: ?string} $data */
    public function updateEntete(BonLivraison $bl, array $data, User $user): BonLivraison
    {
        $changes = [];
        $labels = [];
        if (array_key_exists('contact_id', $data) && (int) ($data['contact_id'] ?? 0) !== (int) ($bl->contact_id ?? 0)) {
            $contact = null;
            if ($data['contact_id'] !== null) {
                $contact = ClientContact::query()->where('client_id', $bl->client_id)->find((int) $data['contact_id']);
                if (! $contact) {
                    throw new \InvalidArgumentException('Interlocuteur invalide pour ce client.');
                }
            }
            $old = $bl->clientContact;
            $changes['contact_id'] = $contact?->id;
            $labels[] = 'Interlocuteur : '.($old ? $this->contactName($old) : '—').' → '.($contact ? $this->contactName($contact) : '—');
        }
        if (array_key_exists('agent_id', $data) && (int) ($data['agent_id'] ?? 0) !== (int) ($bl->agent_id ?? 0)) {
            if (! $this->isManager($user)) {
                throw new \InvalidArgumentException('Seul le responsable peut affecter l\'agent chargé du suivi.');
            }
            $agent = null;
            if ($data['agent_id'] !== null) {
                $agent = User::query()->find((int) $data['agent_id']);
                if (! $agent || ! collect($this->agents())->contains('id', (int) $agent->id)) {
                    throw new \InvalidArgumentException('Agent invalide.');
                }
            }
            $changes['agent_id'] = $agent?->id;
            $labels[] = 'Agent : '.($bl->agent?->name ?? '—').' → '.($agent?->name ?? '—');
        }
        if (array_key_exists('notes', $data) && (string) ($data['notes'] ?? '') !== (string) ($bl->notes ?? '')) {
            $changes['notes'] = $data['notes'];
            $labels[] = 'Notes modifiées';
        }
        if ($changes !== []) {
            $bl->update($changes);
            $this->log($bl, $user, 'modification', implode(' ; ', $labels), $data['commentaire'] ?? null, $changes);
        }

        return $bl;
    }

    /** Données du sélecteur de références pour modifier un attachement en cours. */
    public function edition(BonLivraison $bl): array
    {
        return $this->attachements->prepare($this->quoteIds($bl), (int) $bl->id);
    }

    /**
     * Remplace les références rapport par jalon ; les quantités sont recalculées (1 ligne = 1 référence).
     * Les lignes sans référence rapport (BLC historiques) sont conservées.
     *
     * @param  list<array{bon_commande_id: int, jalon_key: string, rapport_ids: list<int>}>  $jalons
     */
    public function updateReferences(BonLivraison $bl, array $jalons, User $user, ?string $commentaire): BonLivraison
    {
        if ($bl->attachement_statut !== BonLivraison::ATT_EN_COURS) {
            throw new \InvalidArgumentException('Seul un attachement « En cours » peut être modifié.');
        }
        $prepared = $this->edition($bl);
        $byKey = collect($prepared['jalons'])->keyBy(fn (array $j) => $j['bon_commande_id'].'|'.$j['jalon_key']);

        $wanted = [];
        foreach ($jalons as $sel) {
            $jalon = $byKey->get((int) $sel['bon_commande_id'].'|'.$sel['jalon_key']);
            if (! $jalon) {
                throw new \InvalidArgumentException('Jalon introuvable dans les devis de l\'attachement.');
            }
            $rapports = collect($jalon['rapports'])->keyBy('id');
            foreach (array_unique(array_map('intval', $sel['rapport_ids'] ?? [])) as $rid) {
                $r = $rapports->get($rid);
                if (! $r) {
                    throw new \InvalidArgumentException("Le rapport #{$rid} n'appartient pas au jalon « {$jalon['label']} ».");
                }
                if (! $r['selectable']) {
                    throw new \InvalidArgumentException(($r['reference_rapport'] ?: $r['numero']).' : '.$r['motif'].'.');
                }
                $wanted[$rid] = [$jalon, $r];
            }
        }

        return DB::transaction(function () use ($bl, $wanted, $user, $commentaire) {
            $ids = array_keys($wanted);
            RapportBC::query()->whereIn('id', $ids)->lockForUpdate()->get(['id']);
            foreach ($this->attachements->attachementsByRapport($ids) as $rid => $atts) {
                $others = array_filter($atts, fn ($a) => $a['id'] !== (int) $bl->id);
                if ($others !== []) {
                    throw new \InvalidArgumentException("Le rapport #{$rid} est déjà intégré dans l'attachement ".reset($others)['numero'].'.');
                }
            }

            $existing = $bl->lignes()->whereNotNull('rapport_bc_id')->get();
            $removed = [];
            foreach ($existing as $ligne) {
                if (! isset($wanted[(int) $ligne->rapport_bc_id])) {
                    $removed[] = $ligne->reference ?: '#'.$ligne->rapport_bc_id;
                    $bl->rapportBcs()->detach($ligne->rapport_bc_id);
                    $ligne->delete();
                }
            }
            $present = $existing->pluck('rapport_bc_id')->map(fn ($id) => (int) $id)->all();
            $added = [];
            foreach ($wanted as $rid => [$jalon, $r]) {
                if (in_array($rid, $present, true)) {
                    continue;
                }
                BonLivraisonLigne::query()->create([
                    'bon_livraison_id' => $bl->id,
                    'bon_commande_id' => $jalon['bon_commande_id'],
                    'bon_commande_ligne_id' => $jalon['bon_commande_ligne_id'],
                    'rapport_bc_id' => $rid,
                    'jalon_key' => $jalon['jalon_key'] === '_' ? null : $jalon['jalon_key'],
                    'libelle' => $jalon['label'],
                    'reference' => $r['reference_rapport'] ?: $r['numero'],
                    'quantite_livree' => 1,
                    'unite' => $jalon['unite'],
                    'montant_ht' => $jalon['prix_unitaire_ht'],
                ]);
                $bl->rapportBcs()->syncWithoutDetaching([$rid => ['notes' => null]]);
                $added[] = $r['reference_rapport'] ?: $r['numero'];
            }
            if ($bl->lignes()->count() === 0) {
                throw new \InvalidArgumentException('L\'attachement doit conserver au moins une référence.');
            }
            if ($added !== [] || $removed !== []) {
                $parts = [];
                if ($added !== []) {
                    $parts[] = 'Références ajoutées : '.implode(', ', $added);
                }
                if ($removed !== []) {
                    $parts[] = 'Références retirées : '.implode(', ', $removed);
                }
                $this->log($bl, $user, 'references', implode(' ; ', $parts), $commentaire, ['ajouts' => $added, 'retraits' => $removed]);
            }

            return $bl->fresh();
        });
    }

    /**
     * « Transformer en facture » : attachements d'un même client, chantier et statut (Validé),
     * jalons de même nom (et même PU / TVA) regroupés avec addition des quantités.
     *
     * @param  list<int>  $ids
     */
    public function previewFacture(array $ids, User $user): array
    {
        $ids = array_values(array_unique(array_map('intval', $ids)));
        $bls = $this->baseQuery()->whereIn('bons_livraison.id', $ids)->orderBy('bons_livraison.id')->get();
        if ($bls->count() !== count($ids) || $bls->isEmpty()) {
            throw new \InvalidArgumentException('Attachement introuvable.');
        }
        $summaries = [];
        foreach ($bls as $bl) {
            if (! $this->mayAccess($user, $bl)) {
                throw new \InvalidArgumentException("Vous n'avez pas accès à l'attachement {$bl->numero}.");
            }
            $summaries[$bl->id] = $this->summary($bl);
        }
        $first = $summaries[$bls->first()->id];
        foreach ($bls as $bl) {
            $sm = $summaries[$bl->id];
            if (($sm['client']['id'] ?? null) !== ($first['client']['id'] ?? null)) {
                throw new \InvalidArgumentException('Les attachements sélectionnés doivent appartenir au même client.');
            }
            if (($sm['chantier']['id'] ?? null) !== ($first['chantier']['id'] ?? null)) {
                throw new \InvalidArgumentException('Les attachements sélectionnés doivent concerner le même chantier.');
            }
            if ($sm['statut'] !== $first['statut']) {
                throw new \InvalidArgumentException('Les attachements sélectionnés doivent avoir le même statut.');
            }
        }
        foreach ($bls as $bl) {
            $sm = $summaries[$bl->id];
            if ($sm['factures'] !== []) {
                throw new \InvalidArgumentException("L'attachement {$bl->numero} est déjà facturé ({$sm['factures'][0]['number']}).");
            }
            if ($sm['statut'] !== BonLivraison::ATT_VALIDE) {
                throw new \InvalidArgumentException("L'attachement {$bl->numero} n'est pas validé : seuls les attachements « Validé » peuvent être facturés.");
            }
            if ($bl->lignes->isEmpty()) {
                throw new \InvalidArgumentException("L'attachement {$bl->numero} ne contient aucune ligne.");
            }
            foreach ($sm['bons_commande'] as $bc) {
                if ($this->invoices->isBonCommandeAlreadyInvoiced((int) $bc['id'])) {
                    throw new \InvalidArgumentException("Le bon de commande {$bc['numero']} de l'attachement {$bl->numero} a déjà été facturé directement.");
                }
            }
        }

        $groups = [];
        foreach ($bls as $bl) {
            foreach ($this->jalons($bl) as $j) {
                $key = mb_strtolower(trim((string) $j['label'])).'|'.($j['prix_unitaire_ht'] ?? 'x').'|'.$j['tva_rate'];
                if (! isset($groups[$key])) {
                    $groups[$key] = [
                        'label' => $j['label'], 'unite' => $j['unite'], 'quantite' => 0.0, 'prix_unitaire_ht' => (float) ($j['prix_unitaire_ht'] ?? 0),
                        'tva_rate' => (float) $j['tva_rate'], 'montant_ht' => 0.0, 'attachements' => [], 'bons_commande' => [], 'references' => [],
                    ];
                }
                $g = &$groups[$key];
                $g['quantite'] += (float) $j['quantite'];
                $g['montant_ht'] += (float) $j['montant_ht'];
                $g['attachements'][] = $bl->numero;
                $g['bons_commande'][] = $j['bon_commande_numero'];
                foreach ($j['references'] as $r) {
                    $g['references'][] = (string) $r['reference'];
                }
                unset($g);
            }
        }
        $lignes = array_values(array_map(function (array $g) {
            $g['attachements'] = array_values(array_unique($g['attachements']));
            $g['bons_commande'] = array_values(array_unique(array_filter($g['bons_commande'])));
            $g['montant_ht'] = round($g['montant_ht'], 2);
            $g['montant_tva'] = round($g['montant_ht'] * $g['tva_rate'] / 100, 2);
            $g['montant_ttc'] = round($g['montant_ht'] + $g['montant_tva'], 2);

            return $g;
        }, $groups));
        $ht = round(array_sum(array_column($lignes, 'montant_ht')), 2);
        $tva = round(array_sum(array_column($lignes, 'montant_tva')), 2);

        return [
            'client' => $first['client'],
            'chantier' => $first['chantier'],
            'attachements' => array_values($summaries),
            'lignes' => $lignes,
            'montant_ht' => $ht,
            'montant_tva' => $tva,
            'montant_ttc' => round($ht + $tva, 2),
        ];
    }

    /** @param list<int> $ids */
    public function facturer(array $ids, User $user, ?string $commentaire): \App\Models\Invoice
    {
        return DB::transaction(function () use ($ids, $user, $commentaire) {
            // Verrou : un attachement n'est facturé qu'une fois (double clic, deux onglets).
            BonLivraison::query()->whereIn('id', $ids)->lockForUpdate()->get(['id']);
            $preview = $this->previewFacture($ids, $user);
            $bls = BonLivraison::query()->whereIn('id', array_column($preview['attachements'], 'id'))->with('bonCommande')->orderBy('id')->get();
            $firstBl = $bls->first();
            $firstBc = $firstBl->bonCommande ?? BonCommande::query()->findOrFail($preview['attachements'][0]['bons_commande'][0]['id']);

            $invoice = $this->invoices->fromAttachements(
                $firstBc,
                (int) $preview['client']['id'],
                $firstBl->contact_id ? (int) $firstBl->contact_id : null,
                $preview['lignes'],
                ['source' => 'attachements', 'attachements' => array_map(fn (array $a) => [
                    'id' => $a['id'], 'numero' => $a['numero'], 'references' => $a['references'],
                    'bons_commande' => array_column($a['bons_commande'], 'numero'),
                ], $preview['attachements'])],
            );
            $invoice->attachements()->attach($bls->pluck('id'));
            foreach ($bls as $bl) {
                $avant = $bl->attachement_statut;
                $bl->update(['attachement_statut' => BonLivraison::ATT_CLOTURE]);
                $this->log($bl, $user, 'facturation', 'Facturé : '.$invoice->number.' — statut '.(self::STATUT_LABELS[$avant] ?? $avant).' → Clôturé', $commentaire, [
                    'invoice_id' => $invoice->id, 'avant' => $avant, 'apres' => BonLivraison::ATT_CLOTURE,
                ]);
            }

            return $invoice->fresh(['invoiceLines', 'client']);
        });
    }

    /** Facture supprimée : ses attachements redeviennent « Validé » et facturables. */
    public function onInvoiceDeleted(\App\Models\Invoice $invoice, ?User $user): void
    {
        foreach ($invoice->attachements()->get() as $bl) {
            $bl->update(['attachement_statut' => BonLivraison::ATT_VALIDE]);
            $this->log($bl, $user, 'facturation', 'Facture '.$invoice->number.' supprimée — statut Clôturé → Validé', null, ['invoice_id' => $invoice->id]);
        }
        $invoice->attachements()->detach();
    }

    public function log(BonLivraison $bl, ?User $user, string $action, string $description, ?string $commentaire = null, array $details = []): void
    {
        AttachementHistorique::query()->create([
            'bon_livraison_id' => $bl->id,
            'user_id' => $user?->id,
            'action' => $action,
            'description' => $description,
            'commentaire' => $commentaire !== null && trim($commentaire) !== '' ? trim($commentaire) : null,
            'details' => $details ?: null,
        ]);
    }

    private function baseQuery(): Builder
    {
        return BonLivraison::query()->with([
            'client:id,name',
            'clientContact:id,prenom,nom,email',
            'agent:id,name',
            'createur:id,name',
            'dossier:id,reference,site_id',
            'dossier.site:id,name',
            'bonCommande:id,numero,quote_id,reference_bc_client,date_commande,tva_rate,dossier_id',
            'bonCommande.quote:id,number,site_id,tva_rate',
            'bonCommande.quote.site:id,name',
            'lignes.bonCommandeLigne:id,prix_unitaire_ht',
            'lignes.bonCommande:id,numero,quote_id,reference_bc_client,date_commande,tva_rate',
            'lignes.bonCommande.quote:id,number,tva_rate',
            'lignes.rapportBc:id,numero,reference_rapport,statut',
            'invoices:id,number,status',
        ]);
    }

    /** @return Collection<int, BonCommande> */
    private function bonsCommande(BonLivraison $bl): Collection
    {
        $bcs = $bl->lignes->map(fn (BonLivraisonLigne $l) => $l->bonCommande)->filter();
        if ($bl->bonCommande) {
            $bcs->prepend($bl->bonCommande);
        }

        return $bcs->unique('id')->sortBy('id')->values();
    }

    /** @return list<int> */
    private function quoteIds(BonLivraison $bl): array
    {
        $bl->loadMissing(['bonCommande', 'lignes.bonCommande']);
        $ids = $this->bonsCommande($bl)->pluck('quote_id')->filter()->map(fn ($id) => (int) $id)->unique()->values()->all();
        if ($ids === []) {
            throw new \InvalidArgumentException('Cet attachement n\'est rattaché à aucun devis : modification des références impossible.');
        }

        return $ids;
    }

    private function lineHt(BonLivraisonLigne $l): float
    {
        if ($l->montant_ht !== null) {
            return (float) $l->montant_ht;
        }

        return (float) ($l->bonCommandeLigne?->prix_unitaire_ht ?? 0) * (float) ($l->quantite_livree ?? 0);
    }

    private function tvaRate(?BonCommande $bc): float
    {
        $rate = $bc?->tva_rate ?? $bc?->quote?->tva_rate;

        return $rate !== null ? (float) $rate : self::DEFAULT_TVA;
    }

    /** Lignes regroupées par jalon (BC + clé jalon), avec PU, quantité, HT, TVA, TTC. */
    private function jalons(BonLivraison $bl): array
    {
        $groups = [];
        foreach ($bl->lignes as $l) {
            $bcId = (int) ($l->bon_commande_id ?? $bl->bon_commande_id);
            $key = $bcId.'|'.($l->jalon_key ?: ($l->rapport_bc_id ? '_' : 'l'.$l->id));
            $bc = $l->bonCommande ?? $bl->bonCommande;
            if (! isset($groups[$key])) {
                $groups[$key] = [
                    'bon_commande_id' => $bcId,
                    'bon_commande_numero' => $bc?->numero,
                    'quote_number' => $bc?->quote?->number,
                    'jalon_key' => $l->jalon_key ?: '_',
                    'label' => $l->libelle,
                    'unite' => $l->unite,
                    'quantite' => 0.0,
                    'montant_ht' => 0.0,
                    'tva_rate' => $this->tvaRate($bc),
                    'references' => [],
                ];
            }
            $groups[$key]['quantite'] += (float) ($l->quantite_livree ?? 0);
            $groups[$key]['montant_ht'] += $this->lineHt($l);
            if ($l->rapport_bc_id) {
                $groups[$key]['references'][] = [
                    'ligne_id' => (int) $l->id,
                    'rapport_id' => (int) $l->rapport_bc_id,
                    'reference' => $l->reference ?: ($l->rapportBc?->reference_rapport ?? $l->rapportBc?->numero),
                ];
            }
        }

        return array_values(array_map(function (array $g) {
            $ht = round($g['montant_ht'], 2);
            $tva = round($ht * $g['tva_rate'] / 100, 2);
            $g['montant_ht'] = $ht;
            $g['prix_unitaire_ht'] = $g['quantite'] > 0 ? round($ht / $g['quantite'], 2) : null;
            $g['montant_tva'] = $tva;
            $g['montant_ttc'] = round($ht + $tva, 2);

            return $g;
        }, $groups));
    }

    private function summary(BonLivraison $bl): array
    {
        $jalons = $this->jalons($bl);
        $ht = round(array_sum(array_column($jalons, 'montant_ht')), 2);
        $tva = round(array_sum(array_column($jalons, 'montant_tva')), 2);
        $bcs = $this->bonsCommande($bl);
        $site = $bl->bonCommande?->quote?->site ?? $bl->dossier?->site;
        $refs = [];
        foreach ($jalons as $j) {
            foreach ($j['references'] as $r) {
                $refs[] = (string) $r['reference'];
            }
        }

        return [
            'id' => (int) $bl->id,
            'numero' => $bl->numero,
            'date' => $bl->date_livraison?->format('Y-m-d') ?? $bl->created_at?->format('Y-m-d'),
            'statut' => $bl->attachement_statut ?: BonLivraison::ATT_EN_COURS,
            'statut_label' => self::STATUT_LABELS[$bl->attachement_statut] ?? 'En cours',
            'client' => $bl->client ? ['id' => (int) $bl->client->id, 'name' => $bl->client->name] : null,
            'chantier' => $site ? ['id' => (int) $site->id, 'name' => $site->name] : null,
            'dossier' => $bl->dossier ? ['id' => (int) $bl->dossier->id, 'reference' => $bl->dossier->reference] : null,
            'montant_ht' => $ht,
            'montant_tva' => $tva,
            'montant_ttc' => round($ht + $tva, 2),
            'references' => $refs,
            'bons_commande' => $bcs->map(fn (BonCommande $bc) => [
                'id' => (int) $bc->id,
                'numero' => $bc->numero,
                'reference_bc_client' => $bc->reference_bc_client,
                'date_commande' => $bc->date_commande?->format('Y-m-d'),
                'quote' => $bc->quote ? ['id' => (int) $bc->quote->id, 'number' => $bc->quote->number] : null,
            ])->values()->all(),
            'interlocuteur' => $bl->clientContact ? ['id' => (int) $bl->clientContact->id, 'name' => $this->contactName($bl->clientContact)] : null,
            'agent' => $bl->agent ? ['id' => (int) $bl->agent->id, 'name' => $bl->agent->name] : null,
            'createur' => $bl->createur ? ['id' => (int) $bl->createur->id, 'name' => $bl->createur->name] : null,
            'factures' => $bl->invoices->map(fn ($i) => ['id' => (int) $i->id, 'number' => (string) $i->number, 'status' => (string) $i->status])->values()->all(),
        ];
    }

    private function contactName(ClientContact $c): string
    {
        return trim(($c->prenom ?? '').' '.($c->nom ?? '')) ?: ($c->email ?: 'Contact #'.$c->id);
    }
}
