<?php

namespace Tests\Feature;

use App\Models\BonCommande;
use App\Models\Client;
use App\Models\CommercialOffering;
use App\Models\Dossier;
use App\Models\Quote;
use App\Models\QuoteLine;
use App\Models\Site;
use App\Models\StockMovement;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class StockMovementTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        // Création BLC depuis un BC désactivée en production (remarques V8) : activée pour ces scénarios.
        config(['app.bl_from_bc_enabled' => true]);
    }

    public function test_validating_bl_decrements_tracked_product_stock_once(): void
    {
        $client = Client::query()->create(['name' => 'Stock Co']);
        $site = Site::query()->create(['client_id' => $client->id, 'name' => 'Site S']);
        $lab = User::factory()->create(['role' => User::ROLE_LAB_ADMIN, 'client_id' => null, 'site_id' => null]);
        $dossier = Dossier::query()->create([
            'reference' => 'DOS-2099-0100', 'titre' => 'D', 'client_id' => $client->id, 'site_id' => $site->id,
            'statut' => Dossier::STATUT_BROUILLON, 'date_debut' => '2026-01-01', 'created_by' => $lab->id,
        ]);
        $product = CommercialOffering::query()->create([
            'name' => 'Éprouvettes', 'kind' => CommercialOffering::KIND_PRODUCT, 'unit' => 'lot',
            'track_stock' => true, 'stock_quantity' => 10, 'active' => true,
        ]);
        $q = Quote::query()->create([
            'number' => 'Q-S1', 'client_id' => $client->id, 'site_id' => $site->id, 'dossier_id' => $dossier->id,
            'quote_date' => '2026-02-01', 'amount_ht' => 30, 'amount_ttc' => 36, 'tva_rate' => 20, 'status' => Quote::STATUS_SIGNED,
        ]);
        QuoteLine::query()->create([
            'quote_id' => $q->id, 'commercial_offering_id' => $product->id, 'description' => 'Éprouvettes',
            'quantity' => 3, 'unit_price' => 10, 'tva_rate' => 20, 'total' => 30,
        ]);

        $bcId = $this->actingAs($lab, 'sanctum')->postJson("/api/v1/devis/{$q->id}/transformer-bc")->assertCreated()->json('id');
        $this->assertSame($product->id, (int) BonCommande::query()->find($bcId)->lignes()->first()->commercial_offering_id);
        $this->actingAs($lab, 'sanctum')->postJson("/api/v1/bons-commande/{$bcId}/confirmer")->assertOk();
        $blId = $this->actingAs($lab, 'sanctum')->postJson("/api/v1/bons-commande/{$bcId}/transformer-bl")->assertCreated()->json('id');

        $ligneId = \App\Models\BonLivraisonLigne::query()->where('bon_livraison_id', $blId)->value('id');
        $this->actingAs($lab, 'sanctum')->putJson("/api/v1/bons-livraison/{$blId}", ['lignes' => [['id' => $ligneId, 'quantite_livree' => 3]]])->assertOk();
        $this->actingAs($lab, 'sanctum')->postJson("/api/v1/bons-livraison/{$blId}/valider")->assertOk();
        // Revalider ou repasser en brouillon ne doit pas toucher au stock une seconde fois.
        $this->actingAs($lab, 'sanctum')->putJson("/api/v1/bons-livraison/{$blId}", ['statut' => 'brouillon'])->assertStatus(422);
        $this->assertEquals(7.0, (float) $product->fresh()->stock_quantity);
        $this->assertSame(1, StockMovement::query()->where('kind', StockMovement::KIND_SORTIE_BL)->count());

        // Inventaire manuel : le stock compté devient le stock.
        $this->actingAs($lab, 'sanctum')->postJson("/api/commercial-offerings/{$product->id}/stock-movements", ['kind' => 'ajustement', 'quantity' => 12])
            ->assertCreated();
        $this->assertEquals(12.0, (float) $product->fresh()->stock_quantity);
        $this->actingAs($lab, 'sanctum')->getJson("/api/commercial-offerings/{$product->id}/stock-movements")->assertOk()->assertJsonCount(2);
    }
}
