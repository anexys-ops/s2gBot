<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class LabReportWorkflowTest extends TestCase
{
    use RefreshDatabase;

    public function test_report_workflow_roles_and_lock(): void
    {
        $tech = User::factory()->create(['role' => User::ROLE_LAB_TECHNICIAN]);
        $resp = User::factory()->create(['role' => User::ROLE_RESPONSABLE]);

        $id = $this->actingAs($tech)->postJson('/api/lab-reports', ['title' => 'Rapport test'])->assertCreated()->json('id');
        $this->actingAs($tech)->postJson("/api/lab-reports/{$id}/transition", ['status' => 'en_validation'])->assertStatus(422);

        $sid = $this->actingAs($tech)->postJson("/api/lab-reports/{$id}/sections", ['conformity' => 'en_attente'])->assertCreated()->json('id');
        $this->actingAs($tech)->putJson("/api/lab-reports/{$id}/sections/{$sid}", ['conformity' => 'conforme', 'conclusion' => 'OK'])->assertOk();
        $this->actingAs($tech)->postJson("/api/lab-reports/{$id}/transition", ['status' => 'en_validation'])->assertOk();
        $this->actingAs($tech)->postJson("/api/lab-reports/{$id}/transition", ['status' => 'valide'])->assertForbidden();
        $this->actingAs($resp)->postJson("/api/lab-reports/{$id}/transition", ['status' => 'valide'])->assertOk();

        $this->actingAs($tech)->putJson("/api/lab-reports/{$id}", ['title' => 'Modifié'])->assertStatus(422);
        $this->actingAs($resp)->postJson("/api/lab-reports/{$id}/transition", ['status' => 'signe'])->assertOk()->assertJsonPath('status', 'signe');
    }
}
