<?php

namespace Tests\Feature;

use App\Models\AccessGroup;
use App\Models\Client;
use App\Models\LabCentreGroup;
use App\Models\Site;
use App\Models\User;
use App\Services\CompactageService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\TestCase;

/** Module « Essai de compactage » : formules, Proctor de référence, commentaire avec points, rapports et circuit. */
class CompactageTest extends TestCase
{
    use RefreshDatabase;

    public function test_formules_du_cahier_des_charges(): void
    {
        $c = app(CompactageService::class)->calculer(['volume_initial' => 100, 'volume_final' => 1100, 'masse_tare' => 200,
            'masse_humide_tare' => 2650, 'masse_seche_tare' => 2520, 'masse_20mm' => 464], 2.27);
        $this->assertSame(1000.0, $c['volume_trou']);
        $this->assertSame(2450.0, $c['masse_humide']);
        $this->assertSame(2320.0, $c['masse_seche']);
        $this->assertSame(130.0, $c['masse_eau']);
        $this->assertSame(5.6, $c['teneur_eau']);                    // 130 / 2320
        $this->assertSame(2.45, $c['masse_volumique_humide']);
        $this->assertSame(2.32, $c['masse_volumique_seche']);        // 2,45 / 1,056
        $this->assertSame(20.0, $c['pourcentage_20mm']);
        $this->assertSame(2.337, $c['masse_volumique_corrigee']);    // 2,27 / (1 + 0,20 × (2,27 / 2,65 − 1))
        $this->assertSame(99.27, $c['indice_compactage']);
        // Sans Proctor ou sans mesures : pas d'indice.
        $this->assertNull(app(CompactageService::class)->calculer(['volume_final' => 1100], null)['indice_compactage']);
    }

    public function test_pv_proctor_de_reference_commentaire_et_circuit(): void
    {
        Carbon::setTestNow('2026-12-31 09:00:00');
        $admin = User::factory()->create(['role' => User::ROLE_LAB_ADMIN]);
        $tech = User::factory()->create(['role' => User::ROLE_LAB_TECHNICIAN]);
        $client = Client::query()->create(['name' => 'ACCIONA', 'phone' => '+212600000010', 'prolab_code' => 'TI2023']);
        $site = Site::query()->create(['client_id' => $client->id, 'name' => 'Station de dessalement']);
        $autre = Site::query()->create(['client_id' => $client->id, 'name' => 'Autre chantier']);
        $centre = LabCentreGroup::query()->create(['code' => 'MO', 'name' => 'Mohammedia', 'active' => true]);
        $this->actingAs($admin, 'sanctum');

        // Proctor de référence du même client et du même chantier (ρd max 2,27 à 6,1 %).
        $proctorBase = ['norme' => 'en_13286_2', 'type_proctor' => 'modifie', 'client_id' => $client->id, 'lab_centre_group_id' => $centre->id, 'technicien_id' => $tech->id,
            'date_prelevement' => '2026-12-20', 'date_reception' => '2026-12-21', 'lieu_prelevement' => 'Zone 10'];
        $ech = ['mesures' => ['masse_moule' => 3684, 'volume_moule' => 2105, 'masse_totale_humide' => 8752.9, 'masse_contenant' => 650.1,
            'masse_contenant_humide' => 1660.2, 'masse_contenant_seche' => 1602.5, 'seconde_pesee' => 1602.1]];
        $proctor = $this->postJson('/api/proctor/pvs', $proctorBase + ['site_id' => $site->id, 'echantillons' => [$ech]])->assertCreated()->json();
        $proctorAutre = $this->postJson('/api/proctor/pvs', $proctorBase + ['site_id' => $autre->id, 'echantillons' => [$ech]])->assertCreated()->json('id');
        $sansResultat = $this->postJson('/api/proctor/pvs', $proctorBase + ['site_id' => $site->id])->assertCreated()->json('id');
        $mv = $proctor['masse_volumique_seche_max'];
        $this->assertNotNull($mv);
        // La recherche du Proctor ne propose que ceux du client et du chantier.
        $this->getJson('/api/proctor/pvs?client_id='.$client->id.'&site_id='.$site->id)->assertOk()->assertJsonCount(2, 'data');

        $this->getJson('/api/compactage/options')->assertOk()->assertJsonCount(6, 'commentaires')->assertJsonPath('commentaires.0.code', 'CC1')->assertJsonCount(4, 'statuts');
        $base = ['numero_pv' => '0150475', 'date_prelevement' => '2026-12-28', 'situation' => 'Couche de fondation route 4 pk0+000 au pk0+100 zone 10',
            'client_id' => $client->id, 'site_id' => $site->id, 'entreprise' => 'STAIP', 'technicien_id' => $tech->id, 'lab_centre_group_id' => $centre->id];
        // Champs obligatoires, Proctor d'un autre chantier ou sans résultat : refusés.
        $this->postJson('/api/compactage/pvs', ['numero_pv' => 'X'])->assertStatus(422)->assertJsonValidationErrors(['situation', 'client_id', 'site_id', 'technicien_id', 'lab_centre_group_id', 'proctor_pv_id']);
        $this->postJson('/api/compactage/pvs', $base + ['proctor_pv_id' => $proctorAutre])->assertStatus(422);
        $this->postJson('/api/compactage/pvs', $base + ['proctor_pv_id' => $sansResultat])->assertStatus(422);

        $point = fn (float $ms, string $nature = 'GNF') => ['point_implantation' => 'Couche fondation', 'implantation' => 'PK 0+050', 'nature' => $nature,
            'mesures' => ['volume_initial' => 100, 'volume_final' => 1100, 'masse_tare' => 200, 'masse_humide_tare' => 2650, 'masse_seche_tare' => 200 + $ms, 'masse_20mm' => 0]];
        // 3 points demandés, un seul mesuré : le PV reste en saisie, ce n'est pas encore un rapport.
        $pv = $this->postJson('/api/compactage/pvs', $base + ['proctor_pv_id' => $proctor['id'], 'points' => [$point(2320), ['nature' => 'GNF'], ['nature' => null]]])->assertCreated()
            ->assertJsonPath('reference_labo', '0001/CC/2026')
            ->assertJsonPath('proctor.reference', $proctor['reference_labo'])->assertJsonPath('proctor.masse_volumique', $mv)->assertJsonPath('proctor.sigle', 'OPM')
            ->assertJsonCount(3, 'points')->assertJsonPath('points.2.numero', 'P3')
            ->assertJsonPath('points.0.calcul.masse_volumique_seche', 2.32)
            ->assertJsonPath('points.0.calcul.masse_volumique_corrigee', $mv)      // aucun élément > 20 mm : pas de correction
            ->assertJsonPath('complet', false)->assertJsonPath('statut', null)->assertJsonPath('statut_label', 'En saisie')
            ->assertJsonPath('commentaire_code', 'CC1')->json();
        $this->assertSame(round(2.32 / $mv * 100, 2), $pv['points'][0]['calcul']['indice_compactage']);
        $this->getJson('/api/compactage/rapports?onglet=a_traiter')->assertOk()->assertJsonCount(0, 'data');

        // Tous les points mesurés : le rapport est créé au statut 01, avec le commentaire CC1 par défaut.
        $pv = $this->putJson('/api/compactage/pvs/'.$pv['id'], ['points' => [$point(2320), $point(2310), $point(2300)]])->assertOk()
            ->assertJsonPath('complet', true)->assertJsonPath('statut', '01')->assertJsonPath('date_emission', '2026-12-31')
            ->assertJsonPath('commentaire', 'Les résultats des essais effectués sur les échantillons prélevés s’avèrent concluants.')
            ->assertJsonPath('droits.imprimer', false)->assertJsonPath('historique.0.action', 'creation')->json();

        // Bouton « Points » : P1 et P2 cochés s'insèrent dans le commentaire ; un autre commentaire type garde les points.
        $this->putJson('/api/compactage/pvs/'.$pv['id'], ['points_commentaire' => ['P1', 'P2', 'P9']])->assertOk()
            ->assertJsonPath('points_commentaire', ['P1', 'P2'])
            ->assertJsonPath('commentaire', 'Les résultats des essais effectués sur P1, P2 les échantillons prélevés s’avèrent concluants.');
        $cc5 = collect($this->getJson('/api/compactage/commentaires')->json('data'))->firstWhere('code', 'CC5')['id'];
        $this->putJson('/api/compactage/pvs/'.$pv['id'], ['compactage_commentaire_id' => $cc5])->assertOk()
            ->assertJsonPath('commentaire', 'Mise à part les zones de prélèvements P1, P2, nous recommandons la reprise des travaux de compactage.');
        // Texte retouché à la main : conservé ; vidé, il redevient automatique.
        $this->putJson('/api/compactage/pvs/'.$pv['id'], ['commentaire' => 'Texte libre.'])->assertOk()->assertJsonPath('commentaire_manuel', true);
        $this->putJson('/api/compactage/pvs/'.$pv['id'], ['points_commentaire' => []])->assertOk()->assertJsonPath('commentaire', 'Texte libre.');
        $this->putJson('/api/compactage/pvs/'.$pv['id'], ['commentaire' => ''])->assertOk()->assertJsonPath('commentaire_manuel', false)
            ->assertJsonPath('commentaire', 'Mise à part les zones de prélèvements, nous recommandons la reprise des travaux de compactage.');

        // Circuit, même principe que le béton : groupe désigné au statut 01, onglets, validation en lot.
        $groupe = AccessGroup::query()->create(['name' => 'Dépouillement', 'permissions' => []]);
        $groupe->users()->attach($tech->id);
        $this->putJson('/api/circuits/compactage', ['statuts' => [
            ['code' => '01', 'libelle' => 'Responsable laboratoire', 'groupes_traitement' => [$groupe->id], 'transitions' => [['vers' => '10']]],
            ['code' => '10', 'libelle' => 'Responsable contrôle', 'transitions' => [['vers' => 'ZZ'], ['vers' => '01']]],
            ['code' => 'ZZ', 'libelle' => 'Imprimé', 'modification' => false, 'impression' => true],
        ]])->assertOk();
        $this->getJson('/api/compactage/rapports?onglet=a_traiter')->assertOk()->assertJsonCount(0, 'data');        // l'administrateur n'est pas du groupe
        $this->getJson('/api/compactage/rapports?onglet=en_cours')->assertOk()->assertJsonCount(1, 'data');
        $this->postJson('/api/compactage/rapports/suivant', ['ids' => [$pv['id']]])->assertOk()->assertJsonCount(0, 'traites')->assertJsonCount(1, 'refus');

        $this->actingAs($tech, 'sanctum');
        $this->getJson('/api/compactage/rapports?onglet=a_traiter')->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('statuts.0.value', '01');
        $this->postJson('/api/compactage/rapports/suivant', ['ids' => [$pv['id']]])->assertOk()->assertJsonPath('traites.0.vers', '10');
        $this->getJson('/api/compactage/rapports?onglet=a_traiter')->assertOk()->assertJsonCount(0, 'data');
        $this->putJson('/api/compactage/pvs/'.$pv['id'], ['situation' => 'Modifié hors de son niveau'])->assertStatus(422);

        // Statut 10 sans groupe désigné : l'administration traite ; au statut ZZ le rapport est clôturé, verrouillé et imprimable.
        $this->actingAs($admin, 'sanctum');
        $this->putJson('/api/compactage/pvs/'.$pv['id'], ['situation' => 'Couche de fondation, zone 10'])->assertOk()->assertJsonPath('situation', 'Couche de fondation, zone 10');
        $this->postJson('/api/compactage/pvs/'.$pv['id'].'/statut', ['vers' => 'ZZ'])->assertOk()->assertJsonPath('statut', 'ZZ')
            ->assertJsonPath('cloture', true)->assertJsonPath('signe', true)->assertJsonPath('droits.imprimer', true)->assertJsonPath('droits.modifier', false);
        $this->putJson('/api/compactage/pvs/'.$pv['id'], ['situation' => 'Trop tard'])->assertStatus(422);
        $this->getJson('/api/compactage/rapports?onglet=clotures')->assertOk()->assertJsonCount(1, 'data');
        $this->getJson('/api/compactage/pvs?numero=0150')->assertOk()->assertJsonCount(1, 'data');

        // Un client du portail n'y a pas accès.
        $this->actingAs(User::factory()->create(['role' => User::ROLE_CLIENT]), 'sanctum');
        $this->getJson('/api/compactage/pvs')->assertForbidden();
        Carbon::setTestNow();
    }
}
