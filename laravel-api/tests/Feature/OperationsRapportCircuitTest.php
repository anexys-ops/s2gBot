<?php

namespace Tests\Feature;

use App\Models\BonCommande;
use App\Models\BonCommandeLigne;
use App\Models\BonLivraison;
use App\Models\Catalogue\Article;
use App\Models\Catalogue\FamilleArticle;
use App\Models\Client;
use App\Models\Dossier;
use App\Models\LabCentreGroup;
use App\Models\MissionTask;
use App\Models\OrdreMission;
use App\Models\OrdreMissionLigne;
use App\Models\Quote;
use App\Models\RapportBC;
use App\Models\Site;
use App\Models\User;
use App\Services\BonLivraisonPdfGenerator;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/** Remarques V8 : tâche Rapport → Référencement → assistante, Opérations et BLC multi-jalons. */
class OperationsRapportCircuitTest extends TestCase
{
    use RefreshDatabase;

    public function test_circuit_complet_du_rapport_jusqu_au_blc(): void
    {
        Storage::fake('local');
        [$admin, $bc, $essai, $rapportTask] = $this->seedOperation();
        $charge = User::factory()->create(['role' => User::ROLE_LAB_TECHNICIAN, 'name' => 'Fahd Hajjami']);
        $yy = (int) now()->format('y');

        $this->actingAs($admin, 'sanctum')->getJson('/api/operations')
            ->assertOk()
            ->assertJsonPath('counts.en_cours', 1)
            ->assertJsonPath('data.0.jalon.label', 'Identification lit de pose')
            ->assertJsonPath('data.0.blc_ready', false);

        // Le responsable joint le rapport et passe la tâche en Référencement.
        $pdf = UploadedFile::fake()->createWithContent('rapport.pdf', "%PDF-1.4\n%%EOF");
        $res = $this->post('/api/mission-tasks/'.$rapportTask->id.'/referencement', [
            'file' => $pdf, 'titre' => "Essai d'identification", 'reference_labo' => '469-1/ID/2026', 'numero_pv' => 'PV-7',
        ], ['Accept' => 'application/json'])->assertCreated()
            ->assertJsonPath('statut', RapportBC::STATUT_REFERENCEMENT)
            ->assertJsonPath('page_garde_type', 'laboratoire')
            ->assertJsonPath('client.name', 'Client opérations');
        $rapportId = $res->json('id');
        $this->assertSame(MissionTask::STATUT_DONE, $rapportTask->fresh()->statut);

        // L'assistante choisit le chargé d'affaires : référence + page de garde + document final.
        $this->postJson("/api/rapport-bc/{$rapportId}/referencer", ['charge_affaires_id' => $charge->id])
            ->assertOk()
            ->assertJsonPath('rapport.reference_rapport', "MO-FH/1ID/{$yy}")
            ->assertJsonPath('rapport.statut', RapportBC::STATUT_VALIDE);
        $this->assertSame(MissionTask::STATUT_VALIDATED, $rapportTask->fresh()->statut);
        $this->assertTrue(RapportBC::find($rapportId)->versions()->where('kind', 'final')->exists());
        $this->get("/api/rapport-bc/{$rapportId}/page-garde")->assertOk()->assertHeader('Content-Type', 'application/pdf');

        // Tâche d'essai pas encore validée : pas de BLC possible.
        $key = $this->getJson('/api/operations')->json('data.0.key');
        $this->assertStringStartsWith($bc->id.'|j:j-1|', $key);
        $this->postJson('/api/operations/blc', ['keys' => [$key]])->assertStatus(422);

        $essai->update(['statut' => MissionTask::STATUT_VALIDATED]);
        $this->getJson('/api/operations')
            ->assertJsonPath('counts.execute', 1)
            ->assertJsonPath('data.0.blc_ready', true)
            ->assertJsonPath('data.0.reference_rapport', "MO-FH/1ID/{$yy}");

        $blId = $this->postJson('/api/operations/blc', ['keys' => [$key]])
            ->assertCreated()
            ->assertJsonPath('lignes.0.reference', "MO-FH/1ID/{$yy}")
            ->json('id');

        $this->getJson('/api/operations')
            ->assertJsonPath('counts.cloture', 1)
            ->assertJsonPath('data.0.bon_livraison.id', $blId);
        $this->postJson('/api/operations/blc', ['keys' => [$key]])->assertStatus(422);

        $this->getJson('/api/v1/bons-livraison')->assertOk()
            ->assertJsonPath('0.transmis_par.id', $admin->id)
            ->assertJsonPath('0.montant_ht', 1600)
            ->assertJsonPath('0.centre.code', 'MO');

        [$bytes] = app(BonLivraisonPdfGenerator::class)->generate(BonLivraison::find($blId));
        $this->assertStringStartsWith('%PDF', $bytes);
    }

    public function test_creation_blc_depuis_bc_desactivee(): void
    {
        [$admin, $bc] = $this->seedOperation();
        $this->actingAs($admin, 'sanctum')
            ->postJson("/api/v1/bons-commande/{$bc->id}/transformer-bl")
            ->assertStatus(422);
    }

    private function seedOperation(): array
    {
        $admin = User::factory()->create(['role' => User::ROLE_LAB_ADMIN]);
        $centre = LabCentreGroup::query()->firstOrCreate(['code' => 'MO'], ['name' => 'Mohammedia', 'sort_order' => 1, 'active' => true]);
        $client = Client::query()->create(['name' => 'Client opérations', 'phone' => '+212600000002']);
        $site = Site::query()->create(['client_id' => $client->id, 'name' => 'Chantier opérations']);
        $dossier = Dossier::query()->create([
            'reference' => 'DOS-OPS', 'titre' => 'Dossier opérations', 'client_id' => $client->id,
            'site_id' => $site->id, 'statut' => Dossier::STATUT_BROUILLON, 'date_debut' => '2026-12-01', 'created_by' => $admin->id,
        ]);
        $family = FamilleArticle::query()->create(['code' => 'TST-OPS', 'libelle' => 'Ops', 'ordre' => 1, 'actif' => true]);
        $essaiArticle = Article::query()->create([
            'ref_famille_article_id' => $family->id, 'code' => 'TST-OPS-AG', 'libelle' => 'Analyse granulométrique',
            'kind' => Article::KIND_PRODUCT, 'prix_unitaire_ht' => 0, 'tva_rate' => 20, 'actif' => true,
        ]);
        $rapportArticle = Article::query()->create([
            'ref_famille_article_id' => $family->id, 'code' => 'TST-OPS-RP', 'libelle' => "Rapport d'essai lit de pose",
            'kind' => Article::KIND_PRODUCT, 'prix_unitaire_ht' => 0, 'tva_rate' => 20, 'actif' => true,
        ]);
        $jalonArticle = Article::query()->create([
            'ref_famille_article_id' => $family->id, 'code' => 'TST-OPS-ID', 'libelle' => 'Identification lit de pose',
            'kind' => 'jalon', 'groupe_code' => 'ID', 'groupe_libelle' => 'Identification',
            'prix_unitaire_ht' => 0, 'tva_rate' => 20, 'actif' => true,
        ]);
        $quote = Quote::query()->create([
            'number' => 'Q-OPS', 'client_id' => $client->id, 'site_id' => $site->id, 'dossier_id' => $dossier->id,
            'quote_date' => '2026-12-01', 'amount_ht' => 1600, 'amount_ttc' => 1920, 'tva_rate' => 20,
            'status' => Quote::STATUS_SIGNED,
            'meta' => ['devis_jalons' => [[
                'id' => 'j-1', 'libelle' => 'Identification lit de pose', 's2g_code' => 'IDLPS', 'quantity' => 1, 'unite' => 'U',
                'montant_ht' => 1600, 'ref_article_id' => $jalonArticle->id,
                'product_ref_article_ids' => [$essaiArticle->id, $rapportArticle->id],
            ]]],
        ]);
        $bc = BonCommande::query()->create([
            'numero' => 'BC-OPS', 'quote_id' => $quote->id, 'dossier_id' => $dossier->id, 'client_id' => $client->id,
            'lab_centre_group_id' => $centre->id, 'statut' => BonCommande::STATUT_CONFIRME, 'date_commande' => '2026-12-01',
            'montant_ht' => 1600, 'montant_ttc' => 1920, 'tva_rate' => 20, 'created_by' => $admin->id,
        ]);
        $om = OrdreMission::query()->create([
            'numero' => 'OM-L-OPS', 'bon_commande_id' => $bc->id, 'dossier_id' => $dossier->id, 'client_id' => $client->id,
            'site_id' => $site->id, 'lab_centre_group_id' => $centre->id, 'type' => OrdreMission::TYPE_LABO,
            'statut' => OrdreMission::STATUT_PLANIFIE, 'created_by' => $admin->id,
        ]);

        $tasks = [];
        foreach ([$essaiArticle, $rapportArticle] as $i => $article) {
            $bcl = BonCommandeLigne::query()->create([
                'bon_commande_id' => $bc->id, 'ref_article_id' => $article->id, 'libelle' => $article->libelle,
                'quantite' => 1, 'prix_unitaire_ht' => 800, 'tva_rate' => 20, 'montant_ht' => 800, 'ordre' => $i,
            ]);
            $line = OrdreMissionLigne::query()->create([
                'ordre_mission_id' => $om->id, 'bon_commande_ligne_id' => $bcl->id, 'ref_article_id' => $article->id,
                'libelle' => $article->libelle, 'quantite' => 1, 'date_prevue' => '2026-12-10', 'ordre' => $i,
            ]);
            $task = $line->ensureTaskExists();
            $task->update(['no_fold_required' => true, 'lab_reference' => '469-1/ID/2026']);
            $tasks[] = $task;
        }

        return [$admin, $bc, $tasks[0], $tasks[1]];
    }
}
