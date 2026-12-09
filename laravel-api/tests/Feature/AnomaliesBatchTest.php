<?php

namespace Tests\Feature;

use App\Models\ExpenseReport;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class AnomaliesBatchTest extends TestCase
{
    use RefreshDatabase;

    public function test_technician_cannot_validate_expense_report_and_transitions_are_enforced(): void
    {
        $tech = User::factory()->create(['role' => User::ROLE_LAB_TECHNICIAN]);
        $admin = User::factory()->create(['role' => User::ROLE_LAB_ADMIN]);
        $report = ExpenseReport::query()->create([
            'user_id' => $tech->id,
            'created_by' => $tech->id,
            'statut' => ExpenseReport::STATUT_SOUMIS,
        ]);

        $this->actingAs($tech)->putJson("/api/expense-reports/{$report->id}", ['statut' => 'valide'])->assertForbidden();
        $this->actingAs($admin)->putJson("/api/expense-reports/{$report->id}", ['statut' => 'rembourse'])->assertStatus(422);
        $this->actingAs($admin)->putJson("/api/expense-reports/{$report->id}", ['statut' => 'valide'])->assertOk();
        $this->actingAs($admin)->putJson("/api/expense-reports/{$report->id}", ['statut' => 'rembourse'])->assertOk();
        $this->actingAs($admin)->putJson("/api/expense-reports/{$report->id}", ['statut' => 'brouillon'])->assertStatus(422);
    }

    public function test_responsable_can_read_equipment_but_not_edit(): void
    {
        $resp = User::factory()->create(['role' => User::ROLE_RESPONSABLE]);
        $commercial = User::factory()->create(['role' => User::ROLE_COMMERCIAL]);

        $this->actingAs($resp)->getJson('/api/equipments')->assertOk();
        $this->actingAs($resp)->getJson('/api/materiel/affectations')->assertOk();
        $this->actingAs($resp)->postJson('/api/equipments', ['name' => 'Presse', 'code' => 'PR-1'])->assertForbidden();
        $this->actingAs($commercial)->getJson('/api/equipments')->assertForbidden();
    }
}
