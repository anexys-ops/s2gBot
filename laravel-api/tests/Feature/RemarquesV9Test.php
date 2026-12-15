<?php

namespace Tests\Feature;

use App\Models\BonCommande;
use App\Models\BonCommandeLigne;
use App\Models\Catalogue\Article;
use App\Models\Catalogue\FamilleArticle;
use App\Models\Client;
use App\Models\Dossier;
use App\Models\LabCentreGroup;
use App\Models\MissionTask;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\OrdreMission;
use App\Models\OrdreMissionLigne;
use App\Models\Quote;
use App\Models\Sample;
use App\Models\Site;
use App\Models\TestType;
use App\Models\User;
use App\Support\FrenchAmountInWords;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/** Remarques V9 : PV / réf. labo sur la tâche Rapport, avancement par ordre de mission, montant en lettres. */
class RemarquesV9Test extends TestCase
{
    use RefreshDatabase;

    public function test_montant_en_lettres(): void
    {
        $this->assertSame('Sept mille soixante-huit DIRHAMS', FrenchAmountInWords::format(7068));
        $this->assertSame('Cinq mille huit cent quatre-vingt-dix DIRHAMS', FrenchAmountInWords::format(5890));
        $this->assertSame('Vingt et un DIRHAMS', FrenchAmountInWords::format(21));
        $this->assertSame('Soixante et onze DIRHAMS', FrenchAmountInWords::format(71));
        $this->assertSame('Quatre-vingts DIRHAMS', FrenchAmountInWords::format(80));
        $this->assertSame('Deux cent mille DIRHAMS', FrenchAmountInWords::format(200000));
        $this->assertSame('Mille deux cent cinquante DIRHAMS et cinquante centimes', FrenchAmountInWords::format(1250.5));
    }

    public function test_pv_et_ref_labo_sur_la_tache_rapport_et_avancement_par_om(): void
    {
        Storage::fake('local');
        $s = $this->seedV9();
        /** @var MissionTask $deplacement */
        $deplacement = $s['deplacement'];
        $rapport = $s['rapport'];

        // Le technicien saisit son PV : la tâche Rapport le reprend.
        $deplacement->update(['pv_numbers' => ['CC1512']]);
        $this->assertSame(['CC1512'], $rapport->fresh()->pv_numbers);
        // Faute de frappe corrigée : la tâche Rapport suit (PV supprimé puis ressaisi).
        $deplacement->update(['pv_numbers' => ['CC1521']]);
        $this->assertSame(['CC1521'], $rapport->fresh()->pv_numbers);
        $deplacement->update(['pv_numbers' => []]);
        $this->assertSame([], $rapport->fresh()->pv_numbers ?? []);
        $deplacement->update(['pv_numbers' => ['CC1512']]);
        $this->assertSame(['CC1512'], $rapport->fresh()->pv_numbers);

        // Réception : les tâches labo du FOLD reçoivent leur réf. labo → reprise sur la tâche Rapport.
        foreach ($s['laboA'] as $t) {
            $t->update(['lab_reference' => '0005/CC/2026']);
        }
        $this->assertSame('0005/CC/2026', $rapport->fresh()->lab_reference);
        // Les tâches de l'autre OM labo (autre planification) n'interfèrent pas.
        $s['laboB'][0]->update(['lab_reference' => '0009/CC/2026']);
        $this->assertSame('0005/CC/2026', $rapport->fresh()->lab_reference);

        $admin = $s['admin'];
        $this->actingAs($admin, 'sanctum')->getJson('/api/rapport-bc/by-task/'.$rapport->id)
            ->assertOk()
            ->assertJsonPath('numero_pv', 'CC1512')
            ->assertJsonPath('reference_labo', '0005/CC/2026');

        // Opérations : une ligne par ordre de mission porteur ; la chaîne terrain compte 4 tâches.
        foreach ([$deplacement, ...$s['laboA']] as $t) {
            $t->update(['statut' => MissionTask::STATUT_VALIDATED]);
        }
        $rows = collect($this->getJson('/api/operations')->assertOk()->json('data'));
        $this->assertCount(3, $rows);
        $this->assertSame(1, $rows->firstWhere('chain_ordre_mission_id', $s['omC']->id)['taches_total']);
        $chain = $rows->firstWhere('chain_ordre_mission_id', $s['omT']->id);
        $this->assertSame(4, $chain['taches_total']);
        $this->assertSame(3, $chain['taches_validees']);
        $other = $rows->firstWhere('chain_ordre_mission_id', $s['omT2']->id);
        $this->assertSame(3, $other['taches_total']);
        $this->assertContains('OM-L-V9-B', array_column($other['ordres_mission'], 'numero'));
        // Jalon planifié plusieurs fois : chaque opération affiche le jalon tant que rien n'est livré.
        $this->assertEquals(190, $chain['montant_ht']);
        $this->assertSame(3, $chain['operations_jalon']);

        // Le responsable joint le rapport : PV et réf. labo repris automatiquement.
        $pdf = UploadedFile::fake()->createWithContent('rapport.pdf', "%PDF-1.4\n%%EOF");
        $rid = $this->post('/api/mission-tasks/'.$rapport->id.'/referencement', ['file' => $pdf], ['Accept' => 'application/json'])
            ->assertCreated()
            ->assertJsonPath('numero_pv', 'CC1512')
            ->assertJsonPath('reference_labo', '0005/CC/2026')
            ->json('id');

        // File « À référencer » : client, chantier, PV, réf. labo, jalon renseignés.
        $this->getJson('/api/rapport-bc?statut=referencement')->assertOk()
            ->assertJsonPath('0.client.name', 'Client V9')
            ->assertJsonPath('0.chantier.name', 'Chantier V9')
            ->assertJsonPath('0.numero_pv', 'CC1512')
            ->assertJsonPath('0.reference_labo', '0005/CC/2026')
            ->assertJsonPath('0.jalon_label', 'Contrôle de compacité');

        // Document complet (page de garde + rapport) généré à la volée.
        $this->get("/api/rapport-bc/{$rid}/final-pdf")->assertOk()->assertHeader('Content-Type', 'application/pdf');

        // Rapport référencé : le jalon de la chaîne terrain passe en « Exécuté ».
        $rapport->update(['statut' => MissionTask::STATUT_VALIDATED]);
        $rows = collect($this->getJson('/api/operations')->json('data'));
        $this->assertSame('execute', $rows->firstWhere('chain_ordre_mission_id', $s['omT']->id)['etat']);
        $this->assertSame('en_cours', $rows->firstWhere('chain_ordre_mission_id', $s['omT2']->id)['etat']);

        // BLC de la première opération : le jalon est facturé une seule fois.
        $charge = User::factory()->create(['role' => User::ROLE_LAB_TECHNICIAN, 'name' => 'Ali Benali']);
        $this->postJson("/api/rapport-bc/{$rid}/referencer", ['charge_affaires_id' => $charge->id])->assertOk();
        $key = collect($this->getJson('/api/operations')->json('data'))->firstWhere('chain_ordre_mission_id', $s['omT']->id)['key'];
        $this->postJson('/api/operations/blc', ['keys' => [$key]])->assertCreated()->assertJsonPath('lignes.0.montant_ht', 190);
        $rows = collect($this->getJson('/api/operations')->json('data'));
        $this->assertSame('cloture', $rows->firstWhere('chain_ordre_mission_id', $s['omT']->id)['etat']);
        $this->assertEquals(0, $rows->firstWhere('chain_ordre_mission_id', $s['omT2']->id)['montant_ht']);

        // Le BLC des Opérations (ligne de jalon, sans ligne de BC) peut être validé « Livré ».
        $blId = \App\Models\BonLivraison::query()->latest('id')->value('id');
        $this->postJson("/api/v1/bons-livraison/{$blId}/valider")->assertOk()->assertJsonPath('statut', 'livre');

        // Un rapport livré dans un BLC ne peut plus être supprimé (BLC et Opérations resteraient désalignés).
        $this->deleteJson("/api/rapport-bc/{$rid}")->assertStatus(422);
    }

    public function test_statuts_alignes_entre_documents(): void
    {
        $s = $this->seedV9();
        $this->actingAs($s['admin'], 'sanctum');
        $s['deplacement']->update(['pv_numbers' => ['CC1600']]);
        $this->assertSame(['CC1600'], $s['rapport']->fresh()->pv_numbers);

        // Tâche rejetée : son PV sort de la tâche Rapport ; réactivée : il revient.
        $s['deplacement']->update(['statut' => MissionTask::STATUT_REJECTED]);
        $this->assertSame([], $s['rapport']->fresh()->pv_numbers ?? []);
        $s['deplacement']->update(['statut' => MissionTask::STATUT_IN_PROGRESS]);
        $this->assertSame(['CC1600'], $s['rapport']->fresh()->pv_numbers);

        // Tâche supprimée : ligne d'OM annulée, jamais recréée à l'ouverture des listes.
        $laboTask = $s['laboB'][1];
        $this->deleteJson('/api/mission-tasks/'.$laboTask->id)->assertNoContent();
        $this->assertSame('annule', $laboTask->ordreMissionLigne->fresh()->statut);
        \App\Models\OrdreMissionLigne::syncMissingMissionTasks(['labo', 'technicien', 'ingenieur']);
        $s['omB']->fresh()->syncMissionTasksFromLignes();
        $this->assertSame(0, MissionTask::query()->where('ordre_mission_ligne_id', $laboTask->ordre_mission_ligne_id)->count());

        // BC annulé : OM annulés, tâches non validées rejetées, plus aucune opération ; une tâche ne réactive pas l'OM.
        $this->putJson('/api/v1/bons-commande/'.$s['bc']->id, ['statut' => 'annule'])->assertOk();
        $this->assertSame(OrdreMission::STATUT_ANNULE, $s['omT']->fresh()->statut);
        $this->assertSame(MissionTask::STATUT_REJECTED, $s['laboA'][0]->fresh()->statut);
        $this->assertCount(0, $this->getJson('/api/operations')->json('data'));
        app(\App\Services\MissionTaskStatusService::class)->syncOrdreMissionStatus($s['omT']->fresh());
        $this->assertSame(OrdreMission::STATUT_ANNULE, $s['omT']->fresh()->statut);
    }

    /** @return array<string, mixed> */
    private function seedV9(): array
    {
        $admin = User::factory()->create(['role' => User::ROLE_LAB_ADMIN]);
        $centre = LabCentreGroup::query()->firstOrCreate(['code' => 'MO'], ['name' => 'Mohammedia', 'sort_order' => 1, 'active' => true]);
        $client = Client::query()->create(['name' => 'Client V9', 'phone' => '+212600000009']);
        $site = Site::query()->create(['client_id' => $client->id, 'name' => 'Chantier V9']);
        $dossier = Dossier::query()->create([
            'reference' => 'DOS-V9', 'titre' => 'Dossier V9', 'client_id' => $client->id,
            'site_id' => $site->id, 'statut' => Dossier::STATUT_BROUILLON, 'date_debut' => '2026-12-01', 'created_by' => $admin->id,
        ]);
        $family = FamilleArticle::query()->create(['code' => 'TST-V9', 'libelle' => 'V9', 'ordre' => 1, 'actif' => true]);
        $mk = fn (string $code, string $libelle, string $kind = Article::KIND_PRODUCT, array $extra = []) => Article::query()->create(array_merge([
            'ref_famille_article_id' => $family->id, 'code' => $code, 'libelle' => $libelle,
            'kind' => $kind, 'prix_unitaire_ht' => 0, 'tva_rate' => 20, 'actif' => true,
        ], $extra));
        $depl = $mk('V9-DEP', 'Déplacement de technicien pour contrôle de compacité');
        $rapportArt = $mk('V9-RAP', 'Rapport de contrôle de compacité');
        $densite = $mk('V9-DEN', 'Mesure de la densité au densitomètre');
        $teneur = $mk('V9-TEN', 'Mesure de la teneur en eau');
        $jalon = $mk('V9-CC', 'Contrôle de compacité', 'jalon', ['groupe_code' => 'CC', 'groupe_libelle' => 'Compacité']);

        $quote = Quote::query()->create([
            'number' => 'Q-V9', 'client_id' => $client->id, 'site_id' => $site->id, 'dossier_id' => $dossier->id,
            'quote_date' => '2026-12-01', 'amount_ht' => 190, 'amount_ttc' => 228, 'tva_rate' => 20,
            'status' => Quote::STATUS_SIGNED,
            'meta' => ['devis_jalons' => [[
                'id' => 'cc', 'libelle' => 'Contrôle de compacité', 's2g_code' => 'CC', 'quantity' => 1, 'unite' => 'F',
                'montant_ht' => 190, 'ref_article_id' => $jalon->id,
                'product_ref_article_ids' => [$depl->id, $rapportArt->id, $densite->id, $teneur->id],
            ]]],
        ]);
        $bc = BonCommande::query()->create([
            'numero' => 'BC-V9', 'quote_id' => $quote->id, 'dossier_id' => $dossier->id, 'client_id' => $client->id,
            'lab_centre_group_id' => $centre->id, 'statut' => BonCommande::STATUT_CONFIRME, 'date_commande' => '2026-12-01',
            'montant_ht' => 190, 'montant_ttc' => 228, 'tva_rate' => 20, 'created_by' => $admin->id,
        ]);
        $bcl = [];
        foreach ([$depl, $rapportArt, $densite, $teneur] as $i => $a) {
            $bcl[$a->id] = BonCommandeLigne::query()->create([
                'bon_commande_id' => $bc->id, 'ref_article_id' => $a->id, 'libelle' => $a->libelle,
                'quantite' => 1, 'prix_unitaire_ht' => 0, 'tva_rate' => 20, 'montant_ht' => 0, 'ordre' => $i,
            ]);
        }
        $om = function (string $numero, string $type) use ($bc, $dossier, $client, $site, $centre, $admin) {
            return OrdreMission::query()->create([
                'numero' => $numero, 'bon_commande_id' => $bc->id, 'dossier_id' => $dossier->id, 'client_id' => $client->id,
                'site_id' => $site->id, 'lab_centre_group_id' => $centre->id, 'type' => $type,
                'statut' => OrdreMission::STATUT_PLANIFIE, 'created_by' => $admin->id,
            ]);
        };
        $task = function (OrdreMission $om, Article $a, int $i) use ($bcl) {
            return OrdreMissionLigne::query()->create([
                'ordre_mission_id' => $om->id, 'bon_commande_ligne_id' => $bcl[$a->id]->id, 'ref_article_id' => $a->id,
                'libelle' => $a->libelle, 'quantite' => 1, 'date_prevue' => '2026-12-15', 'ordre' => $i,
            ])->ensureTaskExists();
        };

        $omT = $om('OM-T-V9', OrdreMission::TYPE_TECHNICIEN);
        $deplacement = $task($omT, $depl, 0);
        $rapport = $task($omT, $rapportArt, 1);
        $omA = $om('OM-L-V9-A', OrdreMission::TYPE_LABO);
        $laboA = [$task($omA, $densite, 0), $task($omA, $teneur, 1)];
        $omB = $om('OM-L-V9-B', OrdreMission::TYPE_LABO);
        $laboB = [$task($omB, $densite, 0), $task($omB, $teneur, 1)];

        // FOLD de la mission terrain, traité par les tâches de l'OM labo A.
        $c = Client::query()->create(['name' => 'Placeholder']);
        $order = Order::query()->create(['reference' => 'ORD-V9', 'client_id' => $c->id, 'status' => 'draft', 'order_date' => '2026-12-01']);
        $itemId = OrderItem::query()->create(['order_id' => $order->id, 'test_type_id' => TestType::query()->create(['name' => 'TT'])->id, 'quantity' => 1])->id;
        $sample = Sample::query()->create([
            'order_item_id' => $itemId, 'reference' => 'REF-V9', 'task_id' => $deplacement->id,
            'bon_commande_ligne_id' => $bcl[$depl->id]->id, 'sample_type' => 'sol',
            'status' => Sample::STATUS_RECEPTIONNE, 'received_at' => '2026-12-15',
        ]);
        foreach ($laboA as $t) {
            $t->samples()->attach($sample->id, ['forced' => false]);
        }

        // Seconde planification du même jalon : autre mission terrain, FOLD traité par l'OM labo B.
        $omT2 = $om('OM-T-V9-2', OrdreMission::TYPE_TECHNICIEN);
        $deplacement2 = $task($omT2, $depl, 0);
        $sample2 = Sample::query()->create([
            'order_item_id' => $itemId, 'reference' => 'REF-V9-2', 'task_id' => $deplacement2->id,
            'bon_commande_ligne_id' => $bcl[$depl->id]->id, 'sample_type' => 'sol',
            'status' => Sample::STATUS_RECEPTIONNE, 'received_at' => '2026-12-15',
        ]);
        foreach ($laboB as $t) {
            $t->samples()->attach($sample2->id, ['forced' => false]);
        }

        // OM labo sans FOLD relié (cas OM-L-2026-0066) : opération à part, jamais fondue dans la mission terrain.
        $omC = $om('OM-L-V9-C', OrdreMission::TYPE_LABO);
        $task($omC, $densite, 0);

        return compact('admin', 'bc', 'omT', 'omT2', 'omA', 'omB', 'omC', 'deplacement', 'rapport', 'laboA', 'laboB');
    }
}
