<?php

namespace App\Services;

use App\Models\BonCommande;
use App\Models\BonLivraison;
use App\Models\BonLivraisonLigne;
use App\Models\DocumentSequence;
use App\Models\Quote;
use App\Models\RapportBC;
use App\Models\User;
use App\Support\ClientFilialeResolver;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Module Facturation (lot 1) :
 * - suivi des rapports facturés / non facturés ;
 * - attachement (ex-BLC) créé depuis plusieurs devis d'un même client et chantier,
 *   avec sélection des références rapport par jalon (quantité = nombre de références).
 */
class AttachementService
{
    /** Statuts de rapport intégrables dans un attachement (rapport validé, « 30 – à imprimer »). */
    public const RAPPORT_STATUTS_ELIGIBLES = [RapportBC::STATUT_VALIDE, RapportBC::STATUT_ARCHIVE];

    public function __construct(
        private readonly OperationsService $operations,
        private readonly DocumentSequenceService $sequences,
    ) {}

    /**
     * Rapports déjà intégrés dans un attachement : id rapport → [{id, numero, statut}].
     *
     * @param  list<int>|null  $rapportIds
     * @return array<int, list<array{id: int, numero: string, statut: string}>>
     */
    public function attachementsByRapport(?array $rapportIds = null): array
    {
        $out = [];
        $push = function (int $rapportId, BonLivraison $bl) use (&$out) {
            foreach ($out[$rapportId] ?? [] as $existing) {
                if ($existing['id'] === (int) $bl->id) {
                    return;
                }
            }
            $out[$rapportId][] = ['id' => (int) $bl->id, 'numero' => (string) $bl->numero, 'statut' => (string) $bl->statut];
        };

        BonLivraisonLigne::query()
            ->whereNotNull('rapport_bc_id')
            ->when($rapportIds !== null, fn ($q) => $q->whereIn('rapport_bc_id', $rapportIds))
            ->whereHas('bonLivraison')
            ->with('bonLivraison:id,numero,statut')
            ->get(['id', 'bon_livraison_id', 'rapport_bc_id'])
            ->each(fn (BonLivraisonLigne $l) => $push((int) $l->rapport_bc_id, $l->bonLivraison));

        DB::table('bon_livraison_rapport_bcs')
            ->join('bons_livraison', 'bons_livraison.id', '=', 'bon_livraison_rapport_bcs.bon_livraison_id')
            ->whereNull('bons_livraison.deleted_at')
            ->when($rapportIds !== null, fn ($q) => $q->whereIn('bon_livraison_rapport_bcs.rapport_bc_id', $rapportIds))
            ->get(['bon_livraison_rapport_bcs.rapport_bc_id', 'bons_livraison.id', 'bons_livraison.numero', 'bons_livraison.statut'])
            ->each(function ($row) use ($push) {
                $bl = new BonLivraison;
                $bl->id = $row->id;
                $bl->numero = $row->numero;
                $bl->statut = $row->statut;
                $push((int) $row->rapport_bc_id, $bl);
            });

        return $out;
    }

    /**
     * Fenêtre « Rapports » du volet Commercial.
     *
     * @param  array{onglet?: ?string, client_id?: ?int, site_id?: ?int, dossier_id?: ?int, bon_commande_id?: ?int, quote_id?: ?int, statut?: ?string, search?: ?string}  $filters
     * @return array{data: list<array<string, mixed>>, counts: array{factures: int, non_factures: int}}
     */
    public function rapports(array $filters): array
    {
        $rapports = RapportBC::query()
            ->whereNotNull('bon_commande_id')
            ->whereHas('bonCommande')
            ->with([
                'bonCommande:id,numero,quote_id,dossier_id,client_id',
                'bonCommande.client:id,name',
                'bonCommande.quote:id,number,site_id',
                'bonCommande.quote.site:id,name',
                'bonCommande.dossier:id,reference,titre,site_id',
                'bonCommande.dossier.site:id,name',
                'bonCommande.invoices:id,number,status',
            ])
            ->when($filters['client_id'] ?? null, fn ($q, $v) => $q->whereHas('bonCommande', fn ($b) => $b->where('client_id', $v)))
            ->when($filters['dossier_id'] ?? null, fn ($q, $v) => $q->whereHas('bonCommande', fn ($b) => $b->where('dossier_id', $v)))
            ->when($filters['bon_commande_id'] ?? null, fn ($q, $v) => $q->where('bon_commande_id', $v))
            ->when($filters['quote_id'] ?? null, fn ($q, $v) => $q->whereHas('bonCommande', fn ($b) => $b->where('quote_id', $v)))
            ->when($filters['statut'] ?? null, fn ($q, $v) => $q->where('statut', $v))
            ->orderByDesc('id')
            ->get();

        $attachements = $this->attachementsByRapport($rapports->pluck('id')->map(fn ($id) => (int) $id)->all());
        $search = mb_strtolower(trim((string) ($filters['search'] ?? '')));
        $siteId = isset($filters['site_id']) && $filters['site_id'] ? (int) $filters['site_id'] : null;

        $blIds = [];
        foreach ($attachements as $list) {
            foreach ($list as $a) {
                $blIds[$a['id']] = true;
            }
        }
        $invoicesByBl = [];
        if ($blIds !== []) {
            DB::table('invoice_bon_livraison')->join('invoices', 'invoices.id', '=', 'invoice_bon_livraison.invoice_id')
                ->whereIn('invoice_bon_livraison.bon_livraison_id', array_keys($blIds))
                ->get(['invoice_bon_livraison.bon_livraison_id', 'invoices.id', 'invoices.number', 'invoices.status'])
                ->each(function ($row) use (&$invoicesByBl) {
                    $invoicesByBl[(int) $row->bon_livraison_id][] = ['id' => (int) $row->id, 'number' => (string) $row->number, 'status' => (string) $row->status];
                });
        }

        $rows = $rapports->map(function (RapportBC $r) use ($attachements, $invoicesByBl) {
            $bc = $r->bonCommande;
            $site = $bc?->quote?->site ?? $bc?->dossier?->site;
            $factures = $bc?->invoices
                ? $bc->invoices->map(fn ($i) => ['id' => (int) $i->id, 'number' => (string) $i->number, 'status' => (string) $i->status])->values()->all()
                : [];
            $atts = $attachements[(int) $r->id] ?? [];
            foreach ($atts as $a) {
                foreach ($invoicesByBl[$a['id']] ?? [] as $inv) {
                    if (! in_array($inv['id'], array_column($factures, 'id'), true)) {
                        $factures[] = $inv;
                    }
                }
            }

            return [
                'id' => (int) $r->id,
                'numero' => $r->numero,
                'reference_rapport' => $r->reference_rapport,
                'titre' => $r->titre,
                'statut' => $r->statut,
                'jalon_label' => $r->jalon_label,
                'client' => $bc?->client ? ['id' => (int) $bc->client->id, 'name' => $bc->client->name] : null,
                'chantier' => $site ? ['id' => (int) $site->id, 'name' => $site->name] : null,
                'dossier' => $bc?->dossier ? ['id' => (int) $bc->dossier->id, 'reference' => $bc->dossier->reference] : null,
                'bon_commande' => $bc ? ['id' => (int) $bc->id, 'numero' => $bc->numero] : null,
                'devis' => $bc?->quote ? ['id' => (int) $bc->quote->id, 'number' => $bc->quote->number] : null,
                'attachements' => $atts,
                'factures' => $factures,
                'facture' => $atts !== [] || $factures !== [],
            ];
        })
            ->filter(fn (array $row) => $siteId === null || ($row['chantier']['id'] ?? null) === $siteId)
            ->filter(fn (array $row) => $search === '' || $this->rowMatches($row, $search))
            ->values();

        $onglet = $filters['onglet'] ?? null;
        $data = match ($onglet) {
            'factures' => $rows->where('facture', true),
            'non_factures' => $rows->where('facture', false),
            default => $rows,
        };

        return [
            'data' => $data->values()->all(),
            'counts' => [
                'factures' => $rows->where('facture', true)->count(),
                'non_factures' => $rows->where('facture', false)->count(),
            ],
        ];
    }

    private function rowMatches(array $row, string $search): bool
    {
        $haystack = mb_strtolower(implode(' ', array_filter([
            $row['numero'], $row['reference_rapport'], $row['titre'], $row['jalon_label'],
            $row['client']['name'] ?? null, $row['chantier']['name'] ?? null,
            $row['dossier']['reference'] ?? null, $row['bon_commande']['numero'] ?? null, $row['devis']['number'] ?? null,
            ...array_column($row['attachements'], 'numero'),
            ...array_column($row['factures'], 'number'),
        ])));

        return str_contains($haystack, $search);
    }

    /**
     * Devis sélectionnés → client, chantier, bons de commande et jalons avec leurs références rapport.
     *
     * @param  list<int>  $quoteIds
     * @return array<string, mixed>
     */
    public function prepare(array $quoteIds, ?int $forBonLivraisonId = null): array
    {
        [$quotes, $bcs] = $this->loadQuotesAndBcs($quoteIds);
        $first = $quotes->first();
        $site = $first->site ?? $first->dossier?->site;

        $rapports = RapportBC::query()
            ->whereIn('bon_commande_id', $bcs->pluck('id'))
            ->orderBy('id')
            ->get();
        $attachements = $this->attachementsByRapport($rapports->pluck('id')->map(fn ($id) => (int) $id)->all());

        $jalons = [];
        foreach ($bcs as $bc) {
            // Jalons du devis d'abord (une ligne par jalon), puis lignes de BC hors jalon.
            foreach ($bc->quote?->meta['devis_jalons'] ?? [] as $meta) {
                $id = trim((string) ($meta['id'] ?? ''));
                if ($id === '') {
                    continue;
                }
                $jalons[$bc->id.'|j:'.$id] = $this->jalonRow($bc, [
                    'key' => 'j:'.$id,
                    'label' => trim((string) ($meta['libelle'] ?? '')) ?: 'Jalon '.$id,
                    'code' => $meta['s2g_code'] ?? null,
                    'quantite' => isset($meta['quantity']) ? (float) $meta['quantity'] : 1.0,
                    'unite' => $meta['unite'] ?? null,
                    'montant_ht' => isset($meta['montant_ht']) ? (float) $meta['montant_ht'] : null,
                ], null);
            }
            foreach ($bc->lignes->sortBy('ordre') as $ligne) {
                $j = $this->operations->jalonForLigne($bc, $ligne);
                $k = $bc->id.'|'.$j['key'];
                if (isset($jalons[$k])) {
                    continue;
                }
                $jalons[$k] = $this->jalonRow($bc, $j, $j['key'] === 'l:'.$ligne->id ? (int) $ligne->id : null);
            }
        }
        foreach ($rapports as $r) {
            $k = $r->bon_commande_id.'|'.($r->jalon_key ?: '_');
            if (! isset($jalons[$k])) {
                $bc = $bcs->firstWhere('id', $r->bon_commande_id);
                $jalons[$k] = $this->jalonRow($bc, [
                    'key' => $r->jalon_key ?: '_', 'label' => $r->jalon_label ?: ($r->titre ?: 'Hors jalon'),
                    'code' => null, 'quantite' => null, 'unite' => null, 'montant_ht' => null,
                ], null);
            }
            $all = $attachements[(int) $r->id] ?? [];
            // Modification d'un attachement : ses propres références restent sélectionnables.
            $selected = $forBonLivraisonId !== null && in_array($forBonLivraisonId, array_column($all, 'id'), true);
            $already = array_values(array_filter($all, fn (array $a) => $a['id'] !== $forBonLivraisonId));
            $eligible = in_array($r->statut, self::RAPPORT_STATUTS_ELIGIBLES, true) && $r->reference_rapport;
            $jalons[$k]['rapports'][] = [
                'id' => (int) $r->id,
                'numero' => $r->numero,
                'reference_rapport' => $r->reference_rapport,
                'titre' => $r->titre,
                'statut' => $r->statut,
                'numero_pv' => $r->numero_pv,
                'reference_labo' => $r->reference_labo,
                'attachements' => $already,
                'selected' => $selected,
                'selectable' => $already === [] && ((bool) $eligible || $selected),
                'motif' => $already !== []
                    ? 'Déjà dans l\'attachement '.implode(', ', array_column($already, 'numero'))
                    : (($eligible || $selected) ? null : ($r->reference_rapport ? 'Rapport non validé' : 'Rapport non référencé')),
            ];
        }

        return [
            'client' => ['id' => (int) $first->client->id, 'name' => $first->client->name],
            'chantier' => $site ? ['id' => (int) $site->id, 'name' => $site->name] : null,
            'devis' => $quotes->map(fn (Quote $q) => ['id' => (int) $q->id, 'number' => $q->number])->values()->all(),
            'bons_commande' => $bcs->map(fn (BonCommande $bc) => [
                'id' => (int) $bc->id, 'numero' => $bc->numero, 'quote_id' => (int) $bc->quote_id,
                'reference_bc_client' => $bc->reference_bc_client, 'date_commande' => $bc->date_commande?->format('Y-m-d'),
            ])->values()->all(),
            'jalons' => array_values($jalons),
            'contacts' => $first->client->contacts()->orderBy('id')->get(['id', 'prenom', 'nom', 'email'])
                ->map(fn ($c) => [
                    'id' => (int) $c->id,
                    'name' => trim(($c->prenom ?? '').' '.($c->nom ?? '')) ?: ($c->email ?: 'Contact #'.$c->id),
                    'email' => $c->email,
                ])->values()->all(),
            'contact_id' => $bcs->first()?->contact_id ? (int) $bcs->first()->contact_id : null,
        ];
    }

    /**
     * Crée l'attachement : une ligne par référence rapport (quantité 1), regroupées par jalon.
     *
     * @param  list<int>  $quoteIds
     * @param  list<array{bon_commande_id: int, jalon_key: string, rapport_ids: list<int>}>  $jalons
     */
    public function create(array $quoteIds, array $jalons, User $user, ?int $contactId = null, ?string $notes = null): BonLivraison
    {
        $prepared = $this->prepare($quoteIds);
        $byKey = collect($prepared['jalons'])->keyBy(fn (array $j) => $j['bon_commande_id'].'|'.$j['jalon_key']);

        $selection = [];
        $seen = [];
        foreach ($jalons as $sel) {
            $k = (int) $sel['bon_commande_id'].'|'.$sel['jalon_key'];
            $jalon = $byKey->get($k);
            if (! $jalon) {
                throw new \InvalidArgumentException('Jalon introuvable dans les devis sélectionnés.');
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
                if (isset($seen[$rid])) {
                    continue;
                }
                $seen[$rid] = true;
                $selection[] = [$jalon, $r];
            }
        }
        if ($selection === []) {
            throw new \InvalidArgumentException('Sélectionnez au moins une référence rapport.');
        }
        if ($contactId !== null && ! collect($prepared['contacts'])->contains('id', $contactId)) {
            throw new \InvalidArgumentException('Interlocuteur invalide pour ce client.');
        }

        [, $bcs] = $this->loadQuotesAndBcs($quoteIds);
        $usedBcIds = array_values(array_unique(array_map(fn ($s) => (int) $s[0]['bon_commande_id'], $selection)));
        $mainBc = $bcs->firstWhere('id', $usedBcIds[0]);

        return DB::transaction(function () use ($mainBc, $selection, $user, $contactId, $notes) {
            // Verrou : un rapport ne peut entrer que dans un seul attachement (double clic, deux onglets).
            $ids = array_map(fn ($s) => (int) $s[1]['id'], $selection);
            RapportBC::query()->whereIn('id', $ids)->lockForUpdate()->get(['id']);
            $taken = $this->attachementsByRapport($ids);
            if ($taken !== []) {
                $rid = array_key_first($taken);
                throw new \InvalidArgumentException("Le rapport #{$rid} est déjà intégré dans l'attachement ".$taken[$rid][0]['numero'].'.');
            }

            $mainBc->loadMissing('quote.site', 'dossier.site');
            $filialeCode = $mainBc->quote
                ? ClientFilialeResolver::codeForQuote($mainBc->quote)
                : ClientFilialeResolver::codeForSite($mainBc->dossier?->site);

            $bl = BonLivraison::query()->create([
                'numero' => $this->sequences->next(DocumentSequence::TYPE_BON_LIVRAISON, $filialeCode),
                'bon_commande_id' => $mainBc->id,
                'dossier_id' => $mainBc->dossier_id,
                'lab_centre_group_id' => $mainBc->lab_centre_group_id,
                'client_id' => $mainBc->client_id,
                'contact_id' => $contactId ?? $mainBc->contact_id,
                'statut' => BonLivraison::STATUT_BROUILLON,
                'date_livraison' => now()->toDateString(),
                'notes' => $notes,
                'created_by' => $user->id,
            ]);

            foreach ($selection as [$jalon, $r]) {
                BonLivraisonLigne::query()->create([
                    'bon_livraison_id' => $bl->id,
                    'bon_commande_id' => $jalon['bon_commande_id'],
                    'bon_commande_ligne_id' => $jalon['bon_commande_ligne_id'],
                    'rapport_bc_id' => $r['id'],
                    'jalon_key' => $jalon['jalon_key'] === '_' ? null : $jalon['jalon_key'],
                    'libelle' => $jalon['label'],
                    'reference' => $r['reference_rapport'] ?: $r['numero'],
                    'quantite_livree' => 1,
                    'unite' => $jalon['unite'],
                    'montant_ht' => $jalon['prix_unitaire_ht'],
                ]);
                $bl->rapportBcs()->syncWithoutDetaching([$r['id'] => ['notes' => null]]);
            }
            \App\Models\AttachementHistorique::query()->create([
                'bon_livraison_id' => $bl->id,
                'user_id' => $user->id,
                'action' => 'creation',
                'description' => 'Création de l\'attachement ('.count($selection).' référence'.(count($selection) > 1 ? 's' : '').')',
                'commentaire' => $notes !== null && trim($notes) !== '' ? trim($notes) : null,
            ]);

            return $bl->load('lignes');
        });
    }

    /**
     * @param  list<int>  $quoteIds
     * @return array{0: Collection<int, Quote>, 1: Collection<int, BonCommande>}
     */
    private function loadQuotesAndBcs(array $quoteIds): array
    {
        $quoteIds = array_values(array_unique(array_map('intval', $quoteIds)));
        $quotes = Quote::query()
            ->whereIn('id', $quoteIds)
            ->with(['client:id,name', 'site:id,name', 'dossier:id,site_id', 'dossier.site:id,name'])
            ->orderBy('id')
            ->get();
        if ($quotes->count() !== count($quoteIds) || $quotes->isEmpty()) {
            throw new \InvalidArgumentException('Devis introuvable.');
        }
        if ($quotes->pluck('client_id')->unique()->count() > 1) {
            throw new \InvalidArgumentException('Les devis sélectionnés doivent appartenir au même client.');
        }
        $siteIds = $quotes->map(fn (Quote $q) => $q->site_id ?? $q->dossier?->site_id)->unique();
        if ($siteIds->count() > 1) {
            throw new \InvalidArgumentException('Les devis sélectionnés doivent concerner le même chantier.');
        }

        $bcs = BonCommande::query()
            ->whereIn('quote_id', $quoteIds)
            ->where('statut', '!=', BonCommande::STATUT_ANNULE)
            ->with(['lignes', 'quote:id,meta,number'])
            ->orderBy('id')
            ->get();
        if ($bcs->isEmpty()) {
            throw new \InvalidArgumentException('Aucun bon de commande sur les devis sélectionnés.');
        }

        return [$quotes, $bcs];
    }

    /** @param array{key: string, label: string, code: ?string, quantite: ?float, unite: ?string, montant_ht: ?float} $j */
    private function jalonRow(BonCommande $bc, array $j, ?int $bcLigneId): array
    {
        $pu = null;
        if ($j['montant_ht'] !== null) {
            $qty = (float) ($j['quantite'] ?? 0);
            $pu = round($qty > 0 ? (float) $j['montant_ht'] / $qty : (float) $j['montant_ht'], 2);
        }

        return [
            'bon_commande_id' => (int) $bc->id,
            'bon_commande_numero' => $bc->numero,
            'quote_number' => $bc->quote?->number,
            'jalon_key' => $j['key'],
            'bon_commande_ligne_id' => $bcLigneId,
            'label' => $j['label'],
            'code' => $j['code'],
            'quantite_devis' => $j['quantite'],
            'unite' => $j['unite'],
            'prix_unitaire_ht' => $pu,
            'rapports' => [],
        ];
    }
}
