<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (DB::getDriverName() === 'sqlite') {
            return;
        }

        // Ces index sont déjà posés par 2026_04_21_100000 sur une base vierge : ne créer que les manquants.
        $wanted = [
            'invoices' => [
                'invoices_client_status_idx' => ['client_id', 'status'],
                'invoices_status_due_idx' => ['status', 'due_date'],
            ],
            'orders' => [
                'orders_client_status_idx' => ['client_id', 'status'],
            ],
        ];

        foreach ($wanted as $tableName => $indexes) {
            foreach ($indexes as $name => $columns) {
                if (Schema::hasIndex($tableName, $name)) {
                    continue;
                }
                Schema::table($tableName, function (Blueprint $table) use ($columns, $name) {
                    $table->index($columns, $name);
                });
            }
        }
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'sqlite') {
            return;
        }

        Schema::table('invoices', function (Blueprint $table) {
            $table->dropIndex('invoices_client_status_idx');
            $table->dropIndex('invoices_status_due_idx');
        });

        Schema::table('orders', function (Blueprint $table) {
            $table->dropIndex('orders_client_status_idx');
        });
    }
};
