<?php

namespace Tests\Feature;

use App\Models\BetonEprouvette;
use App\Models\BetonPv;
use App\Models\Client;
use App\Models\Site;
use App\Models\User;
use App\Services\BetonCalculService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\TestCase;

/** Module « Contrôle de béton » lot A : PV, éprouvettes, réception, liste d'écrasement. */
class BetonControleTest extends TestCase
{
    use RefreshDatabase;

    public function test_formules_du_cahier_des_charges(): void
    {
        $calc = new BetonCalculService;

        // Compression : éprouvette 160×320, 15,5 kg, 600 kN.
        $r = $calc->calculer(BetonPv::TYPE_COMPRESSION, [
            'd1' => 160, 'd2' => 160, 'd3' => 160, 'd4' => 160, 'd5' => 160, 'd6' => 160,
            'h1' => 320, 'h2' => 320, 'h3' => 320, 'masse' => 15.5, 'charge' => 600,
        ]);
        $this->assertSame(160.0, $r['moyen_diametre']);
        $this->assertSame(320.0, $r['moyen_hauteur']);
        $this->assertSame(2410, $r['masse_volumique']);
        $this->assertSame(29.84, $r['resistance']);

        // d2 vide : le diamètre moyen est d1.
        $r = $calc->calculer(BetonPv::TYPE_CONVENANCE, ['d1' => 150, 'h1' => 300, 'masse' => 12.8, 'charge' => 450]);
        $this->assertSame(150.0, $r['moyen_diametre']);
        $this->assertSame(25.46, $r['resistance']);

        // Fendage : arrondi au 0,05 le plus proche.
        $r = $calc->calculer(BetonPv::TYPE_FENDAGE, ['d1' => 160, 'h1' => 320, 'charge' => 250000]);
        $this->assertSame(3.1, $r['resistance']);

        // Flexion : (Charge × h1) / (d1 × d2²).
        $r = $calc->calculer(BetonPv::TYPE_FLEXION, ['d1' => 100, 'd2' => 100, 'h1' => 300, 'charge' => 15000]);
        $this->assertSame(4.5, $r['resistance']);
    }

    public function test_pv_eprouvettes_reception_et_liste_ecrasement(): void
    {
        Carbon::setTestNow('2026-12-24 09:00:00');
        $admin = User::factory()->create(['role' => User::ROLE_LAB_ADMIN]);
        $client = Client::query()->create(['name' => 'Client béton', 'phone' => '+212600000001']);
        $site = Site::query()->create(['client_id' => $client->id, 'name' => 'Chantier béton']);
        $this->actingAs($admin, 'sanctum');

        $payload = [
            'numero_pv' => '0556677', 'type_essai' => 'compression', 'client_id' => $client->id, 'site_id' => $site->id,
            'classe_beton' => 'B25', 'dimension_nominale' => '160*320', 'date_prelevement' => '2026-12-17',
            'lieu' => 'Poteaux RDC', 'immeuble' => 'Immeuble 1', 'technicien_id' => $admin->id,
            'eprouvettes' => [
                ['age_valeur' => 7], ['age_valeur' => 7], ['age_valeur' => 7],
                ['age_valeur' => 28], ['age_valeur' => 28], ['age_valeur' => 28],
            ],
        ];
        $pv = $this->postJson('/api/beton/pvs', $payload)->assertCreated()
            ->assertJsonPath('nombre_eprouvettes', 6)
            ->assertJsonPath('ages', '7 / 28')
            ->assertJsonPath('eprouvettes.0.numero', '0556677/1')
            ->assertJsonPath('eprouvettes.0.date_essai', '2026-12-24')
            ->assertJsonPath('eprouvettes.5.numero', '0556677/6')
            ->assertJsonPath('eprouvettes.5.date_essai', '2027-01-14')
            ->assertJsonPath('date_reception', '2026-12-17')
            ->json();
        $this->assertNotEmpty($pv['reference_labo']);

        // Numéro de PV unique.
        $this->postJson('/api/beton/pvs', $payload)->assertStatus(422);

        // Modification : date de prélèvement et âges → dates d'essai recalculées, 5 éprouvettes.
        $payload['date_prelevement'] = '2026-12-18';
        $payload['eprouvettes'] = [['age_valeur' => 6], ['age_valeur' => 6], ['age_valeur' => 6], ['age_valeur' => 28], ['age_valeur' => 28]];
        $this->putJson('/api/beton/pvs/'.$pv['id'], $payload)->assertOk()
            ->assertJsonPath('nombre_eprouvettes', 5)
            ->assertJsonPath('eprouvettes.0.date_essai', '2026-12-24')
            ->assertJsonPath('eprouvettes.4.date_essai', '2027-01-15')
            ->assertJsonPath('reference_labo', $pv['reference_labo']);

        // Liste des PV et réception.
        $this->getJson('/api/beton/pvs?numero=05566&client_id='.$client->id)->assertOk()->assertJsonCount(1, 'data');
        $this->getJson('/api/beton/pvs?du=2027-01-01')->assertOk()->assertJsonCount(0, 'data');
        $this->putJson('/api/beton/pvs/'.$pv['id'].'/reception', ['date_reception' => '2026-12-19'])->assertOk()
            ->assertJsonPath('date_reception', '2026-12-19');
        $this->getJson('/api/beton/pvs?reception_du=2026-12-19&reception_au=2026-12-19')->assertOk()->assertJsonCount(1, 'data');

        // Liste d'écrasement du jour : les 3 éprouvettes à 6 jours, pas celles à 28 jours.
        $liste = $this->getJson('/api/beton/ecrasement?type_essai=compression')->assertOk()->assertJsonCount(3, 'data')->json('data');
        $this->assertSame('0556677', $liste[0]['numero_pv']);
        $this->assertSame('B25', $liste[0]['classe_beton']);
        $this->assertSame('Plane', $liste[0]['etat_surface']);
        $this->assertSame('Correcte', $liste[0]['type_rupture']);
        $this->getJson('/api/beton/ecrasement?type_essai=fendage')->assertOk()->assertJsonCount(0, 'data');

        $mesures = ['d1' => 160, 'd2' => 160, 'd3' => 160, 'd4' => 160, 'd5' => 160, 'd6' => 160, 'h1' => 320, 'h2' => 320, 'h3' => 320, 'masse' => 15.5, 'charge' => 600];

        // Valider sans mesure : refusé.
        $this->postJson('/api/beton/ecrasement', ['valider' => true, 'eprouvettes' => [['id' => $liste[0]['id']]]])->assertStatus(422);

        // Enregistrer sans valider : reste dans la liste, résultats calculés.
        $this->postJson('/api/beton/ecrasement', ['eprouvettes' => [['id' => $liste[0]['id']] + $mesures]])->assertOk()
            ->assertJsonPath('validees', 0);
        $e = BetonEprouvette::query()->findOrFail($liste[0]['id']);
        $this->assertSame(BetonEprouvette::STATUT_SAISI, $e->statut);
        $this->assertSame(29.84, $e->resistance);
        $this->assertSame(2410, $e->masse_volumique);
        $this->getJson('/api/beton/ecrasement')->assertOk()->assertJsonCount(3, 'data');

        // Valider deux éprouvettes en une opération : elles sortent de la liste.
        $this->postJson('/api/beton/ecrasement', ['valider' => true, 'eprouvettes' => [
            ['id' => $liste[0]['id']] + $mesures,
            ['id' => $liste[1]['id']] + $mesures,
        ]])->assertOk()->assertJsonPath('validees', 2);
        $this->getJson('/api/beton/ecrasement')->assertOk()->assertJsonCount(1, 'data');
        $this->getJson('/api/beton/ecrasement?historique=1')->assertOk()->assertJsonCount(2, 'data');

        // Une éprouvette validée ne se modifie plus et ne se retire plus du PV.
        $this->postJson('/api/beton/ecrasement', ['eprouvettes' => [['id' => $liste[0]['id'], 'charge' => 1]]])->assertStatus(422);
        $payload['eprouvettes'] = [['age_valeur' => 6]];
        $this->putJson('/api/beton/pvs/'.$pv['id'], $payload)->assertStatus(422);
        // Suppression d'un PV validé : refusée à un technicien, permise à l'administrateur (voir plus bas).
        $this->actingAs(User::factory()->create(['role' => User::ROLE_LAB_TECHNICIAN]), 'sanctum');
        $this->deleteJson('/api/beton/pvs/'.$pv['id'])->assertStatus(422);
        $this->actingAs($admin, 'sanctum');
        $this->getJson('/api/beton/pvs')->assertOk()->assertJsonPath('admin', true);

        // Le lendemain, l'éprouvette non écrasée n'apparaît que si l'on inclut les retards.
        Carbon::setTestNow('2026-12-25 09:00:00');
        $this->getJson('/api/beton/ecrasement')->assertOk()->assertJsonCount(0, 'data');
        $this->getJson('/api/beton/ecrasement?retards=1')->assertOk()->assertJsonCount(1, 'data');

        // L'administrateur supprime le PV validé : éprouvettes et rapports partent avec, le numéro est réutilisable.
        $this->deleteJson('/api/beton/pvs/'.$pv['id'])->assertOk();
        $this->assertSame(0, BetonPv::withTrashed()->count());
        $this->assertSame(0, BetonEprouvette::query()->count());
        $this->postJson('/api/beton/pvs', ['numero_pv' => '0556677', 'type_essai' => 'compression', 'date_prelevement' => '2026-12-20', 'eprouvettes' => [['age_valeur' => 7]]])->assertCreated();

        // Un client du portail n'a pas accès au module.
        $this->actingAs(User::factory()->create(['role' => User::ROLE_CLIENT]), 'sanctum');
        $this->getJson('/api/beton/pvs')->assertForbidden();
        Carbon::setTestNow();
    }
}
