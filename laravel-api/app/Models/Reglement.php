<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Reglement extends Model
{
    /** Droits par centre : un règlement suit le centre de sa facture (un règlement sans facture reste visible). */
    protected static function booted(): void
    {
        static::addGlobalScope('centres', function (\Illuminate\Database\Eloquent\Builder $query) {
            if (\App\Support\CentreAccess::ids() !== null) {
                $query->where(fn ($q) => $q->whereNull($q->getModel()->getTable().'.invoice_id')->orWhereHas('invoice'));
            }
        });
    }

    protected $fillable = [
        'numero',
        'client_id',
        'invoice_id',
        'bon_livraison_id',
        'amount_ttc',
        'payment_mode',
        'payment_date',
        'notes',
        'created_by',
        'encaissement_id',
    ];

    protected function casts(): array
    {
        return [
            'payment_date' => 'date',
        ];
    }

    public function client(): BelongsTo
    {
        return $this->belongsTo(Client::class);
    }

    public function invoice(): BelongsTo
    {
        return $this->belongsTo(Invoice::class);
    }

    public function encaissement(): BelongsTo
    {
        return $this->belongsTo(Encaissement::class);
    }

    public function bonLivraison(): BelongsTo
    {
        return $this->belongsTo(BonLivraison::class, 'bon_livraison_id');
    }

    public function createur(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }
}
