<?php

namespace App\Services;

use App\Models\DocumentSequence;
use App\Models\Encaissement;
use App\Models\Invoice;
use App\Models\InvoiceCredit;
use App\Models\Reglement;
use App\Models\User;
use App\Support\ClientFilialeResolver;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;

/**
 * Facturation / Recouvrement / Règlement : suivi des factures (Initiée → Validée → Envoyée → Accusé),
 * recouvrement des factures envoyées par un chargé affecté, et règlements répartis sur plusieurs factures.
 * Une seule saisie de règlement met à jour le montant réglé, le reste à régler et le statut de chaque facture.
 */
class RecouvrementService
{
    public const SUIVI = ['initiee' => 'Initiée', 'validee' => 'Validée', 'envoyee' => 'Envoyée', 'accuse' => 'Accusé'];

    public const REGLEMENT = ['non_regle' => 'Non réglé', 'partiel' => 'Réglé partiel', 'regle' => 'Réglé'];

    private const ENVOYEES = [Invoice::STATUS_SENT, Invoice::STATUS_RELANCED, Invoice::STATUS_PAID];

    public function __construct(private readonly DocumentSequenceService $sequences) {}

    public function mayAccess(?User $user): bool
    {
        return $user !== null && ($user->isInternal() || $user->isResponsable());
    }

    /** Responsable du service : voit tout et affecte les agents. */
    public function isManager(?User $user): bool
    {
        return $user !== null && ($user->isLabAdmin() || $user->isResponsable());
    }

    /** Statut de suivi d'une facture, déduit de son état et de ses dates d'envoi et d'accusé. */
    public function suivi(Invoice $invoice): string
    {
        if ($invoice->date_accuse !== null) {
            return 'accuse';
        }
        if (in_array($invoice->status, self::ENVOYEES, true)) {
            return 'envoyee';
        }

        return in_array($invoice->status, [Invoice::STATUS_VALIDATED, Invoice::STATUS_SIGNED], true) ? 'validee' : 'initiee';
    }

    /** @return array<string, mixed> */
    public function options(?User $user): array
    {
        $choix = fn (array $l) => collect($l)->map(fn ($label, $value) => ['value' => (string) $value, 'label' => $label])->values();

        return [
            'suivi' => $choix(self::SUIVI),
            'reglement' => $choix(self::REGLEMENT),
            'modes' => $choix(Encaissement::MODES),
            'banques' => $this->liste('banque'),
            'ribs' => $this->liste('rib'),
            'agents' => User::query()->whereIn('role', User::ROLES_INTERNAL)->orderBy('name')->get(['id', 'name'])->map(fn (User $u) => ['id' => $u->id, 'name' => $u->name])->values(),
            'responsable' => $this->isManager($user),
        ];
    }

    /** @return Collection<int, string> */
    private function liste(string $type): Collection
    {
        return DB::table('recouvrement_listes')->where('type', $type)->where('actif', true)->orderBy('libelle')->pluck('libelle')->values();
    }

    public function listes(): Collection
    {
        return DB::table('recouvrement_listes')->orderBy('type')->orderBy('libelle')->get()
            ->map(fn ($r) => ['id' => $r->id, 'type' => $r->type, 'libelle' => $r->libelle, 'actif' => (bool) $r->actif]);
    }

    /** @param  array<string, mixed>  $data */
    public function saveListe(?int $id, array $data): array
    {
        $libelle = preg_replace('/\s+/u', ' ', trim((string) $data['libelle']));
        $type = $id ? DB::table('recouvrement_listes')->where('id', $id)->value('type') : $data['type'];
        if (DB::table('recouvrement_listes')->where('type', $type)->where('libelle', $libelle)->where('id', '!=', $id ?? 0)->exists()) {
            throw new InvalidArgumentException('Cette valeur existe déjà dans la liste.');
        }
        $attrs = ['libelle' => $libelle, 'actif' => (bool) ($data['actif'] ?? true), 'updated_at' => now()];
        $id ? DB::table('recouvrement_listes')->where('id', $id)->update($attrs)
            : $id = DB::table('recouvrement_listes')->insertGetId($attrs + ['type' => $type, 'created_at' => now()]);

        return ['id' => $id, 'type' => $type, 'libelle' => $libelle, 'actif' => $attrs['actif']];
    }

    /**
     * Fenêtre « Factures » (toutes les factures) ou « Recouvrement » (factures envoyées, par chargé affecté).
     *
     * @param  array<string, mixed>  $filters
     */
    public function factures(array $filters, ?User $user, bool $recouvrement = false): Collection
    {
        $q = Invoice::query()->with(['client:id,name', 'billingAddress', 'bonsCommande:id,numero,dossier_id', 'bonsCommande.dossier:id,reference,site_id',
            'bonsCommande.dossier.site:id,name', 'attachements:id,numero']);
        if ($recouvrement) {
            $q->whereIn('status', self::ENVOYEES);
            // Chaque chargé de recouvrement ne voit que les factures qui lui sont affectées ; le responsable voit tout.
            if (! $this->isManager($user)) {
                $q->where('charge_recouvrement_id', $user?->id);
            } elseif (! empty($filters['charge_id'])) {
                $q->where('charge_recouvrement_id', (int) $filters['charge_id']);
            }
        } elseif (! empty($filters['agent_id'])) {
            $q->where('agent_suivi_id', (int) $filters['agent_id']);
        }
        if (! empty($filters['client_id'])) {
            $q->where('client_id', (int) $filters['client_id']);
        }
        if (! empty($filters['numero'])) {
            $q->where('number', 'like', '%'.trim((string) $filters['numero']).'%');
        }
        if (! empty($filters['du'])) {
            $q->whereDate('invoice_date', '>=', $filters['du']);
        }
        if (! empty($filters['au'])) {
            $q->whereDate('invoice_date', '<=', $filters['au']);
        }
        $invoices = $q->orderByDesc('invoice_date')->orderByDesc('id')->limit(1000)->get();
        $regles = $this->reglesPar($invoices->pluck('id')->all());

        return $invoices->map(fn (Invoice $i) => $this->ligne($i, $regles[$i->id] ?? 0.0))
            ->filter(fn (array $l) => (empty($filters['suivi']) || $l['suivi'] === $filters['suivi'])
                && (empty($filters['reglement']) || $l['reglement'] === $filters['reglement'])
                && (empty($filters['chantier']) || str_contains(mb_strtolower((string) $l['chantier']), mb_strtolower((string) $filters['chantier']))))
            ->values();
    }

    /** @return array<string, mixed> */
    public function detail(Invoice $invoice): array
    {
        $invoice->loadMissing(['client:id,name', 'billingAddress', 'bonsCommande:id,numero,dossier_id', 'bonsCommande.dossier:id,reference,site_id',
            'bonsCommande.dossier.site:id,name', 'attachements:id,numero']);
        $regle = $this->reglesPar([$invoice->id])[$invoice->id] ?? 0.0;

        return $this->ligne($invoice, $regle) + [
            // Traçabilité : tous les règlements reçus par la facture et les montants affectés.
            'reglements' => Reglement::query()->where('invoice_id', $invoice->id)->with('encaissement:id,numero,reference,mode,banque')->orderBy('payment_date')->get()
                ->map(fn (Reglement $r) => ['id' => $r->id, 'numero' => $r->numero, 'date' => $r->payment_date?->toDateString() ?? (string) $r->payment_date,
                    'montant' => (float) $r->amount_ttc, 'mode' => $r->encaissement?->mode ?? $r->payment_mode, 'reference' => $r->encaissement?->reference,
                    'encaissement' => $r->encaissement?->numero])->values(),
        ];
    }

    /**
     * Modification des informations de suivi d'une facture et de son statut (Initiée → Validée → Envoyée → Accusé).
     * Le passage à « Envoyée » la fait entrer, une seule fois, dans le recouvrement.
     *
     * @param  array<string, mixed>  $data
     */
    public function modifier(Invoice $invoice, array $data, User $user): Invoice
    {
        foreach (['rib', 'modalites_paiement', 'transmis_par', 'adresse_facturation_libre'] as $k) {
            if (array_key_exists($k, $data)) {
                $invoice->{$k} = ($v = trim((string) $data[$k])) !== '' ? $v : null;
            }
        }
        if (array_key_exists('agent_suivi_id', $data)) {
            $invoice->agent_suivi_id = $data['agent_suivi_id'] ?: null;
        }
        if (array_key_exists('charge_recouvrement_id', $data)) {
            if (! $this->isManager($user)) {
                throw new InvalidArgumentException('Seul le responsable du recouvrement affecte les factures.');
            }
            $invoice->charge_recouvrement_id = $data['charge_recouvrement_id'] ?: null;
        }
        if (! empty($data['suivi']) && $data['suivi'] !== $this->suivi($invoice)) {
            $ordre = array_keys(self::SUIVI);
            $cible = array_search($data['suivi'], $ordre, true);
            if ($invoice->status === Invoice::STATUS_PAID && $cible < 2) {
                throw new InvalidArgumentException('Une facture réglée ne peut pas revenir avant « Envoyée ».');
            }
            $regle = $this->reglesPar([$invoice->id])[$invoice->id] ?? 0.0;
            if ($cible < 2 && $regle > 0) {
                throw new InvalidArgumentException('Cette facture a déjà reçu un règlement : elle reste dans le recouvrement.');
            }
            match ($data['suivi']) {
                'initiee' => $invoice->fill(['status' => Invoice::STATUS_DRAFT, 'date_envoi' => null, 'date_accuse' => null]),
                'validee' => $invoice->fill(['status' => Invoice::STATUS_VALIDATED, 'date_envoi' => null, 'date_accuse' => null]),
                'envoyee' => $invoice->fill(['status' => in_array($invoice->status, self::ENVOYEES, true) ? $invoice->status : Invoice::STATUS_SENT,
                    'date_envoi' => $data['date_envoi'] ?? $invoice->date_envoi ?? now()->toDateString(), 'date_accuse' => null]),
                'accuse' => $invoice->fill(['status' => in_array($invoice->status, self::ENVOYEES, true) ? $invoice->status : Invoice::STATUS_SENT,
                    'date_envoi' => $invoice->date_envoi ?? now()->toDateString(), 'date_accuse' => $data['date_accuse'] ?? now()->toDateString()]),
            };
        } else {
            foreach (['date_envoi', 'date_accuse'] as $k) {
                if (array_key_exists($k, $data) && in_array($invoice->status, self::ENVOYEES, true)) {
                    $invoice->{$k} = $data[$k] ?: null;
                }
            }
        }
        $invoice->save();

        return $invoice;
    }

    /**
     * Factures d'un client restant à régler (non réglées ou partiellement réglées), avec leur solde.
     */
    public function aRegler(int $clientId): Collection
    {
        $invoices = Invoice::query()->where('client_id', $clientId)->whereIn('status', [Invoice::STATUS_VALIDATED, Invoice::STATUS_SIGNED, Invoice::STATUS_SENT, Invoice::STATUS_RELANCED])
            ->orderBy('invoice_date')->orderBy('id')->get();
        $regles = $this->reglesPar($invoices->pluck('id')->all());

        return $invoices->map(function (Invoice $i) use ($regles) {
            $regle = $regles[$i->id] ?? 0.0;

            return ['id' => $i->id, 'numero' => $i->number, 'date' => $i->invoice_date?->toDateString(), 'montant_ttc' => (float) $i->amount_ttc,
                'montant_regle' => round($regle, 2), 'reste' => round(max(0, (float) $i->amount_ttc - $regle), 2)];
        })->filter(fn (array $l) => $l['reste'] > 0.004)->values();
    }

    /**
     * Enregistre un règlement et le répartit sur une ou plusieurs factures du client.
     *
     * @param  array<string, mixed>  $data
     */
    public function encaisser(array $data, User $user): Encaissement
    {
        $lignes = collect($data['affectations'] ?? [])->map(fn ($l) => ['invoice_id' => (int) $l['invoice_id'], 'montant' => round((float) $l['montant'], 2)])
            ->filter(fn ($l) => $l['montant'] > 0)->values();
        if ($lignes->isEmpty()) {
            throw new InvalidArgumentException('Affectez le règlement à au moins une facture.');
        }
        if ($lignes->pluck('invoice_id')->duplicates()->isNotEmpty()) {
            throw new InvalidArgumentException('Une facture ne peut figurer qu’une fois dans le règlement.');
        }
        $montant = round((float) $data['montant'], 2);
        if (abs($lignes->sum('montant') - $montant) > 0.004) {
            throw new InvalidArgumentException('Le total affecté aux factures ('.number_format($lignes->sum('montant'), 2, ',', ' ').') doit être égal au montant du règlement ('.number_format($montant, 2, ',', ' ').').');
        }

        return DB::transaction(function () use ($data, $lignes, $montant, $user) {
            $clientId = (int) $data['client_id'];
            $invoices = Invoice::query()->whereIn('id', $lignes->pluck('invoice_id'))->lockForUpdate()->get()->keyBy('id');
            $regles = $this->reglesPar($invoices->keys()->all());
            foreach ($lignes as $l) {
                $invoice = $invoices->get($l['invoice_id']);
                if (! $invoice || (int) $invoice->client_id !== $clientId) {
                    throw new InvalidArgumentException('Une facture sélectionnée n’appartient pas à ce client.');
                }
                $reste = round((float) $invoice->amount_ttc - ($regles[$invoice->id] ?? 0.0), 2);
                if ($l['montant'] > $reste + 0.004) {
                    throw new InvalidArgumentException("Le montant affecté à la facture {$invoice->number} dépasse son reste à régler (".number_format($reste, 2, ',', ' ').').');
                }
            }
            $filiale = ClientFilialeResolver::headquartersCode($clientId);
            $encaissement = Encaissement::query()->create([
                'numero' => $this->sequences->next(DocumentSequence::TYPE_REGLEMENT, $filiale), 'client_id' => $clientId,
                'date_reglement' => $data['date_reglement'], 'date_echeance' => $data['date_echeance'] ?? null, 'reference' => $data['reference'] ?? null,
                'mode' => $data['mode'], 'banque' => $data['banque'] ?? null, 'rib' => $data['rib'] ?? null, 'beneficiaire' => $data['beneficiaire'] ?? null,
                'montant' => $montant, 'notes' => $data['notes'] ?? null, 'created_by' => $user->id,
            ]);
            foreach ($lignes as $l) {
                $invoice = $invoices->get($l['invoice_id']);
                Reglement::query()->create([
                    'numero' => $this->sequences->next(DocumentSequence::TYPE_REGLEMENT, ClientFilialeResolver::codeForInvoice($invoice)),
                    'client_id' => $clientId, 'invoice_id' => $invoice->id, 'amount_ttc' => $l['montant'], 'payment_mode' => $data['mode'],
                    'payment_date' => $data['date_reglement'], 'notes' => $data['reference'] ?? null, 'created_by' => $user->id, 'encaissement_id' => $encaissement->id,
                ]);
                // Facture soldée : elle passe à « Encaissée » dans la facturation, donc « Réglé » au recouvrement.
                $paye = ($regles[$invoice->id] ?? 0.0) + $l['montant'];
                if ($paye + 0.005 >= (float) $invoice->amount_ttc && $invoice->status !== Invoice::STATUS_DRAFT) {
                    $invoice->update(['status' => Invoice::STATUS_PAID]);
                }
            }

            return $encaissement;
        });
    }

    /** @param  array<string, mixed>  $filters */
    public function encaissements(array $filters): Collection
    {
        $q = Encaissement::query()->with(['client:id,name', 'affectations.invoice:id,number']);
        if (! empty($filters['client_id'])) {
            $q->where('client_id', (int) $filters['client_id']);
        }
        if (! empty($filters['du'])) {
            $q->whereDate('date_reglement', '>=', $filters['du']);
        }
        if (! empty($filters['au'])) {
            $q->whereDate('date_reglement', '<=', $filters['au']);
        }

        return $q->orderByDesc('date_reglement')->orderByDesc('id')->limit(500)->get()->map(fn (Encaissement $e) => [
            'id' => $e->id, 'numero' => $e->numero, 'client' => $e->client?->name, 'date_reglement' => $e->date_reglement?->toDateString(),
            'date_echeance' => $e->date_echeance?->toDateString(), 'reference' => $e->reference, 'mode' => $e->mode, 'mode_label' => Encaissement::MODES[$e->mode] ?? $e->mode,
            'banque' => $e->banque, 'rib' => $e->rib, 'beneficiaire' => $e->beneficiaire, 'montant' => $e->montant,
            // Traçabilité : toutes les factures concernées et le montant affecté à chacune.
            'affectations' => $e->affectations->map(fn (Reglement $r) => ['facture' => $r->invoice?->number, 'invoice_id' => $r->invoice_id, 'montant' => (float) $r->amount_ttc])->values(),
        ]);
    }

    /**
     * Montant déjà réglé par facture (règlements et avoirs).
     *
     * @param  array<int, int>  $ids
     * @return array<int, float>
     */
    private function reglesPar(array $ids): array
    {
        if ($ids === []) {
            return [];
        }
        $out = [];
        foreach (DB::table('reglements')->whereIn('invoice_id', $ids)->selectRaw('invoice_id, SUM(amount_ttc) as total')->groupBy('invoice_id')->get() as $r) {
            $out[(int) $r->invoice_id] = (float) $r->total;
        }
        foreach (InvoiceCredit::query()->whereIn('source_invoice_id', $ids)->selectRaw('source_invoice_id, SUM(amount_ttc) as total')->groupBy('source_invoice_id')->get() as $r) {
            $out[(int) $r->source_invoice_id] = ($out[(int) $r->source_invoice_id] ?? 0.0) + (float) $r->total;
        }

        return $out;
    }

    /** @return array<string, mixed> */
    private function ligne(Invoice $i, float $regle): array
    {
        $ttc = (float) $i->amount_ttc;
        $ht = (float) $i->amount_ht;
        $reste = round(max(0, $ttc - $regle), 2);
        $dossiers = $i->bonsCommande->pluck('dossier')->filter();
        $suivi = $this->suivi($i);
        $reglement = $regle <= 0.004 ? 'non_regle' : ($reste <= 0.004 ? 'regle' : 'partiel');
        $adresse = $i->adresse_facturation_libre
            ?: ($i->billingAddress ? trim(implode(', ', array_filter([$i->billingAddress->line1 ?? null, $i->billingAddress->postal_code ?? null, $i->billingAddress->city ?? null]))) : null);

        return [
            'id' => $i->id,
            'numero' => $i->number,
            'date' => $i->invoice_date?->toDateString(),
            'client' => $i->client ? ['id' => $i->client->id, 'name' => $i->client->name] : null,
            'chantier' => $dossiers->map(fn ($d) => $d->site?->name)->filter()->unique()->implode(', ') ?: null,
            'dossiers' => $dossiers->pluck('reference')->filter()->unique()->implode(', ') ?: null,
            'bons_commande' => $i->bonsCommande->pluck('numero')->implode(', ') ?: null,
            'attachements' => $i->attachements->pluck('numero')->implode(', ') ?: null,
            'montant_ht' => $ht, 'tva' => round($ttc - $ht, 2), 'montant_ttc' => $ttc,
            'adresse_facturation' => $adresse ?: null,
            'rib' => $i->rib, 'modalites_paiement' => $i->modalites_paiement, 'transmis_par' => $i->transmis_par,
            'suivi' => $suivi, 'suivi_label' => self::SUIVI[$suivi],
            'date_envoi' => $i->date_envoi?->toDateString(), 'date_accuse' => $i->date_accuse?->toDateString(),
            'agent_suivi_id' => $i->agent_suivi_id, 'charge_recouvrement_id' => $i->charge_recouvrement_id,
            'montant_regle' => round($regle, 2), 'reste' => $reste,
            'reglement' => $reglement, 'reglement_label' => self::REGLEMENT[$reglement],
        ];
    }
}
