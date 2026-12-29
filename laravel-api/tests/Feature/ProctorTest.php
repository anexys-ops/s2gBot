<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\LabCentreGroup;
use App\Models\Site;
use App\Models\User;
use App\Services\ProctorCalculService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\TestCase;

/** Module « Essai Proctor » : formules des deux normes, PV, échantillons, optimum, résultat pour le compactage. */
class ProctorTest extends TestCase
{
    use RefreshDatabase;

    public function test_formules_des_deux_normes_et_saturation(): void
    {
        $c = app(ProctorCalculService::class);
        // EN 13286-2 — ligne P1 de l'exemple du laboratoire.
        $en = $c->calculer('en_13286_2', ['masse_moule' => 3684, 'volume_moule' => 2105, 'masse_totale_humide' => 8400,
            'masse_contenant' => 650.1, 'masse_contenant_humide' => 1640, 'masse_contenant_seche' => 1602.5, 'seconde_pesee' => 1602.1]);
        $this->assertSame(952.0, $en['masse_sol_sec']);
        $this->assertSame(37.9, $en['masse_eau']);
        $this->assertSame(3.98, $en['teneur_eau']);
        $this->assertSame(2.24, $en['masse_volumique_humide']);
        $this->assertSame(2.155, $en['masse_volumique_seche']);

        // NF P 94-093 : sol humide = total − moule ; w = eau / (sec+tare − tare) ; sol sec du moule = sol humide / (1 + w) ; ρ = masse / volume.
        $nf = $c->calculer('nf_p94_093', ['masse_totale_humide' => 5600, 'masse_moule' => 3800, 'volume_moule' => 944,
            'masse_tare' => 200, 'masse_humide_tare' => 2000, 'masse_seche_tare' => 1700]);
        $this->assertSame(1800.0, $nf['masse_sol_humide']);
        $this->assertSame(1500.0, $nf['masse_sol_sec']);
        $this->assertSame(1500.0, $nf['masse_sol_sec_teneur']);
        $this->assertSame(300.0, $nf['masse_eau']);
        $this->assertSame(20.0, $nf['teneur_eau']);
        $this->assertSame(1.907, $nf['masse_volumique_humide']);
        $this->assertSame(1.589, $nf['masse_volumique_seche']);
        $this->assertNull($c->calculer('nf_p94_093', ['masse_totale_humide' => 5600])['masse_volumique_seche']);

        // Courbes de saturation : valeurs du tableau « Résultat Proctor » (w = 18,2 %, ρs = 2,65).
        $this->assertSame(1.788, $c->saturation(18.2, 100));
        $this->assertSame(1.653, $c->saturation(18.2, 80));

        // Optimum : sommet de la courbe.
        $this->assertSame(['w' => 22.4, 'pd' => 1.45], $c->optimum([['w' => 26.4, 'pd' => 1.27], ['w' => 18.2, 'pd' => 1.30], ['w' => 20.3, 'pd' => 1.41], ['w' => 22.4, 'pd' => 1.45], ['w' => 24.2, 'pd' => 1.37]]));
        // Exemple EN du laboratoire : 2,15 / 2,25 / 2,20 / 2,25 / 2,34 → sommet retenu 2,25 à 5 %.
        $this->assertSame(['w' => 5.0, 'pd' => 2.25], $c->optimum([['w' => 4.0, 'pd' => 2.15], ['w' => 5.0, 'pd' => 2.25], ['w' => 6.1, 'pd' => 2.20], ['w' => 6.9, 'pd' => 2.25], ['w' => 7.8, 'pd' => 2.34]]));
        // Courbe toujours croissante : la plus forte valeur.
        $this->assertSame(['w' => 9.0, 'pd' => 2.0], $c->optimum([['w' => 5.0, 'pd' => 1.8], ['w' => 9.0, 'pd' => 2.0]]));
        $this->assertNull($c->optimum([]));
    }

    public function test_pv_echantillons_optimum_et_resultat_pour_le_compactage(): void
    {
        Carbon::setTestNow('2026-12-25 09:00:00');
        $admin = User::factory()->create(['role' => User::ROLE_LAB_ADMIN]);
        $client = Client::query()->create(['name' => 'DIRECTION PROVINCIALE', 'phone' => '+212600000004', 'prolab_code' => 'TI1829']);
        $site = Site::query()->create(['client_id' => $client->id, 'name' => 'RR408']);
        $centre = LabCentreGroup::query()->create(['code' => 'MO', 'name' => 'Mohammedia', 'active' => true]);
        $this->actingAs($admin, 'sanctum');

        $this->getJson('/api/proctor/options')->assertOk()->assertJsonCount(2, 'normes')->assertJsonPath('refus.en_13286_2.1', '31.5');

        // Pesées NF donnant w ≈ 18 / 20 / 22 / 24 % et ρd = 1,30 / 1,41 / 1,45 / 1,37.
        $ligne = fn (float $pd, float $w) => ['mesures' => ['masse_totale_humide' => 3000 + $pd * 1000 * (1 + $w / 100), 'masse_moule' => 3000, 'volume_moule' => 1000,
            'masse_tare' => 100, 'masse_seche_tare' => 100 + $pd * 1000, 'masse_humide_tare' => 100 + $pd * 1000 * (1 + $w / 100), 'inconnu' => 5]];
        $pv = $this->postJson('/api/proctor/pvs', [
            'norme' => 'nf_p94_093', 'type_proctor' => 'modifie', 'client_id' => $client->id, 'site_id' => $site->id, 'lab_centre_group_id' => $centre->id,
            'technicien_id' => $admin->id, 'date_reception' => '2026-12-21',
            'date_prelevement' => '2026-12-20', 'date_essai' => '2026-12-22', 'lieu_prelevement' => 's22+pk10+500', 'nature_materiau' => 'argile', 'couleur' => 'brunâtre',
            'refus' => ['5' => '0', '20' => '0', '63' => 'ignoré'],
            'echantillons' => [$ligne(1.30, 18), $ligne(1.41, 20), $ligne(1.45, 22), $ligne(1.37, 24)],
        ])->assertCreated()
            ->assertJsonPath('reference_labo', '0001/PR/2026')
            ->assertJsonPath('etat_reception', 'R.A.S')
            ->assertJsonPath('sigle', 'OPM')
            ->assertJsonCount(4, 'echantillons')
            ->assertJsonPath('echantillons.2.numero', 'P3')
            ->assertJsonPath('echantillons.2.calcul.masse_volumique_seche', 1.45)
            ->assertJsonPath('echantillons.2.calcul.teneur_eau', 22)
            ->assertJsonPath('echantillons.0.sr100', 1.794)        // 265 / (100 + 18 × 2,65)
            ->assertJsonMissingPath('echantillons.0.mesures.inconnu')
            ->assertJsonMissingPath('refus.63')
            ->assertJsonPath('masse_volumique_seche_max', 1.45)
            ->assertJsonPath('teneur_eau_optimale', 22)
            ->assertJsonPath('commentaire_manuel', false)->json();
        $this->assertStringContainsString('ρd(OPM) de (1.45± 0,0412) Mg/m³', $pv['commentaire']);
        $this->assertStringContainsString('W(OPM) de (22± 0,342) (%)', $pv['commentaire']);

        // Une ligne de plus : les données existantes sont conservées, l'optimum suit ; Proctor normal → OPN.
        $lignes = collect($pv['echantillons'])->map(fn ($e) => ['mesures' => $e['mesures']])->all();
        $lignes[] = $ligne(1.27, 26);
        $lignes[1] = $ligne(1.50, 20);
        $this->putJson('/api/proctor/pvs/'.$pv['id'], ['type_proctor' => 'normal', 'echantillons' => $lignes])->assertOk()
            ->assertJsonCount(5, 'echantillons')->assertJsonPath('echantillons.4.numero', 'P5')
            ->assertJsonPath('echantillons.0.calcul.masse_volumique_seche', 1.3)
            ->assertJsonPath('masse_volumique_seche_max', 1.5)->assertJsonPath('teneur_eau_optimale', 20)->assertJsonPath('sigle', 'OPN');
        // Moins de lignes : les dernières sont retirées, la numérotation reste P1…Pn.
        $this->putJson('/api/proctor/pvs/'.$pv['id'], ['echantillons' => array_slice($lignes, 0, 3)])->assertOk()->assertJsonCount(3, 'echantillons');

        // Commentaire corrigé à la main : conservé au recalcul ; vidé, il redevient automatique.
        $this->putJson('/api/proctor/pvs/'.$pv['id'], ['commentaire' => 'Commentaire du responsable.'])->assertOk()->assertJsonPath('commentaire_manuel', true);
        $this->putJson('/api/proctor/pvs/'.$pv['id'], ['echantillons' => $lignes])->assertOk()->assertJsonPath('commentaire', 'Commentaire du responsable.');
        $auto = $this->putJson('/api/proctor/pvs/'.$pv['id'], ['commentaire' => ''])->assertOk()->assertJsonPath('commentaire_manuel', false)->json('commentaire');
        $this->assertStringContainsString('ρd(OPN) de (1.5± 0,0412)', $auto);

        // Liste, filtres, et résultat repris par l'essai de compactage.
        $this->getJson('/api/proctor/pvs?client_id='.$client->id.'&norme=nf_p94_093&numero=PR')->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.nombre_echantillons', 5)->assertJsonPath('data.0.masse_volumique_seche_max', 1.5);
        $this->getJson('/api/proctor/pvs?norme=en_13286_2')->assertOk()->assertJsonCount(0, 'data');
        $this->getJson('/api/proctor/pvs/'.$pv['id'].'/resultat')->assertOk()
            ->assertJsonPath('masse_volumique_seche_max', 1.5)->assertJsonPath('teneur_eau_optimale', 20)->assertJsonPath('sigle', 'OPN')
            ->assertJsonPath('site_id', $site->id);

        // Norme EN : ses propres pesées et ses tamis de refus.
        $this->postJson('/api/proctor/pvs', ['norme' => 'en_13286_2', 'type_proctor' => 'modifie', 'date_essai' => '2026-12-23',
            'client_id' => $client->id, 'site_id' => $site->id, 'lab_centre_group_id' => $centre->id, 'technicien_id' => $admin->id,
            'date_prelevement' => '2026-12-20', 'date_reception' => '2026-12-21', 'lieu_prelevement' => 'Sur chantier', 'ps' => 2.7, 'dame' => 'B', 'moule' => 'B',
            'refus' => ['16' => '48', '31.5' => '20', '63' => '0', '5' => 'x'],
            'echantillons' => [['mesures' => ['masse_moule' => 3684, 'volume_moule' => 2105, 'masse_totale_humide' => 8400, 'masse_contenant' => 650.1,
                'masse_contenant_humide' => 1640, 'masse_contenant_seche' => 1602.5, 'seconde_pesee' => 1602.1]]],
        ])->assertCreated()->assertJsonPath('reference_labo', '0002/PR/2026')->assertJsonPath('refus.16', '48')->assertJsonMissingPath('refus.5')
            ->assertJsonPath('echantillons.0.calcul.masse_volumique_seche', 2.155)->assertJsonPath('masse_volumique_seche_max', 2.16)->assertJsonPath('teneur_eau_optimale', 4);

        // Un client du portail n'y a pas accès.
        $this->actingAs(User::factory()->create(['role' => User::ROLE_CLIENT]), 'sanctum');
        $this->getJson('/api/proctor/pvs')->assertForbidden();
        $this->actingAs($admin, 'sanctum');
        $this->deleteJson('/api/proctor/pvs/'.$pv['id'])->assertOk();
        $this->getJson('/api/proctor/pvs')->assertOk()->assertJsonCount(1, 'data');
        Carbon::setTestNow();
    }
}
