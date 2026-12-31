<?php

namespace Tests\Feature;

use App\Models\BetonPv;
use App\Models\Client;
use App\Models\LabCentreGroup;
use App\Models\ProctorPv;
use App\Models\Site;
use App\Models\User;
use App\Support\CentreAccess;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** Droits d'accès par centre : listes de choix, création et consultation limitées aux centres de l'utilisateur. */
class CentreAccessTest extends TestCase
{
    use RefreshDatabase;

    public function test_listes_creation_et_consultation_limitees_aux_centres_de_l_utilisateur(): void
    {
        $admin = User::factory()->create(['role' => User::ROLE_LAB_ADMIN]);
        $tech = User::factory()->create(['role' => User::ROLE_LAB_TECHNICIAN]);
        [$mo, $ag, $fs] = collect([['MO', 'Mohammedia'], ['AG', 'Agadir'], ['FS', 'Fès']])
            ->map(fn ($c, $i) => LabCentreGroup::query()->create(['code' => $c[0], 'name' => $c[1], 'active' => true, 'sort_order' => $i]))->all();
        $client = Client::query()->create(['name' => 'Client centres', 'phone' => '+212600000009']);
        $site = Site::query()->create(['client_id' => $client->id, 'name' => 'Chantier centres']);

        // Sans affectation : tous les centres, tous les documents.
        $this->actingAs($admin, 'sanctum');
        $pv = fn (string $numero, ?int $centre) => ['numero_pv' => $numero, 'type_essai' => 'compression', 'classe_beton' => 'B25', 'date_prelevement' => '2026-12-20',
            'lieu' => 'Dalle', 'lab_centre_group_id' => $centre, 'eprouvettes' => [['age_valeur' => 7]]];
        foreach ([['PV-MO', $mo->id], ['PV-AG', $ag->id], ['PV-FS', $fs->id], ['PV-SANS', null]] as [$n, $c]) {
            $this->postJson('/api/beton/pvs', $pv($n, $c))->assertCreated();
        }
        $proctor = fn (int $centre) => ['norme' => 'nf_p94_093', 'type_proctor' => 'modifie', 'client_id' => $client->id, 'site_id' => $site->id, 'lab_centre_group_id' => $centre,
            'technicien_id' => $tech->id, 'date_prelevement' => '2026-12-20', 'date_reception' => '2026-12-21', 'lieu_prelevement' => 'PK 10'];
        $proctorFs = $this->postJson('/api/proctor/pvs', $proctor($fs->id))->assertCreated()->json('id');
        $this->postJson('/api/proctor/pvs', $proctor($mo->id))->assertCreated();
        $this->getJson('/api/v1/lab-centre-groups')->assertOk()->assertJsonCount(3);
        $this->getJson('/api/beton/pvs')->assertOk()->assertJsonCount(4, 'data');

        // Technicien affecté à MO et AG.
        $this->putJson('/api/admin/users/'.$tech->id, ['lab_centre_group_ids' => [$mo->id, $ag->id]])->assertOk()->assertJsonCount(2, 'lab_centre_groups');
        $this->actingAs($tech, 'sanctum');
        CentreAccess::vider();
        // Listes de choix : uniquement ses centres, partout (liste générale, options béton et Proctor).
        $this->assertSame(['MO', 'AG'], $this->getJson('/api/v1/lab-centre-groups')->assertOk()->json('*.code'));
        $this->assertSame(['MO', 'AG'], $this->getJson('/api/beton/options')->assertOk()->json('centres.*.code'));
        $this->assertSame(['MO', 'AG'], $this->getJson('/api/proctor/options')->assertOk()->json('centres.*.code'));
        $this->assertSame(['MO', 'AG'], $this->getJson('/api/v1/lab-centre-groups?all=1')->assertOk()->json('*.code'));   // all=1 réservé à l'administrateur
        // Consultation : ses centres et les documents sans centre, jamais ceux des autres centres.
        $this->assertEqualsCanonicalizing(['PV-MO', 'PV-AG', 'PV-SANS'], $this->getJson('/api/beton/pvs')->assertOk()->json('data.*.numero_pv'));
        $this->getJson('/api/beton/pvs?numero=PV-FS')->assertOk()->assertJsonCount(0, 'data');
        $this->getJson('/api/proctor/pvs')->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.centre.code', 'MO');
        $this->getJson('/api/proctor/pvs/'.$proctorFs)->assertNotFound();
        $this->getJson('/api/beton/pvs/'.BetonPv::query()->withoutGlobalScope('centres')->where('numero_pv', 'PV-FS')->value('id'))->assertNotFound();
        // Création : possible dans ses centres, refusée dans un autre.
        $this->postJson('/api/beton/pvs', $pv('PV-AG-2', $ag->id))->assertCreated();
        $this->postJson('/api/beton/pvs', $pv('PV-FS-2', $fs->id))->assertStatus(422);
        $this->postJson('/api/proctor/pvs', $proctor($fs->id))->assertStatus(422);
        $this->assertSame(0, BetonPv::query()->withoutGlobalScope('centres')->where('numero_pv', 'PV-FS-2')->count());

        // L'administrateur, sans affectation, voit toujours tout — et tous les centres pour gérer les utilisateurs.
        $this->actingAs($admin, 'sanctum');
        CentreAccess::vider();
        $this->getJson('/api/beton/pvs')->assertOk()->assertJsonCount(5, 'data');
        $this->getJson('/api/admin/users/'.$tech->id)->assertOk()->assertJsonCount(2, 'lab_centre_groups');
        $this->assertSame(2, ProctorPv::query()->count());
    }
}
