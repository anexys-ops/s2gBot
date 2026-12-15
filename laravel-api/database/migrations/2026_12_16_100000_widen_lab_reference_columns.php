<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Remarques V9 : la tâche Rapport agrège plusieurs réf. labo (« 0001/CC/2026, 0002/CC/2026, … »). */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('mission_tasks', function (Blueprint $table) {
            $table->string('lab_reference', 191)->nullable()->change();
        });
        Schema::table('rapport_bcs', function (Blueprint $table) {
            $table->string('reference_labo', 255)->nullable()->change();
        });
    }

    public function down(): void
    {
        Schema::table('mission_tasks', function (Blueprint $table) {
            $table->string('lab_reference', 40)->nullable()->change();
        });
        Schema::table('rapport_bcs', function (Blueprint $table) {
            $table->string('reference_labo', 80)->nullable()->change();
        });
    }
};
