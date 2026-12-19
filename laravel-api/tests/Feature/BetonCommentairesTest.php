<?php

namespace Tests\Feature;

use App\Models\BetonCommentaire;
use App\Models\BetonLieu;
use App\Models\BetonPv;
use App\Models\User;
use App\Services\BetonCommentaireService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\TestCase;

/** Contrôle de béton lot B : reprise des commentaires et des lieux, paramétrage, commentaire automatique. */
class BetonCommentairesTest extends TestCase
{
    use RefreshDatabase;

    private const MESURES = ['d1' => 160, 'd2' => 160, 'd3' => 160, 'd4' => 160, 'd5' => 160, 'd6' => 160, 'h1' => 320, 'h2' => 320, 'h3' => 320, 'masse' => 15.5];

    public function test_reprise_des_commentaires_et_des_lieux(): void
    {
        $this->assertSame(87, BetonCommentaire::query()->count());
        $this->assertSame(131, BetonLieu::query()->count());
        $this->assertSame(24, BetonCommentaire::query()->where('type_controle', 'CP')->count());
        $this->assertTrue(BetonLieu::query()->where('libelle', 'Poteaux RDC')->exists());
    }

    public function test_selection_du_commentaire_selon_les_criteres(): void
    {
        $s = app(BetonCommentaireService::class);

        $this->assertSame('com01_B25_28', $s->trouver('CP', 'B25', 28, 'J', 29.84)->code);
        $this->assertSame('com02_B25_28', $s->trouver('CP', 'b25', 28, 'J', 24.99)->code);
        $this->assertSame('com01_B25_28', $s->trouver('CP', 'B25', 28, 'J', 25.0)->code);
        $this->assertSame('com03_7', $s->trouver('CP', 'B25', 7, 'J', 18.2)->code);
        $this->assertSame('comCV03_7', $s->trouver('CV', 'B30', 7, 'J', 22.0)->code);
        $this->assertSame('com11_FL_28', $s->trouver('FL', null, 28, 'J', 4.5)->code);
        $this->assertSame('com12_FD_28', $s->trouver('TR', 'B25', 7, 'J', 3.1)->code);
        // Aucune règle : compression à 14 jours, ou âge exprimé en heures.
        $this->assertNull($s->trouver('CP', 'B25', 14, 'J', 20.0));
        $this->assertNull($s->trouver('CP', 'B25', 7, 'H', 20.0));

        $texte = $s->texte($s->trouver('CP', 'B25', 28, 'J', 29.84)->libelle, 29.84);
        $this->assertStringContainsString('est de (29.84± 0.07) MPA, valeur conforme', $texte);
        $this->assertSame('com01_B25_28', $s->trouver('CP', 'B25 X M2', 28, 'J', 29.8)->code);
        $this->assertSame(35.0, $s->seuilClasse('b35 x M2'));
        $this->assertSame(4.45, $s->moyenne('fendage', [4.5, 4.6, 4.25]));
        $this->assertSame('R = 30.5 MPa', $s->texte('R = {resistance} MPa', 30.5));
    }

    public function test_commentaire_genere_quand_la_serie_est_validee(): void
    {
        Carbon::setTestNow('2026-12-24 09:00:00');
        $admin = User::factory()->create(['role' => User::ROLE_LAB_ADMIN]);
        $this->actingAs($admin, 'sanctum');

        $pv = $this->postJson('/api/beton/pvs', [
            'numero_pv' => 'B-100', 'type_essai' => 'compression', 'classe_beton' => 'B25', 'date_prelevement' => '2026-11-26',
            'eprouvettes' => [['age_valeur' => 28], ['age_valeur' => 28], ['age_valeur' => 28]],
        ])->assertCreated()->assertJsonCount(0, 'commentaires')->json();
        $ids = array_column($pv['eprouvettes'], 'id');

        // Deux éprouvettes validées sur trois : pas encore de commentaire.
        $this->postJson('/api/beton/ecrasement', ['valider' => true, 'eprouvettes' => [
            ['id' => $ids[0], 'charge' => 600] + self::MESURES,
            ['id' => $ids[1], 'charge' => 560] + self::MESURES,
        ]])->assertOk()->assertJsonCount(0, 'commentaires');

        // Troisième : la série est complète, moyenne (29,84 + 27,85 + 22,88) / 3 = 26,9 (arrondie à 0,1) → conforme B25.
        $r = $this->postJson('/api/beton/ecrasement', ['valider' => true, 'eprouvettes' => [['id' => $ids[2], 'charge' => 460] + self::MESURES]])
            ->assertOk()->assertJsonCount(1, 'commentaires')->json('commentaires.0');
        $this->assertSame('B-100', $r['numero_pv']);
        $this->assertSame('com01_B25_28', $r['code']);
        $this->assertSame(26.9, $r['resistance_moyenne']);
        $this->assertStringContainsString('est de (26.9± 0.07) MPA, valeur conforme', $r['texte']);

        $this->getJson('/api/beton/pvs/'.$pv['id'])->assertOk()
            ->assertJsonCount(1, 'commentaires')->assertJsonPath('commentaires.0.age_label', '28 j');

        // La classe du PV passe à B30 : le commentaire devient « valeur inférieure ».
        $this->putJson('/api/beton/pvs/'.$pv['id'], [
            'numero_pv' => 'B-100', 'type_essai' => 'compression', 'classe_beton' => 'B30', 'date_prelevement' => '2026-11-26',
            'eprouvettes' => [['age_valeur' => 28], ['age_valeur' => 28], ['age_valeur' => 28]],
        ])->assertOk()->assertJsonPath('commentaires.0.code', 'Com07_B30_28');
        $this->assertStringContainsString('valeur inférieure', BetonPv::query()->findOrFail($pv['id'])->commentaires->first()->texte);
        Carbon::setTestNow();
    }

    public function test_parametrage_des_commentaires_et_des_lieux(): void
    {
        $admin = User::factory()->create(['role' => User::ROLE_LAB_ADMIN]);
        $this->actingAs($admin, 'sanctum');

        $this->getJson('/api/beton/commentaires')->assertOk()->assertJsonCount(87, 'data')->assertJsonPath('peut_modifier', true);
        $this->getJson('/api/beton/commentaires?type_controle=FL')->assertOk()->assertJsonCount(1, 'data');
        $this->getJson('/api/beton/options')->assertOk()->assertJsonCount(131, 'lieux')->assertJsonCount(5, 'types_controle');

        $base = ['code' => 'test_B25_14', 'libelle' => 'Résistance à 14 jours de {resistance} MPa', 'type_controle' => 'CP', 'classe_beton' => 'b25', 'age_valeur' => 14, 'valeur_min' => 0, 'valeur_max' => 0];
        $c = $this->postJson('/api/beton/commentaires', $base)->assertCreated()->assertJsonPath('classe_beton', 'B25')->json();
        $this->postJson('/api/beton/commentaires', $base)->assertStatus(422);
        $this->postJson('/api/beton/commentaires', ['code' => 'x', 'valeur_min' => 30, 'valeur_max' => 10] + $base)->assertStatus(422);
        $this->assertSame('test_B25_14', app(BetonCommentaireService::class)->trouver('CP', 'B25', 14, 'J', 20.0)->code);

        // Désactivé : il n'est plus proposé.
        $this->putJson('/api/beton/commentaires/'.$c['id'], ['actif' => false] + $base)->assertOk()->assertJsonPath('actif', false);
        $this->assertNull(app(BetonCommentaireService::class)->trouver('CP', 'B25', 14, 'J', 20.0));
        $this->deleteJson('/api/beton/commentaires/'.$c['id'])->assertOk();
        $this->assertSame(87, BetonCommentaire::query()->count());

        $l = $this->postJson('/api/beton/lieux', ['libelle' => '  Dalle   terrasse '])->assertCreated()->assertJsonPath('libelle', 'Dalle terrasse')->json();
        $this->postJson('/api/beton/lieux', ['libelle' => 'Poteaux RDC'])->assertStatus(422);
        $this->putJson('/api/beton/lieux/'.$l['id'], ['libelle' => 'Dalle terrasse', 'actif' => false])->assertOk();
        $this->getJson('/api/beton/options')->assertOk()->assertJsonCount(131, 'lieux');
        $this->getJson('/api/beton/lieux')->assertOk()->assertJsonCount(132, 'data');
        $this->deleteJson('/api/beton/lieux/'.$l['id'])->assertOk();

        // Un technicien consulte mais ne modifie pas le paramétrage.
        $this->actingAs(User::factory()->create(['role' => User::ROLE_LAB_TECHNICIAN]), 'sanctum');
        $this->getJson('/api/beton/commentaires')->assertOk()->assertJsonPath('peut_modifier', false);
        $this->postJson('/api/beton/commentaires', ['code' => 'y'] + $base)->assertForbidden();
        $this->postJson('/api/beton/lieux', ['libelle' => 'Autre'])->assertForbidden();
    }
}
