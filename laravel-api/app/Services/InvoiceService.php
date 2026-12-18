<?php

namespace App\Services;

use App\Models\Agency;
use App\Models\BonCommande;
use App\Models\DocumentSequence;
use App\Models\Invoice;
use App\Models\InvoiceLine;
use App\Models\Client;
use App\Models\ModuleSetting;
use App\Models\Order;
use App\Support\ClientFilialeResolver;
use Illuminate\Database\Eloquent\Builder;

class InvoiceService
{
    public function __construct(
        private readonly DocumentSequenceService $documentSequences,
        private readonly DocumentCurrencyService $documentCurrency,
    ) {}

    public function fromOrders(array $orderIds, ?int $clientId = null): Invoice
    {
        $orders = Order::query()
            ->whereIn('id', $orderIds)
            ->with(['client', 'orderItems.testType'])
            ->get();

        if ($orders->isEmpty()) {
            throw new \InvalidArgumentException('Aucune commande valide.');
        }

        $first = $orders->first();
        $clientId = $clientId ?? $first->client_id;

        foreach ($orders as $order) {
            if ($order->client_id !== $clientId) {
                throw new \InvalidArgumentException('Toutes les commandes doivent appartenir au même client.');
            }
        }

        $agencyIds = $orders->pluck('agency_id')->filter()->unique()->values();
        if ($agencyIds->count() > 1) {
            throw new \InvalidArgumentException('Toutes les commandes doivent appartenir à la même agence.');
        }

        $agencyId = $agencyIds->first() ?? ClientFilialeResolver::headquartersId((int) $clientId);
        $filialeCode = ClientFilialeResolver::codeForAgencyId(
            $agencyId ? (int) $agencyId : null,
            (int) $clientId,
        );
        $number = $this->documentSequences->next(DocumentSequence::TYPE_FACTURE, $filialeCode);

        $invoice = Invoice::create([
            'number' => $number,
            'client_id' => $clientId,
            'agency_id' => $agencyId,
            'invoice_date' => now()->toDateString(),
            'due_date' => now()->addDays(30)->toDateString(),
            'amount_ht' => 0,
            'amount_ttc' => 0,
            'tva_rate' => 20,
            'discount_percent' => 0,
            'discount_amount' => 0,
            'shipping_amount_ht' => 0,
            'shipping_tva_rate' => 20,
            'travel_fee_ht' => 0,
            'travel_fee_tva_rate' => 20,
            'status' => Invoice::STATUS_DRAFT,
        ]);

        $invoice->orders()->attach($orders->pluck('id'));

        $firstOrder = $orders->first();
        if ($firstOrder->site_id) {
            $firstOrder->load('site');
            $site = $firstOrder->site;
            if ($site && (float) $site->travel_fee_invoice_ht > 0) {
                $invoice->travel_fee_ht = (float) $site->travel_fee_invoice_ht;
                $invoice->save();
            }
        }

        foreach ($orders as $order) {
            foreach ($order->orderItems as $item) {
                $unitPrice = $item->testType->unit_price;
                $qty = $item->quantity;
                $ht = CommercialDocumentTotalsService::lineHt((float) $qty, (float) $unitPrice, 0);
                InvoiceLine::create([
                    'invoice_id' => $invoice->id,
                    'description' => $item->testType->name.' ('.$order->reference.')',
                    'quantity' => $qty,
                    'unit_price' => $unitPrice,
                    'tva_rate' => 20,
                    'discount_percent' => 0,
                    'total' => $ht,
                    'order_item_id' => $item->id,
                ]);
            }
        }

        $client = Client::query()->findOrFail($clientId);
        $this->documentCurrency->applyInvoiceCurrencyOnCreate($invoice, $client);
        $this->recalculateTotals($invoice);

        return $invoice->load(['client', 'orders', 'invoiceLines']);
    }

    /**
     * @return list<string>
     */
    public function bcPickerStatuts(): array
    {
        $settings = ModuleSetting::query()->where('module_key', 'invoices')->value('settings');
        $fromSettings = is_array($settings) ? ($settings['bc_picker_statuts'] ?? $settings['order_picker_statuses'] ?? null) : null;
        if (is_array($fromSettings) && $fromSettings !== []) {
            $legacyLab = ['draft', 'submitted', 'in_progress', 'completed'];
            $filtered = array_values(array_filter(
                $fromSettings,
                fn ($s) => is_string($s) && $s !== '' && ! in_array($s, $legacyLab, true),
            ));
            if ($filtered !== []) {
                return $filtered;
            }
        }

        return [
            BonCommande::STATUT_CONFIRME,
            BonCommande::STATUT_EN_COURS,
            BonCommande::STATUT_LIVRE,
        ];
    }

    public function eligibleBonsCommandeQuery(?string $search = null): Builder
    {
        $q = BonCommande::query()
            ->with(['client', 'dossier'])
            ->whereIn('statut', $this->bcPickerStatuts())
            ->whereHas('lignes')
            ->whereDoesntHave('invoices')
            ->orderByDesc('date_commande')
            ->orderByDesc('id');

        if ($search = trim((string) $search)) {
            $like = '%'.$search.'%';
            $q->where(function (Builder $sub) use ($like) {
                $sub->where('numero', 'like', $like)
                    ->orWhereHas('client', fn (Builder $cq) => $cq->where('name', 'like', $like))
                    ->orWhereHas('dossier', function (Builder $dq) use ($like) {
                        $dq->where('reference', 'like', $like)
                            ->orWhere('titre', 'like', $like);
                    });
            });
        }

        return $q;
    }

    public function fromBonsCommande(array $bcIds, ?int $clientId = null): Invoice
    {
        $bcs = BonCommande::query()
            ->whereIn('id', $bcIds)
            ->with(['client', 'lignes', 'quote'])
            ->get();

        if ($bcs->isEmpty()) {
            throw new \InvalidArgumentException('Aucun bon de commande valide.');
        }

        $allowedStatuts = $this->bcPickerStatuts();
        $first = $bcs->first();
        $clientId = $clientId ?? $first->client_id;

        foreach ($bcs as $bc) {
            if ($bc->client_id !== $clientId) {
                throw new \InvalidArgumentException('Tous les bons de commande doivent appartenir au même client.');
            }
            if (! in_array($bc->statut, $allowedStatuts, true)) {
                throw new \InvalidArgumentException("Le bon de commande {$bc->numero} n'est pas éligible à la facturation.");
            }
            if ($this->isBonCommandeAlreadyInvoiced((int) $bc->id)) {
                throw new \InvalidArgumentException("Le bon de commande {$bc->numero} est déjà facturé.");
            }
            if ($this->isBonCommandeInvoicedByAttachement((int) $bc->id)) {
                throw new \InvalidArgumentException("Le bon de commande {$bc->numero} est déjà facturé en partie par attachement : facturez ses attachements.");
            }
            if ($bc->lignes->isEmpty()) {
                throw new \InvalidArgumentException("Le bon de commande {$bc->numero} n'a aucune ligne.");
            }
        }

        $first->loadMissing('quote.site', 'dossier.site');
        $filialeAgencyId = $first->quote
            ? ClientFilialeResolver::filialeAgencyIdFromQuote($first->quote)
            : ($first->dossier?->site?->agency_id ? (int) $first->dossier->site->agency_id : ClientFilialeResolver::headquartersId((int) $clientId));
        $filialeCode = ClientFilialeResolver::codeForAgencyId(
            $filialeAgencyId ? (int) $filialeAgencyId : null,
            (int) $clientId,
        );
        $sourceCurrency = $first->quote?->currency_code;
        $client = Client::query()->findOrFail($clientId);

        $invoice = Invoice::create([
            'number' => $this->documentSequences->next(DocumentSequence::TYPE_FACTURE, $filialeCode),
            'client_id' => $clientId,
            'contact_id' => $first->contact_id,
            'agency_id' => $filialeAgencyId,
            'invoice_date' => now()->toDateString(),
            'due_date' => now()->addDays(30)->toDateString(),
            'order_date' => $first->date_commande?->toDateString(),
            'amount_ht' => 0,
            'amount_ttc' => 0,
            'tva_rate' => (float) ($first->tva_rate ?? 20),
            'discount_percent' => 0,
            'discount_amount' => 0,
            'shipping_amount_ht' => 0,
            'shipping_tva_rate' => 20,
            'travel_fee_ht' => 0,
            'travel_fee_tva_rate' => 20,
            'status' => Invoice::STATUS_DRAFT,
        ]);

        $this->documentCurrency->applyInvoiceCurrencyOnCreate($invoice, $client, $sourceCurrency);

        $invoice->bonsCommande()->attach($bcs->pluck('id'));

        foreach ($bcs as $bc) {
            foreach ($bc->lignes as $ligne) {
                $qty = (float) $ligne->quantite;
                $unitPrice = (float) $ligne->prix_unitaire_ht;
                $tvaRate = (float) ($ligne->tva_rate ?? $bc->tva_rate ?? 20);
                $ht = CommercialDocumentTotalsService::lineHt($qty, $unitPrice, 0);
                InvoiceLine::create([
                    'invoice_id' => $invoice->id,
                    'description' => $ligne->libelle.' ('.$bc->numero.')',
                    'quantity' => round(max(0.001, (float) $qty), 3),
                    'unit_price' => $unitPrice,
                    'tva_rate' => $tvaRate,
                    'discount_percent' => 0,
                    'total' => $ht,
                ]);
            }
        }

        $this->recalculateTotals($invoice);

        return $invoice->load(['client', 'bonsCommande', 'invoiceLines', 'clientContact']);
    }

    /** Vrai si un attachement facturé porte des lignes de ce BC (évite la double facturation BC + attachement). */
    public function isBonCommandeInvoicedByAttachement(int $bcId): bool
    {
        return \Illuminate\Support\Facades\DB::table('bons_livraison_lignes')
            ->join('invoice_bon_livraison', 'invoice_bon_livraison.bon_livraison_id', '=', 'bons_livraison_lignes.bon_livraison_id')
            ->join('bons_livraison', 'bons_livraison.id', '=', 'bons_livraison_lignes.bon_livraison_id')
            ->whereNull('bons_livraison.deleted_at')
            ->where(fn ($q) => $q->where('bons_livraison_lignes.bon_commande_id', $bcId)
                ->orWhere(fn ($q2) => $q2->whereNull('bons_livraison_lignes.bon_commande_id')->where('bons_livraison.bon_commande_id', $bcId)))
            ->exists();
    }

    /**
     * Facture brouillon créée depuis des attachements (lot 3) : lignes déjà regroupées par jalon.
     *
     * @param  list<array{label: string, quantite: float, prix_unitaire_ht: float, tva_rate: float, montant_ht: float, attachements: list<string>}>  $lignes
     */
    public function fromAttachements(BonCommande $first, int $clientId, ?int $contactId, array $lignes, array $meta): Invoice
    {
        $first->loadMissing('quote.site', 'dossier.site');
        $filialeAgencyId = $first->quote
            ? ClientFilialeResolver::filialeAgencyIdFromQuote($first->quote)
            : ($first->dossier?->site?->agency_id ? (int) $first->dossier->site->agency_id : ClientFilialeResolver::headquartersId($clientId));
        $filialeCode = ClientFilialeResolver::codeForAgencyId($filialeAgencyId ? (int) $filialeAgencyId : null, $clientId);
        $client = Client::query()->findOrFail($clientId);

        $invoice = Invoice::create([
            'number' => $this->documentSequences->next(DocumentSequence::TYPE_FACTURE, $filialeCode),
            'client_id' => $clientId,
            'contact_id' => $contactId,
            'agency_id' => $filialeAgencyId,
            'lab_centre_group_id' => $first->lab_centre_group_id,
            'invoice_date' => now()->toDateString(),
            'due_date' => now()->addDays(30)->toDateString(),
            'order_date' => $first->date_commande?->toDateString(),
            'amount_ht' => 0,
            'amount_ttc' => 0,
            'tva_rate' => (float) ($lignes[0]['tva_rate'] ?? $first->tva_rate ?? 20),
            'discount_percent' => 0,
            'discount_amount' => 0,
            'shipping_amount_ht' => 0,
            'shipping_tva_rate' => 20,
            'travel_fee_ht' => 0,
            'travel_fee_tva_rate' => 20,
            'status' => Invoice::STATUS_DRAFT,
            'meta' => $meta,
        ]);
        $this->documentCurrency->applyInvoiceCurrencyOnCreate($invoice, $client, $first->quote?->currency_code);

        foreach ($lignes as $l) {
            InvoiceLine::create([
                'invoice_id' => $invoice->id,
                'description' => $l['label'].' (attachement'.(count($l['attachements']) > 1 ? 's' : '').' '.implode(', ', $l['attachements']).')',
                'quantity' => round(max(0.001, (float) $l['quantite']), 3),
                'unit_price' => (float) $l['prix_unitaire_ht'],
                'tva_rate' => (float) $l['tva_rate'],
                'discount_percent' => 0,
                'total' => round((float) $l['montant_ht'], 2),
            ]);
        }
        $this->recalculateTotals($invoice);

        return $invoice;
    }

    public function isBonCommandeAlreadyInvoiced(int $bcId): bool
    {
        return BonCommande::query()
            ->whereKey($bcId)
            ->whereHas('invoices')
            ->exists();
    }

    public function recalculateTotals(Invoice $invoice): void
    {
        $invoice->load(['invoiceLines', 'client']);
        $lines = [];
        foreach ($invoice->invoiceLines as $line) {
            $lines[] = [
                'ht' => (float) $line->total,
                'tva_rate' => (float) $line->tva_rate,
            ];
        }

        if ($lines === []) {
            return;
        }

        $caAnnuelTvaRegime = $invoice->client?->usesCaAnnuelTvaRegime() ?? false;

        $totals = CommercialDocumentTotalsService::computeTotals(
            $lines,
            (float) $invoice->discount_percent,
            (float) $invoice->discount_amount,
            (float) $invoice->shipping_amount_ht,
            (float) $invoice->shipping_tva_rate,
            (float) $invoice->travel_fee_ht,
            (float) $invoice->travel_fee_tva_rate,
            $caAnnuelTvaRegime,
        );

        $refreshRate = $invoice->status === Invoice::STATUS_DRAFT;
        $this->documentCurrency->syncInvoiceTotals(
            $invoice,
            (float) $totals['amount_ht'],
            (float) $totals['amount_ttc'],
            $refreshRate,
        );
    }
}
