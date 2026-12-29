<?php

namespace Tests\Feature;

use App\Models\AccessGroup;
use App\Models\Client;
use App\Models\LabCentreGroup;
use App\Models\Site;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\TestCase;

/** Remarques V14 : rapports béton (filtre de statuts par onglet, validation en lot) et fiche Proctor. */
class RemarquesV14Test extends TestCase
{
    use RefreshDatabase;

    private const MESURES = ['d1' => 160, 'd2' => 160, 'd3' => 160, 'd4' => 160, 'd5' => 160, 'd6' => 160, 'h1' => 320, 'h2' => 320, 'h3' => 320, 'masse' => 15.5];

    public function test_rapports_beton_statuts_par_onglet_et_validation_en_lot(): void
    {
        Carbon::setTestNow('2026-12-24 09:00:00');
        $admin = User::factory()->create(['role' => User::ROLE_LAB_ADMIN]);
        $labo = User::factory()->create(['role' => User::ROLE_LAB_TECHNICIAN]);
        $gLabo = AccessGroup::query()->create(['name' => 'Dépouillement', 'permissions' => []]);
        $gControle = AccessGroup::query()->create(['name' => 'Contrôle', 'permissions' => []]);
        $gLabo->users()->attach($labo->id);
        $this->actingAs($admin, 'sanctum');

        foreach (['LOT-1', 'LOT-2'] as $numero) {
            $pv = $this->postJson('/api/beton/pvs', ['numero_pv' => $numero, 'type_essai' => 'compression', 'type_beton' => 'confectionne', 'classe_beton' => 'B25',
                'date_prelevement' => '2026-12-10', 'lieu' => 'Dalle', 'eprouvettes' => [['age_valeur' => 7], ['age_valeur' => 7]]])->assertCreated()->json();
            $ids = array_column($pv['eprouvettes'], 'id');
            $this->postJson('/api/beton/ecrasement', ['valider' => true, 'eprouvettes' => [
                ['id' => $ids[0], 'charge' => 400] + self::MESURES, ['id' => $ids[1], 'charge' => 410] + self::MESURES]])->assertOk();
        }
        $this->putJson('/api/circuits/beton', ['statuts' => [
            ['code' => '01', 'libelle' => 'Laboratoire', 'groupes_traitement' => [$gLabo->id], 'transitions' => [['vers' => '10']]],
            ['code' => '10', 'libelle' => 'Contrôle', 'groupes_traitement' => [$gControle->id], 'transitions' => [['vers' => '01'], ['vers' => 'ZZ']]],
            ['code' => 'ZZ', 'libelle' => 'Imprimé', 'modification' => false, 'impression' => true],
        ]])->assertOk();

        // Le technicien du groupe « Dépouillement » : son filtre « à traiter » ne propose que le statut 01.
        $this->actingAs($labo, 'sanctum');
        $ids = $this->getJson('/api/beton/rapports?onglet=a_traiter')->assertOk()->assertJsonCount(2, 'data')
            ->assertJsonCount(1, 'statuts')->assertJsonPath('statuts.0.value', '01')->json('data.*.id');
        $this->getJson('/api/beton/rapports?onglet=en_cours')->assertOk()->assertJsonCount(0, 'data')
            ->assertJsonCount(1, 'statuts')->assertJsonPath('statuts.0.value', '10');
        $this->getJson('/api/beton/rapports?onglet=clotures')->assertOk()->assertJsonCount(1, 'statuts')->assertJsonPath('statuts.0.value', 'ZZ');

        // L'administrateur, hors du groupe désigné, ne peut pas valider le lot à sa place.
        $this->actingAs($admin, 'sanctum');
        $this->postJson('/api/beton/rapports/statut-suivant', ['ids' => $ids])->assertOk()->assertJsonCount(0, 'traites')->assertJsonCount(2, 'refus');

        // Validation en lot : les deux rapports passent de 01 à 10 en une opération.
        $this->actingAs($labo, 'sanctum');
        $this->postJson('/api/beton/rapports/statut-suivant', ['ids' => []])->assertStatus(422);
        $this->postJson('/api/beton/rapports/statut-suivant', ['ids' => $ids])->assertOk()->assertJsonCount(2, 'traites')->assertJsonCount(0, 'refus')
            ->assertJsonPath('traites.0.de', '01')->assertJsonPath('traites.0.vers', '10');
        $this->getJson('/api/beton/rapports?onglet=a_traiter')->assertOk()->assertJsonCount(0, 'data');
        $this->getJson('/api/beton/rapports?onglet=en_cours&statut=10')->assertOk()->assertJsonCount(2, 'data');
        // Rejoué : il ne traite plus ces rapports, chacun est refusé avec son motif.
        $this->postJson('/api/beton/rapports/statut-suivant', ['ids' => $ids])->assertOk()->assertJsonCount(0, 'traites')
            ->assertJsonPath('refus.0.message', 'Vous ne traitez pas le statut 10.');

        // Au statut 10, « suivant » va vers l'avant (ZZ), jamais vers le renvoi au 01.
        $gControle->users()->attach($labo->id);
        $this->postJson('/api/beton/rapports/statut-suivant', ['ids' => [$ids[0]]])->assertOk()->assertJsonPath('traites.0.vers', 'ZZ');
        $this->getJson('/api/beton/rapports?onglet=clotures')->assertOk()->assertJsonCount(1, 'data');
        Carbon::setTestNow();
    }

    public function test_proctor_champs_obligatoires_provenance_et_valeurs_corrigees(): void
    {
        $admin = User::factory()->create(['role' => User::ROLE_LAB_ADMIN]);
        $client = Client::query()->create(['name' => 'DIRECTION PROVINCIALE', 'phone' => '+212600000004']);
        $site = Site::query()->create(['client_id' => $client->id, 'name' => 'RR408']);
        $centre = LabCentreGroup::query()->create(['code' => 'MO', 'name' => 'Mohammedia', 'active' => true]);
        $this->actingAs($admin, 'sanctum');

        $this->postJson('/api/proctor/pvs', ['norme' => 'nf_p94_093', 'type_proctor' => 'modifie'])->assertStatus(422)
            ->assertJsonValidationErrors(['client_id', 'site_id', 'lab_centre_group_id', 'technicien_id', 'date_prelevement', 'lieu_prelevement', 'date_reception']);

        // Feuille de paillasse du laboratoire, lignes P1 et P2.
        $base = ['norme' => 'nf_p94_093', 'type_proctor' => 'modifie', 'client_id' => $client->id, 'site_id' => $site->id, 'lab_centre_group_id' => $centre->id,
            'technicien_id' => $admin->id, 'date_prelevement' => '2026-12-20', 'date_reception' => '2026-12-21', 'lieu_prelevement' => 'PK 10'];
        $pv = $this->postJson('/api/proctor/pvs', $base + ['echantillons' => [
            ['mesures' => ['pourcentage_eau' => 18, 'masse_totale_humide' => 6900, 'masse_moule' => 3671, 'volume_moule' => 2105, 'masse_tare' => 776, 'masse_humide_tare' => 3100, 'masse_seche_tare' => 2742]],
            ['mesures' => ['pourcentage_eau' => 20, 'masse_totale_humide' => 7240, 'masse_moule' => 3671, 'volume_moule' => 2105, 'masse_tare' => 577, 'masse_humide_tare' => 3200, 'masse_seche_tare' => 2758]],
        ]])->assertCreated()
            ->assertJsonPath('provenance', 'N.C')
            ->assertJsonPath('echantillons.0.calcul.masse_sol_humide', 3229)
            ->assertJsonPath('echantillons.0.calcul.masse_eau', 358)
            ->assertJsonPath('echantillons.0.calcul.masse_sol_sec_teneur', 1966)   // prise de teneur en eau : sol sec + tare − tare
            ->assertJsonPath('echantillons.0.calcul.teneur_eau', 18.21)
            ->assertJsonPath('echantillons.0.calcul.masse_sol_sec', 2731.59)       // moule : sol humide / (1 + w)
            ->assertJsonPath('echantillons.0.calcul.masse_volumique_seche', 1.298)
            ->assertJsonPath('echantillons.1.calcul.masse_sol_sec_teneur', 2181)
            ->assertJsonPath('echantillons.1.calcul.masse_volumique_seche', 1.41)
            ->assertJsonPath('masse_volumique_corrigee', null)->json();
        $this->assertStringNotContainsString('corrigée', $pv['commentaire']);

        // Un champ obligatoire ne peut pas être vidé ; une modification partielle reste possible.
        $this->putJson('/api/proctor/pvs/'.$pv['id'], ['lieu_prelevement' => ''])->assertStatus(422)->assertJsonValidationErrors(['lieu_prelevement']);
        $this->putJson('/api/proctor/pvs/'.$pv['id'], ['courbe_type' => 2])->assertOk()->assertJsonPath('courbe_type', 2);

        // Les deux valeurs corrigées saisies : le commentaire automatique les annonce ; retirées, il revient au texte court.
        $texte = $this->putJson('/api/proctor/pvs/'.$pv['id'], ['masse_volumique_corrigee' => 1.52, 'teneur_eau_corrigee' => 18.6])->assertOk()
            ->assertJsonPath('masse_volumique_corrigee', 1.52)->assertJsonPath('commentaire_manuel', false)->json('commentaire');
        $this->assertStringContainsString("ρd(OPM) de (1.41± 0,0412) Mg/m³ avec une masse volumique corrigée ρ'd(OPM) de (1.52± 0,0331) Mg/m³", $texte);
        $this->assertStringContainsString("W(OPM) de (20.3± 0,342) (%) avec une teneur en eau corrigée W'(OPM) de (18.6± 0,342) (%).", $texte);
        $this->getJson('/api/proctor/pvs/'.$pv['id'].'/resultat')->assertOk()->assertJsonPath('masse_volumique_corrigee', 1.52)->assertJsonPath('teneur_eau_corrigee', 18.6);
        $court = $this->putJson('/api/proctor/pvs/'.$pv['id'], ['masse_volumique_corrigee' => null])->assertOk()->json('commentaire');
        $this->assertStringNotContainsString('corrigée', $court);
    }
}
