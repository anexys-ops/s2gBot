<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Module Facturation (lot 3) : facture créée depuis des attachements — un attachement n'est facturé qu'une fois. */
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('invoice_bon_livraison')) {
            Schema::create('invoice_bon_livraison', function (Blueprint $table) {
                $table->id();
                $table->foreignId('invoice_id')->constrained('invoices')->cascadeOnDelete();
                $table->foreignId('bon_livraison_id')->constrained('bons_livraison')->cascadeOnDelete();
                $table->timestamps();
                $table->unique('bon_livraison_id');
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('invoice_bon_livraison');
    }
};
