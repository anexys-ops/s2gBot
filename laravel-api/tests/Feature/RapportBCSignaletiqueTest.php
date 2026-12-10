<?php

namespace Tests\Feature;

use App\Models\BonCommande;
use App\Models\Catalogue\Article;
use App\Models\Catalogue\FamilleArticle;
use App\Models\Client;
use App\Models\Dossier;
use App\Models\JalonProduct;
use App\Models\LabCentreGroup;
use App\Models\OrdreMission;
use App\Models\OrdreMissionLigne;
use App\Models\RapportBC;
use App\Models\Site;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class RapportBCSignaletiqueTest extends TestCase
{
    use RefreshDatabase;

    public function test_initiales_et_format_de_reference(): void
    {
        $this->assertSame('FH', RapportBC::initialesFromName('Fahd Hajjami'));
        $this->assertSame('EA', RapportBC::initialesFromName('élodie  André-Martin'));
        $this->assertSame('MO-FH/61ID/26', RapportBC::formatReference('MO', 'FH', 61, 'ID', 2026));
        $this->assertSame(
            ['centre' => 'MO', 'initiales' => 'FH', 'sequence' => 737, 'groupe' => 'CQIDR', 'year' => 2026],
            RapportBC::parseReference('MO-FH/737CQIDR/26'),
        );
        $this->assertNull(RapportBC::parseReference('RAP-2026-0001'));
    }

    public function test_rapport_cree_depuis_un_ordre_de_mission_genere_la_reference(): void
    {
        [$admin, $bc, $om, $jalon] = $this->seedRapport();
        $charge = User::factory()->create(['role' => User::ROLE_LAB_TECHNICIAN, 'name' => 'Fahd Hajjami']);
        $year = (int) now()->format('y');

        $this->actingAs($admin, 'sanctum')
            ->getJson('/api/rapport-bc/jalons?ordre_mission_id='.$om->id)
            ->assertOk()
            ->assertJsonPath('0.id', $jalon->id)
            ->assertJsonPath('0.suggested', true);

        $this->getJson('/api/rapport-bc/reference-preview?'.http_build_query([
            'ordre_mission_id' => $om->id, 'jalon_article_id' => $jalon->id, 'charge_affaires_id' => $charge->id,
        ]))->assertOk()->assertJsonPath('reference', "MO-FH/1ID/{$year}");

        $res = $this->postJson('/api/rapport-bc/bons-commande/'.$bc->id, [
            'titre' => "Essai d'identification",
            'ordre_mission_id' => $om->id,
            'jalon_article_id' => $jalon->id,
            'charge_affaires_id' => $charge->id,
            'numero_pv' => 'PV-12',
            'reference_labo' => '469-1/ID/2026',
            'page_garde_type' => 'in_situ',
        ])->assertCreated()
            ->assertJsonPath('reference_rapport', "MO-FH/1ID/{$year}")
            ->assertJsonPath('client.name', 'Client rapport')
            ->assertJsonPath('chantier.name', 'Chantier rapport')
            ->assertJsonPath('jalon.groupe_code', 'ID');
        $this->assertCount(1, $res->json('tache_ids'));

        // Second rapport du même groupe : séquentiel suivant.
        $second = $this->postJson('/api/rapport-bc/bons-commande/'.$bc->id, [
            'ordre_mission_id' => $om->id, 'jalon_article_id' => $jalon->id, 'charge_affaires_id' => $charge->id,
        ])->assertCreated()->assertJsonPath('reference_rapport', "MO-FH/2ID/{$year}");

        // Référence corrigée à la main : le séquentiel repart de là.
        $this->putJson('/api/rapport-bc/'.$second->json('id'), ['reference_rapport' => "MO-FH/60ID/{$year}"])
            ->assertOk()->assertJsonPath('reference_rapport', "MO-FH/60ID/{$year}");
        $this->postJson('/api/rapport-bc/bons-commande/'.$bc->id, [
            'ordre_mission_id' => $om->id, 'jalon_article_id' => $jalon->id, 'charge_affaires_id' => $charge->id,
        ])->assertCreated()->assertJsonPath('reference_rapport', "MO-FH/61ID/{$year}");

        // Changer de chargé d'affaires garde le numéro.
        $autre = User::factory()->create(['role' => User::ROLE_LAB_TECHNICIAN, 'name' => 'Amina Bri']);
        $this->putJson('/api/rapport-bc/'.$res->json('id'), ['charge_affaires_id' => $autre->id])
            ->assertOk()->assertJsonPath('reference_rapport', "MO-AB/1ID/{$year}");
    }

    public function test_ordre_de_mission_d_un_autre_bc_refuse(): void
    {
        [$admin, $bc] = $this->seedRapport();
        $otherBc = BonCommande::query()->create([
            'numero' => 'BC-AUTRE', 'dossier_id' => $bc->dossier_id, 'client_id' => $bc->client_id, 'statut' => BonCommande::STATUT_CONFIRME,
            'date_commande' => '2026-12-01', 'montant_ht' => 0, 'montant_ttc' => 0, 'tva_rate' => 20, 'created_by' => $admin->id,
        ]);
        $foreignOm = OrdreMission::query()->create([
            'numero' => 'OM-AUTRE', 'bon_commande_id' => $otherBc->id, 'client_id' => $bc->client_id,
            'type' => OrdreMission::TYPE_TECHNICIEN, 'statut' => OrdreMission::STATUT_PLANIFIE, 'created_by' => $admin->id,
        ]);

        $this->actingAs($admin, 'sanctum')
            ->postJson('/api/rapport-bc/bons-commande/'.$bc->id, ['ordre_mission_id' => $foreignOm->id])
            ->assertStatus(422);
    }

    private function seedRapport(): array
    {
        $admin = User::factory()->create(['role' => User::ROLE_LAB_ADMIN]);
        $centre = LabCentreGroup::query()->firstOrCreate(['code' => 'MO'], ['name' => 'Mohammedia', 'sort_order' => 1, 'active' => true]);
        $client = Client::query()->create(['name' => 'Client rapport', 'phone' => '+212600000001']);
        $site = Site::query()->create(['client_id' => $client->id, 'name' => 'Chantier rapport']);
        $dossier = Dossier::query()->create([
            'reference' => 'DOS-RAP', 'titre' => 'Dossier rapport', 'client_id' => $client->id,
            'site_id' => $site->id, 'statut' => Dossier::STATUT_BROUILLON, 'date_debut' => '2026-12-01', 'created_by' => $admin->id,
        ]);
        $bc = BonCommande::query()->create([
            'numero' => 'BC-RAP', 'dossier_id' => $dossier->id, 'client_id' => $client->id, 'lab_centre_group_id' => $centre->id,
            'statut' => BonCommande::STATUT_CONFIRME, 'date_commande' => '2026-12-01',
            'montant_ht' => 100, 'montant_ttc' => 120, 'tva_rate' => 20, 'created_by' => $admin->id,
        ]);
        $om = OrdreMission::query()->create([
            'numero' => 'OM-L-RAP', 'bon_commande_id' => $bc->id, 'dossier_id' => $dossier->id, 'client_id' => $client->id,
            'site_id' => $site->id, 'lab_centre_group_id' => $centre->id, 'type' => OrdreMission::TYPE_LABO,
            'statut' => OrdreMission::STATUT_PLANIFIE, 'created_by' => $admin->id,
        ]);

        $family = FamilleArticle::query()->create(['code' => 'TST-GRAN', 'libelle' => 'Granulats', 'ordre' => 1, 'actif' => true]);
        $product = Article::query()->create([
            'ref_famille_article_id' => $family->id, 'code' => 'TST-AG', 'libelle' => 'Analyse granulométrique',
            'kind' => Article::KIND_PRODUCT, 'prix_unitaire_ht' => 0, 'tva_rate' => 20, 'actif' => true,
        ]);
        $jalon = Article::query()->create([
            'ref_famille_article_id' => $family->id, 'code' => 'TST-IDLPS', 'libelle' => 'Identification lit de pose',
            'kind' => 'jalon', 'groupe_code' => 'ID', 'groupe_libelle' => 'Identification',
            'prix_unitaire_ht' => 0, 'tva_rate' => 20, 'actif' => true,
        ]);
        JalonProduct::query()->create(['jalon_article_id' => $jalon->id, 'product_article_id' => $product->id, 'ordre' => 1]);

        $line = OrdreMissionLigne::query()->create([
            'ordre_mission_id' => $om->id, 'ref_article_id' => $product->id, 'libelle' => 'Analyse granulométrique',
            'quantite' => 1, 'date_prevue' => '2026-12-10', 'ordre' => 1,
        ]);
        $line->ensureTaskExists();

        return [$admin, $bc, $om, $jalon];
    }
}
