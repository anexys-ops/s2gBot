<?php

namespace Tests\Feature;

use App\Models\BonCommande;
use App\Models\BonCommandeLigne;
use App\Models\BonLivraison;
use App\Models\Client;
use App\Models\Dossier;
use App\Models\LabCentreGroup;
use App\Models\Quote;
use App\Models\RapportBC;
use App\Models\Site;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** Module Facturation lot 1 : fenêtre Rapports et attachement multi-devis. */
class AttachementFacturationTest extends TestCase
{
    use RefreshDatabase;

    public function test_attachement_multi_devis_avec_references_par_jalon(): void
    {
        $s = $this->seedData();
        $this->actingAs($s['admin'], 'sanctum');

        $this->getJson('/api/facturation/rapports?onglet=non_factures')
            ->assertOk()
            ->assertJsonPath('counts.non_factures', 4)
            ->assertJsonPath('counts.factures', 0)
            ->assertJsonCount(4, 'data');

        $prep = $this->getJson('/api/attachements/preparer?'.http_build_query(['quote_ids' => [$s['q1']->id, $s['q2']->id]]))
            ->assertOk()
            ->assertJsonPath('client.name', 'Client facturation')
            ->assertJsonPath('chantier.name', 'Chantier facturation')
            ->assertJsonCount(2, 'devis')
            ->assertJsonCount(2, 'bons_commande')
            ->json();

        $j1 = collect($prep['jalons'])->firstWhere('jalon_key', 'j:j-1');
        $this->assertSame($s['bc1']->id, $j1['bon_commande_id']);
        $this->assertCount(3, $j1['rapports']);
        $this->assertEquals(500.0, $j1['prix_unitaire_ht']);
        $brouillon = collect($j1['rapports'])->firstWhere('id', $s['r_brouillon']->id);
        $this->assertFalse($brouillon['selectable']);

        $j2 = collect($prep['jalons'])->firstWhere('bon_commande_id', $s['bc2']->id);
        $this->assertSame('j:j-9', $j2['jalon_key']);

        $res = $this->postJson('/api/attachements', [
            'quote_ids' => [$s['q1']->id, $s['q2']->id],
            'jalons' => [
                ['bon_commande_id' => $s['bc1']->id, 'jalon_key' => 'j:j-1', 'rapport_ids' => [$s['r1']->id, $s['r2']->id]],
                ['bon_commande_id' => $s['bc2']->id, 'jalon_key' => 'j:j-9', 'rapport_ids' => [$s['r3']->id]],
            ],
        ])->assertCreated()->assertJsonCount(3, 'lignes');

        $bl = BonLivraison::query()->with('lignes')->findOrFail($res->json('id'));
        $this->assertSame([$s['bc1']->id, $s['bc1']->id, $s['bc2']->id], $bl->lignes->sortBy('id')->pluck('bon_commande_id')->all());
        $this->assertEquals(2.0, (float) $bl->lignes->where('jalon_key', 'j:j-1')->sum('quantite_livree'));
        $this->assertEquals(1000.0, (float) $bl->lignes->where('jalon_key', 'j:j-1')->sum('montant_ht'));
        $this->assertSame('REF-1', $bl->lignes->firstWhere('rapport_bc_id', $s['r1']->id)->reference);

        $this->getJson('/api/facturation/rapports?onglet=factures')
            ->assertJsonPath('counts.factures', 3)
            ->assertJsonPath('counts.non_factures', 1)
            ->assertJsonPath('data.0.attachements.0.numero', $bl->numero);

        // Un rapport ne peut entrer que dans un seul attachement.
        $this->postJson('/api/attachements', [
            'quote_ids' => [$s['q1']->id],
            'jalons' => [['bon_commande_id' => $s['bc1']->id, 'jalon_key' => 'j:j-1', 'rapport_ids' => [$s['r1']->id]]],
        ])->assertStatus(422);
        // Rapport non validé : refusé.
        $this->postJson('/api/attachements', [
            'quote_ids' => [$s['q1']->id],
            'jalons' => [['bon_commande_id' => $s['bc1']->id, 'jalon_key' => 'j:j-1', 'rapport_ids' => [$s['r_brouillon']->id]]],
        ])->assertStatus(422);

        // L'opération du jalon du 2e devis est bien vue comme livrée (ligne portant son propre BC).
        $prep2 = $this->getJson('/api/attachements/preparer?'.http_build_query(['quote_ids' => [$s['q2']->id]]))->json();
        $this->assertFalse(collect($prep2['jalons'][0]['rapports'])->firstWhere('id', $s['r3']->id)['selectable']);
    }

    public function test_devis_de_clients_ou_chantiers_differents_refuses(): void
    {
        $s = $this->seedData();
        $other = Client::query()->create(['name' => 'Autre client', 'phone' => '+212600000099']);
        $q3 = Quote::query()->create([
            'number' => 'Q-FACT-3', 'client_id' => $other->id, 'quote_date' => '2026-12-01',
            'amount_ht' => 100, 'amount_ttc' => 120, 'tva_rate' => 20, 'status' => Quote::STATUS_SIGNED,
        ]);
        $site2 = Site::query()->create(['client_id' => $s['client']->id, 'name' => 'Autre chantier']);
        $q4 = Quote::query()->create([
            'number' => 'Q-FACT-4', 'client_id' => $s['client']->id, 'site_id' => $site2->id, 'quote_date' => '2026-12-01',
            'amount_ht' => 100, 'amount_ttc' => 120, 'tva_rate' => 20, 'status' => Quote::STATUS_SIGNED,
        ]);

        $this->actingAs($s['admin'], 'sanctum');
        $this->getJson('/api/attachements/preparer?'.http_build_query(['quote_ids' => [$s['q1']->id, $q3->id]]))
            ->assertStatus(422)->assertJsonPath('message', 'Les devis sélectionnés doivent appartenir au même client.');
        $this->getJson('/api/attachements/preparer?'.http_build_query(['quote_ids' => [$s['q1']->id, $q4->id]]))
            ->assertStatus(422)->assertJsonPath('message', 'Les devis sélectionnés doivent concerner le même chantier.');

        $tech = User::factory()->create(['role' => User::ROLE_LAB_TECHNICIAN]);
        $this->actingAs($tech, 'sanctum')
            ->getJson('/api/attachements/preparer?'.http_build_query(['quote_ids' => [$s['q1']->id]]))
            ->assertForbidden();
    }

    public function test_suivi_attachement_statuts_agent_modification_historique(): void
    {
        $s = $this->seedData();
        $this->actingAs($s['admin'], 'sanctum');
        $id = $this->postJson('/api/attachements', [
            'quote_ids' => [$s['q1']->id, $s['q2']->id],
            'jalons' => [
                ['bon_commande_id' => $s['bc1']->id, 'jalon_key' => 'j:j-1', 'rapport_ids' => [$s['r1']->id]],
                ['bon_commande_id' => $s['bc2']->id, 'jalon_key' => 'j:j-9', 'rapport_ids' => [$s['r3']->id]],
            ],
        ])->assertCreated()->json('id');

        // Liste et simulation : HT 500 + 800, TVA 20 %.
        $this->getJson('/api/attachements')->assertOk()
            ->assertJsonPath('data.0.statut', 'en_cours')
            ->assertJsonPath('data.0.montant_ht', 1300)
            ->assertJsonPath('data.0.montant_tva', 260)
            ->assertJsonPath('data.0.montant_ttc', 1560)
            ->assertJsonPath('data.0.references', ['REF-1', 'REF-4'])
            ->assertJsonCount(2, 'data.0.bons_commande');
        $fiche = $this->getJson("/api/attachements/{$id}")->assertOk()->json();
        $this->assertCount(2, $fiche['jalons']);
        $this->assertSame('creation', $fiche['historique'][0]['action']);
        $this->assertSame(['envoye'], $fiche['droits']['transitions']);

        // Agent : ne voit pas l'attachement tant qu'il n'est pas affecté.
        $agent = User::factory()->create(['role' => User::ROLE_LAB_TECHNICIAN]);
        $this->actingAs($agent, 'sanctum');
        $this->getJson('/api/attachements')->assertOk()->assertJsonCount(0, 'data');
        $this->getJson("/api/attachements/{$id}")->assertForbidden();
        $this->putJson("/api/attachements/{$id}", ['agent_id' => $agent->id])->assertForbidden();

        $this->actingAs($s['admin'], 'sanctum');
        $this->putJson("/api/attachements/{$id}", ['agent_id' => $agent->id, 'commentaire' => 'Affectation'])
            ->assertOk()->assertJsonPath('agent.id', $agent->id);

        // Agent affecté : voit, modifie les références, ne peut pas réaffecter.
        $this->actingAs($agent, 'sanctum');
        $this->getJson('/api/attachements')->assertJsonCount(1, 'data');
        $this->putJson("/api/attachements/{$id}", ['agent_id' => $s['admin']->id])->assertStatus(422);
        $edition = $this->getJson("/api/attachements/{$id}/edition")->assertOk()->json();
        $j1 = collect($edition['jalons'])->firstWhere('jalon_key', 'j:j-1');
        $own = collect($j1['rapports'])->firstWhere('id', $s['r1']->id);
        $this->assertTrue($own['selected']);
        $this->assertTrue($own['selectable']);

        $res = $this->putJson("/api/attachements/{$id}/references", [
            'commentaire' => 'Ajout REF-2, retrait REF-4',
            'jalons' => [
                ['bon_commande_id' => $s['bc1']->id, 'jalon_key' => 'j:j-1', 'rapport_ids' => [$s['r1']->id, $s['r2']->id]],
                ['bon_commande_id' => $s['bc2']->id, 'jalon_key' => 'j:j-9', 'rapport_ids' => []],
            ],
        ])->assertOk()->json();
        $this->assertSame(1000.0, (float) $res['montant_ht']);
        $this->assertSame(['REF-1', 'REF-2'], $res['references']);
        $this->assertEquals(2.0, (float) $res['jalons'][0]['quantite']);
        $this->assertSame('references', $res['historique'][0]['action']);
        $this->assertStringContainsString('REF-4', $res['historique'][0]['description']);
        $this->assertSame('Ajout REF-2, retrait REF-4', $res['historique'][0]['commentaire']);

        // REF-4 redevient non facturé.
        $this->actingAs($s['admin'], 'sanctum');
        $this->getJson('/api/facturation/rapports')->assertJsonPath('counts.factures', 2);

        // Statuts : l'agent avance, ne peut ni clôturer ni revenir en arrière.
        $this->actingAs($agent, 'sanctum');
        $this->postJson("/api/attachements/{$id}/statut", ['statut' => 'valide'])->assertStatus(422);
        $this->postJson("/api/attachements/{$id}/statut", ['statut' => 'envoye', 'commentaire' => 'Envoyé au client'])
            ->assertOk()->assertJsonPath('statut', 'envoye')->assertJsonPath('historique.0.commentaire', 'Envoyé au client');
        // Plus modifiable une fois envoyé.
        $this->putJson("/api/attachements/{$id}/references", ['jalons' => []])->assertStatus(422);
        $this->postJson("/api/attachements/{$id}/statut", ['statut' => 'en_cours'])->assertStatus(422);
        $this->postJson("/api/attachements/{$id}/statut", ['statut' => 'valide'])->assertOk();
        $this->postJson("/api/attachements/{$id}/statut", ['statut' => 'cloture'])->assertStatus(422);

        $this->actingAs($s['admin'], 'sanctum');
        $this->postJson("/api/attachements/{$id}/statut", ['statut' => 'envoye', 'commentaire' => 'Correction'])->assertOk();
        $this->getJson('/api/attachements?statut=envoye')->assertJsonCount(1, 'data');
        $this->getJson('/api/attachements?statut=valide')->assertJsonCount(0, 'data');
    }

    public function test_transformer_plusieurs_attachements_en_facture(): void
    {
        $s = $this->seedData();
        $this->actingAs($s['admin'], 'sanctum');
        $create = fn (array $jalons) => $this->postJson('/api/attachements', ['quote_ids' => [$s['q1']->id, $s['q2']->id], 'jalons' => $jalons])
            ->assertCreated()->json('id');
        $a1 = $create([
            ['bon_commande_id' => $s['bc1']->id, 'jalon_key' => 'j:j-1', 'rapport_ids' => [$s['r1']->id]],
            ['bon_commande_id' => $s['bc2']->id, 'jalon_key' => 'j:j-9', 'rapport_ids' => [$s['r3']->id]],
        ]);
        $a2 = $create([['bon_commande_id' => $s['bc1']->id, 'jalon_key' => 'j:j-1', 'rapport_ids' => [$s['r2']->id]]]);
        $ids = ['ids' => [$a1, $a2]];

        // Statuts différents puis non validés : refusés.
        $this->postJson("/api/attachements/{$a1}/statut", ['statut' => 'envoye'])->assertOk();
        $this->getJson('/api/attachements/facture/preparer?'.http_build_query($ids))
            ->assertStatus(422)->assertJsonPath('message', 'Les attachements sélectionnés doivent avoir le même statut.');
        $this->postJson("/api/attachements/{$a2}/statut", ['statut' => 'envoye'])->assertOk();
        $this->getJson('/api/attachements/facture/preparer?'.http_build_query($ids))->assertStatus(422);
        foreach ([$a1, $a2] as $id) {
            $this->postJson("/api/attachements/{$id}/statut", ['statut' => 'valide'])->assertOk();
        }

        // Aperçu : le jalon « Contrôle de compacité » des deux attachements est regroupé (2 × 500).
        $prev = $this->getJson('/api/attachements/facture/preparer?'.http_build_query($ids))->assertOk()->json();
        $this->assertCount(2, $prev['lignes']);
        $compacite = collect($prev['lignes'])->firstWhere('label', 'Contrôle de compacité');
        $this->assertEquals(2.0, (float) $compacite['quantite']);
        $this->assertEquals(1000.0, (float) $compacite['montant_ht']);
        $this->assertCount(2, $compacite['attachements']);
        $this->assertSame(['REF-1', 'REF-2'], $compacite['references']);
        $this->assertEquals(1800.0, (float) $prev['montant_ht']);
        $this->assertEquals(2160.0, (float) $prev['montant_ttc']);

        $inv = $this->postJson('/api/attachements/facture', $ids + ['commentaire' => 'Facture décembre'])->assertCreated()->json();
        $this->assertEquals(1800.0, $inv['amount_ht']);
        $invoice = \App\Models\Invoice::query()->with('invoiceLines', 'attachements')->findOrFail($inv['id']);
        $this->assertCount(2, $invoice->invoiceLines);
        $this->assertCount(2, $invoice->attachements);
        $this->assertSame('attachements', $invoice->meta['source']);
        $line = $invoice->invoiceLines->first(fn ($l) => str_starts_with($l->description, 'Contrôle de compacité'));
        $this->assertEquals(2.0, (float) $line->quantity);
        $this->assertEquals(500.0, (float) $line->unit_price);

        // Attachements clôturés, historisés, et non refacturables.
        $fiche = $this->getJson("/api/attachements/{$a1}")->assertJsonPath('statut', 'cloture')->json();
        $this->assertSame('facturation', $fiche['historique'][0]['action']);
        $this->assertSame('Facture décembre', $fiche['historique'][0]['commentaire']);
        $this->assertSame($invoice->number, $fiche['factures'][0]['number']);
        $this->postJson('/api/attachements/facture', ['ids' => [$a1]])->assertStatus(422);
        // Le BC facturé par attachement ne peut plus être facturé directement.
        $this->postJson('/api/invoices/from-bons-commande', ['bon_commande_ids' => [$s['bc1']->id]])->assertStatus(422);
        // Rapports : la facture apparaît sur les références.
        $row = collect($this->getJson('/api/facturation/rapports?onglet=factures')->json('data'))->firstWhere('id', $s['r1']->id);
        $this->assertSame($invoice->number, $row['factures'][0]['number']);

        // Suppression de la facture : retour à « Validé », de nouveau facturables.
        $this->deleteJson("/api/invoices/{$invoice->id}")->assertNoContent();
        $this->getJson("/api/attachements/{$a1}")->assertJsonPath('statut', 'valide')->assertJsonPath('factures', []);
        $this->getJson('/api/attachements/facture/preparer?'.http_build_query($ids))->assertOk();
    }

    private function seedData(): array
    {
        $admin = User::factory()->create(['role' => User::ROLE_LAB_ADMIN]);
        $centre = LabCentreGroup::query()->firstOrCreate(['code' => 'MO'], ['name' => 'Mohammedia', 'sort_order' => 1, 'active' => true]);
        $client = Client::query()->create(['name' => 'Client facturation', 'phone' => '+212600000003']);
        $site = Site::query()->create(['client_id' => $client->id, 'name' => 'Chantier facturation']);
        $dossier = Dossier::query()->create([
            'reference' => 'DOS-FACT', 'titre' => 'Dossier facturation', 'client_id' => $client->id,
            'site_id' => $site->id, 'statut' => Dossier::STATUT_BROUILLON, 'date_debut' => '2026-12-01', 'created_by' => $admin->id,
        ]);

        $makeQuote = function (string $number, string $jalonId, string $label, float $qty, float $ht) use ($client, $site, $dossier) {
            return Quote::query()->create([
                'number' => $number, 'client_id' => $client->id, 'site_id' => $site->id, 'dossier_id' => $dossier->id,
                'quote_date' => '2026-12-01', 'amount_ht' => $ht, 'amount_ttc' => $ht * 1.2, 'tva_rate' => 20,
                'status' => Quote::STATUS_SIGNED,
                'meta' => ['devis_jalons' => [[
                    'id' => $jalonId, 'libelle' => $label, 'quantity' => $qty, 'unite' => 'U', 'montant_ht' => $ht,
                ]]],
            ]);
        };
        $makeBc = function (Quote $quote, string $numero, float $ht) use ($client, $dossier, $centre, $admin) {
            $bc = BonCommande::query()->create([
                'numero' => $numero, 'quote_id' => $quote->id, 'dossier_id' => $dossier->id, 'client_id' => $client->id,
                'lab_centre_group_id' => $centre->id, 'statut' => BonCommande::STATUT_CONFIRME, 'date_commande' => '2026-12-01',
                'montant_ht' => $ht, 'montant_ttc' => $ht * 1.2, 'tva_rate' => 20, 'created_by' => $admin->id,
            ]);
            BonCommandeLigne::query()->create([
                'bon_commande_id' => $bc->id, 'libelle' => 'Prestation', 'quantite' => 1,
                'prix_unitaire_ht' => $ht, 'tva_rate' => 20, 'montant_ht' => $ht, 'ordre' => 0,
            ]);

            return $bc;
        };
        $makeRapport = function (BonCommande $bc, string $numero, string $jalonKey, string $statut, ?string $ref) use ($admin) {
            return RapportBC::query()->create([
                'numero' => $numero, 'titre' => 'Rapport '.$numero, 'statut' => $statut, 'bon_commande_id' => $bc->id,
                'jalon_key' => $jalonKey, 'jalon_label' => 'Jalon', 'reference_rapport' => $ref, 'created_by' => $admin->id,
            ]);
        };

        $q1 = $makeQuote('Q-FACT-1', 'j-1', 'Contrôle de compacité', 4, 2000);
        $q2 = $makeQuote('Q-FACT-2', 'j-9', 'Identification', 1, 800);
        $bc1 = $makeBc($q1, 'BC-FACT-1', 2000);
        $bc2 = $makeBc($q2, 'BC-FACT-2', 800);

        return [
            'admin' => $admin, 'client' => $client, 'q1' => $q1, 'q2' => $q2, 'bc1' => $bc1, 'bc2' => $bc2,
            'r1' => $makeRapport($bc1, 'RAP-T-1', 'j:j-1', RapportBC::STATUT_VALIDE, 'REF-1'),
            'r2' => $makeRapport($bc1, 'RAP-T-2', 'j:j-1', RapportBC::STATUT_VALIDE, 'REF-2'),
            'r_brouillon' => $makeRapport($bc1, 'RAP-T-3', 'j:j-1', RapportBC::STATUT_BROUILLON, null),
            'r3' => $makeRapport($bc2, 'RAP-T-4', 'j:j-9', RapportBC::STATUT_VALIDE, 'REF-4'),
        ];
    }
}
