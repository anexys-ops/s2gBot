<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/** Rapports béton créés avant la V12 : date d'émission proposée = date d'essai de la série + 1 jour. */
return new class extends Migration
{
    public function up(): void
    {
        foreach (DB::table('beton_pv_commentaires')->whereNull('date_emission')->get(['id', 'beton_pv_id', 'age_valeur', 'age_unite']) as $r) {
            $essai = DB::table('beton_eprouvettes')->where('beton_pv_id', $r->beton_pv_id)
                ->where('age_valeur', $r->age_valeur)->where('age_unite', $r->age_unite)->max('date_essai');
            if ($essai) {
                DB::table('beton_pv_commentaires')->where('id', $r->id)->update(['date_emission' => Carbon::parse($essai)->addDay()->toDateString()]);
            }
        }
    }

    public function down(): void {}
};
