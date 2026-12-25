<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Béton V13 : âge d'une éprouvette en jours et heures (ex. 7 j 8 h). */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('beton_eprouvettes', fn (Blueprint $table) => $table->unsignedSmallInteger('age_heures')->default(0)->after('age_unite'));
    }

    public function down(): void
    {
        Schema::table('beton_eprouvettes', fn (Blueprint $table) => $table->dropColumn('age_heures'));
    }
};
