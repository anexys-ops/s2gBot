<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\Site;
use App\Models\User;
use App\Services\BetonRapportService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\TestCase;

/** Contrôle de béton lots C et D : rapports par âge, récapitulatif, lieux de prélèvement. */
class BetonRapportsTest extends TestCase
{
    use RefreshDatabase;

    private const MESURES = ['d1' => 160, 'd2' => 160, 'd3' => 160, 'd4' => 160, 'd5' => 160, 'd6' => 160, 'h1' => 320, 'h2' => 320, 'h3' => 320, 'masse' => 15.5];

    public function test_statistiques_d_une_serie(): void
    {
        $s = app(BetonRapportService::class)->statistiques([29.84, 27.85, 22.88], 25.0);
        $this->assertSame(3, $s['n']);
        $this->assertSame(22.88, $s['min']);
        $this->assertSame(29.84, $s['max']);
        $this->assertSame(26.86, $s['moyenne']);
        $this->assertSame(3.58, $s['ecart_type']);
        $this->assertSame(13.3, $s['cv']);
        $this->assertSame(107.4, $s['ratio_classe']);
        $this->assertSame(0, app(BetonRapportService::class)->statistiques([], null)['n']);
    }

    public function test_rapport_recap_et_lieux(): void
    {
        Carbon::setTestNow('2026-12-24 09:00:00');
        $admin = User::factory()->create(['role' => User::ROLE_LAB_ADMIN]);
        $client = Client::query()->create(['name' => 'Client béton', 'phone' => '+212600000001', 'prolab_code' => 'TI1862']);
        $site = Site::query()->create(['client_id' => $client->id, 'name' => 'Chantier béton']);
        $this->actingAs($admin, 'sanctum');

        $base = [
            'type_essai' => 'compression', 'client_id' => $client->id, 'site_id' => $site->id, 'entreprise' => 'SOLAFAK',
            'classe_beton' => 'B25 X M2', 'dimension_nominale' => '160*320', 'date_prelevement' => '2026-11-26',
            'lieu' => 'PH 2éme étage', 'immeuble' => 'Immeuble 1', 'affaissement' => 110,
            'rapport_infos' => ['fournisseur' => 'SPAB', 'numero_bl' => '67005', 'inconnu' => 'x'],
            'eprouvettes' => [['age_valeur' => 7], ['age_valeur' => 7], ['age_valeur' => 7], ['age_valeur' => 28], ['age_valeur' => 28], ['age_valeur' => 28]],
        ];
        $pv = $this->postJson('/api/beton/pvs', ['numero_pv' => '0703480'] + $base)->assertCreated()
            ->assertJsonPath('rapport_infos.fournisseur', 'SPAB')
            ->assertJsonPath('rapport_infos.methode_serrage', 'Tige de piquage')
            ->assertJsonMissingPath('rapport_infos.inconnu')->json();
        $this->postJson('/api/beton/pvs', ['numero_pv' => '0703481', 'lieu' => 'Poteaux RDC', 'immeuble' => null] + $base)->assertCreated();
        $ids = array_column($pv['eprouvettes'], 'id');

        // Pas de rapport tant qu'aucune série n'est validée.
        $this->getJson('/api/beton/rapports')->assertOk()->assertJsonCount(0, 'data');

        $valider = fn (array $charges, int $from) => $this->postJson('/api/beton/ecrasement', ['valider' => true, 'eprouvettes' => collect($charges)
            ->map(fn ($c, $i) => ['id' => $ids[$from + $i], 'charge' => $c] + self::MESURES)->all()])->assertOk();
        $valider([370, 395, 376], 0);   // 7 j : 18,40 / 19,65 / 18,70 → 18,9
        $valider([600, 560, 460], 3);   // 28 j : 29,84 / 27,85 / 22,88 → 26,9

        $rapports = $this->getJson('/api/beton/rapports?client_id='.$client->id)->assertOk()->assertJsonCount(2, 'data')->json('data');
        $r28 = collect($rapports)->firstWhere('age_valeur', 28);
        $this->assertSame('PV N° 0703480 (28 J)', $r28['reference']);
        $this->assertFalse($r28['emis']);

        $d = $this->getJson('/api/beton/rapports/'.$r28['id'])->assertOk()
            ->assertJsonPath('pv.code_client', 'TI1862')
            ->assertJsonPath('pv.infos.fournisseur', 'SPAB')
            ->assertJsonPath('pv.infos.confectionne_par', 'S2G')
            ->assertJsonPath('norme.essai', 'NM EN 12390-3 (2021)')
            ->assertJsonPath('resistance_moyenne', 26.9)
            ->assertJsonCount(6, 'eprouvettes')
            ->assertJsonCount(2, 'evolution')
            ->assertJsonPath('evolution.0.moyenne', 18.9)
            ->assertJsonPath('statistiques.n', 3)
            ->assertJsonPath('masse_volumique_moyenne', 2410)->json();
        $this->assertEquals(25.0, $d['seuil']);
        $this->assertStringContainsString('(26.9± 0.07) MPA, valeur conforme', $d['texte']);

        // Correction manuelle conservée lors d'un recalcul, puis retour au commentaire automatique.
        $this->putJson('/api/beton/rapports/'.$r28['id'], ['texte' => 'Commentaire corrigé.', 'date_emission' => '2026-12-26'])->assertOk()
            ->assertJsonPath('texte', 'Commentaire corrigé.')->assertJsonPath('texte_manuel', true)->assertJsonPath('date_emission', '2026-12-26');
        $this->putJson('/api/beton/pvs/'.$pv['id'], ['numero_pv' => '0703480', 'classe_beton' => 'B30'] + $base)->assertOk();
        $this->getJson('/api/beton/rapports/'.$r28['id'])->assertOk()->assertJsonPath('texte', 'Commentaire corrigé.');
        $this->postJson('/api/beton/rapports/'.$r28['id'].'/regenerer')->assertOk()->assertJsonPath('texte_manuel', false);
        $this->assertStringContainsString('valeur inférieure', $this->getJson('/api/beton/rapports/'.$r28['id'])->json('texte'));

        // Circuit par défaut : 01 → 10 → 20 → 30 (verrouillé, imprimable), puis retour à 20.
        foreach (['10', '20', '30'] as $statut) {
            $this->postJson('/api/beton/rapports/'.$r28['id'].'/statut', ['vers' => $statut])->assertOk()->assertJsonPath('statut', $statut);
        }
        $this->postJson('/api/beton/rapports/'.$r28['id'].'/statut', ['vers' => '01'])->assertStatus(422);   // transition non prévue
        $this->getJson('/api/beton/rapports/'.$r28['id'])->assertOk()->assertJsonPath('emis', true)->assertJsonPath('signe', true)
            ->assertJsonPath('droits.imprimer', true)->assertJsonPath('droits.resultats', false)->assertJsonPath('date_emission', '2026-12-26');
        $this->getJson('/api/beton/rapports?statut=30')->assertOk()->assertJsonCount(1, 'data');
        $this->getJson('/api/beton/rapports?statut=01')->assertOk()->assertJsonCount(1, 'data');
        $this->postJson('/api/beton/rapports/'.$r28['id'].'/statut', ['vers' => '20'])->assertOk()->assertJsonPath('statut', '20')->assertJsonPath('emis', false);

        // Récapitulatif : 2 PV, le premier jugé à 28 j (B30 → 26,9 non conforme).
        $recap = $this->getJson('/api/beton/recap?client_id='.$client->id.'&du=2026-11-01&au=2026-12-31')->assertOk()
            ->assertJsonCount(2, 'data')
            ->assertJsonPath('max_ages', 2)->assertJsonPath('max_eprouvettes', 3)
            ->assertJsonPath('indicateurs.pvs', 2)->assertJsonPath('indicateurs.eprouvettes', 12)
            ->assertJsonPath('indicateurs.eprouvettes_validees', 6)
            ->assertJsonPath('indicateurs.pvs_28', 1)->assertJsonPath('indicateurs.non_conformes_28', 1)
            ->assertJsonPath('data.0.ages.0.moyenne', 18.9)->assertJsonPath('data.0.ages.1.moyenne', 26.9)
            ->assertJsonPath('data.0.conforme_28', false)
            ->assertJsonPath('data.1.ages.0.moyenne', null)->json();
        $this->assertSame([18.4, 19.65, 18.7], $recap['data'][0]['ages'][0]['valeurs']);
        $this->assertEquals(0.0, $recap['indicateurs']['taux_conformite']);
        $this->assertSame('B25', $recap['par_classe'][0]['classe']);
        $this->getJson('/api/beton/recap?entreprise=AUTRE')->assertOk()->assertJsonCount(0, 'data');
        $this->getJson('/api/beton/recap?type_essai=fendage')->assertOk()->assertJsonCount(0, 'data');

        // Lieux de prélèvement du projet.
        $lieux = $this->getJson('/api/beton/lieux-prelevement?client_id='.$client->id.'&site_id='.$site->id)->assertOk()->assertJsonCount(2, 'data')->json('data');
        $this->assertSame('PH 2éme étage', $lieux[0]['lieu']);
        $this->assertSame('Immeuble 1', $lieux[0]['immeuble']);
        $this->assertStringContainsString('28 j : 26.9 MPa', $lieux[0]['resultats']);
        $this->assertSame('', $lieux[1]['resultats']);

        // Un client du portail n'y a pas accès.
        $this->actingAs(User::factory()->create(['role' => User::ROLE_CLIENT]), 'sanctum');
        $this->getJson('/api/beton/rapports')->assertForbidden();
        $this->getJson('/api/beton/recap')->assertForbidden();
        Carbon::setTestNow();
    }
}
