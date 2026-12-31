<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\MorphMany;

class Invoice extends Model
{
    use \App\Models\Concerns\LimiteAuxCentres;

    public const STATUS_DRAFT = 'draft';

    public const STATUS_VALIDATED = 'validated';

    public const STATUS_SIGNED = 'signed';

    public const STATUS_SENT = 'sent';

    public const STATUS_RELANCED = 'relanced';

    public const STATUS_PAID = 'paid';

    public static function statuses(): array
    {
        return [
            self::STATUS_DRAFT,
            self::STATUS_VALIDATED,
            self::STATUS_SIGNED,
            self::STATUS_SENT,
            self::STATUS_RELANCED,
            self::STATUS_PAID,
        ];
    }

    protected $fillable = [
        'number',
        'client_id',
        'contact_id',
        'agency_id',
        'lab_centre_group_id',
        'invoice_date',
        'order_date',
        'site_delivery_date',
        'due_date',
        'amount_ht',
        'amount_ttc',
        'currency_code',
        'exchange_rate',
        'exchange_rate_date',
        'amount_ht_base',
        'amount_ttc_base',
        'tva_rate',
        'discount_percent',
        'discount_amount',
        'shipping_amount_ht',
        'shipping_tva_rate',
        'travel_fee_ht',
        'travel_fee_tva_rate',
        'billing_address_id',
        'delivery_address_id',
        'pdf_template_id',
        'status',
        'last_reminder_sent_at',
        'reminder_count',
        'next_reminder_date',
        'reminder_notes',
        'notes',
        'meta',
        'date_envoi', 'date_accuse', 'agent_suivi_id', 'charge_recouvrement_id', 'rib', 'modalites_paiement', 'transmis_par', 'adresse_facturation_libre',
    ];

    protected function casts(): array
    {
        return [
            'invoice_date' => 'date',
            'date_envoi' => 'date:Y-m-d',
            'date_accuse' => 'date:Y-m-d',
            'order_date' => 'date',
            'site_delivery_date' => 'date',
            'due_date' => 'date',
            'next_reminder_date' => 'date',
            'last_reminder_sent_at' => 'datetime',
            'reminder_count' => 'integer',
            'amount_ht' => 'decimal:2',
            'amount_ttc' => 'decimal:2',
            'exchange_rate' => 'decimal:6',
            'exchange_rate_date' => 'date',
            'amount_ht_base' => 'decimal:2',
            'amount_ttc_base' => 'decimal:2',
            'tva_rate' => 'decimal:2',
            'discount_percent' => 'decimal:2',
            'discount_amount' => 'decimal:2',
            'shipping_amount_ht' => 'decimal:2',
            'shipping_tva_rate' => 'decimal:2',
            'travel_fee_ht' => 'decimal:2',
            'travel_fee_tva_rate' => 'decimal:2',
            'meta' => 'array',
        ];
    }

    public function client(): BelongsTo
    {
        return $this->belongsTo(Client::class);
    }

    public function clientContact(): BelongsTo
    {
        return $this->belongsTo(ClientContact::class, 'contact_id');
    }

    public function agency(): BelongsTo
    {
        return $this->belongsTo(Agency::class);
    }

    public function centreGroup(): BelongsTo
    {
        return $this->belongsTo(LabCentreGroup::class, 'lab_centre_group_id');
    }

    public function billingAddress(): BelongsTo
    {
        return $this->belongsTo(ClientAddress::class, 'billing_address_id');
    }

    public function deliveryAddress(): BelongsTo
    {
        return $this->belongsTo(ClientAddress::class, 'delivery_address_id');
    }

    public function pdfTemplate(): BelongsTo
    {
        return $this->belongsTo(DocumentPdfTemplate::class, 'pdf_template_id');
    }

    public function orders(): BelongsToMany
    {
        return $this->belongsToMany(Order::class, 'invoice_orders')->withTimestamps();
    }

    public function bonsCommande(): BelongsToMany
    {
        return $this->belongsToMany(BonCommande::class, 'invoice_bon_commande')->withTimestamps();
    }

    /** Attachements facturés par cette facture (module Facturation, lot 3). */
    public function attachements(): BelongsToMany
    {
        return $this->belongsToMany(BonLivraison::class, 'invoice_bon_livraison', 'invoice_id', 'bon_livraison_id')->withTimestamps();
    }

    public function invoiceLines(): HasMany
    {
        return $this->hasMany(InvoiceLine::class, 'invoice_id');
    }

    public function attachments(): MorphMany
    {
        return $this->morphMany(Attachment::class, 'attachable');
    }

    /**
     * Scope: factures non réglées (validated, signed, sent, relanced).
     */
    public function scopeUnpaid($query)
    {
        return $query->whereIn('status', [
            self::STATUS_VALIDATED,
            self::STATUS_SIGNED,
            self::STATUS_SENT,
            self::STATUS_RELANCED,
        ]);
    }
}
