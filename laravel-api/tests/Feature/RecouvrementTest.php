<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\Invoice;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** Facturation / Recouvrement / Règlement : suivi, affectation des chargés, règlement réparti sur plusieurs factures. */
class RecouvrementTest extends TestCase
{
    use RefreshDatabase;

    private function facture(Client $client, string $numero, float $ttc, string $status = Invoice::STATUS_DRAFT): Invoice
    {
        return Invoice::query()->create(['number' => $numero, 'client_id' => $client->id, 'invoice_date' => '2026-12-01', 'due_date' => '2026-12-31',
            'amount_ht' => round($ttc / 1.2, 2), 'amount_ttc' => $ttc, 'tva_rate' => 20, 'status' => $status]);
    }

    public function test_suivi_puis_recouvrement_par_charge(): void
    {
        $admin = User::factory()->create(['role' => User::ROLE_LAB_ADMIN]);
        $charge = User::factory()->create(['role' => User::ROLE_LAB_TECHNICIAN]);
        $autre = User::factory()->create(['role' => User::ROLE_LAB_TECHNICIAN]);
        $client = Client::query()->create(['name' => 'ACCIONA', 'phone' => '+212600000010']);
        $f = $this->facture($client, 'FC0100', 20000);
        $this->actingAs($admin, 'sanctum');

        $this->getJson('/api/facturation/suivi/factures')->assertOk()->assertJsonPath('data.0.suivi', 'initiee')->assertJsonPath('data.0.reglement', 'non_regle')
            ->assertJsonPath('data.0.tva', 3333.33);
        // Tant qu'elle n'est pas envoyée, la facture n'est pas au recouvrement.
        $this->putJson("/api/facturation/suivi/factures/{$f->id}", ['suivi' => 'validee', 'rib' => 'BMCE 011 780', 'transmis_par' => 'Coursier'])->assertOk()->assertJsonPath('suivi', 'validee');
        $this->getJson('/api/recouvrement/factures')->assertOk()->assertJsonCount(0, 'data');
        // Envoyée : transfert automatique, une seule ligne.
        $this->putJson("/api/facturation/suivi/factures/{$f->id}", ['suivi' => 'envoyee', 'date_envoi' => '2026-12-10'])->assertOk()->assertJsonPath('date_envoi', '2026-12-10');
        $this->putJson("/api/facturation/suivi/factures/{$f->id}", ['suivi' => 'accuse', 'date_accuse' => '2026-12-12'])->assertOk()->assertJsonPath('suivi', 'accuse')->assertJsonPath('date_envoi', '2026-12-10');
        $this->getJson('/api/recouvrement/factures')->assertOk()->assertJsonCount(1, 'data');

        // Le responsable affecte ; chaque chargé ne voit que ses factures.
        $this->postJson('/api/recouvrement/affectation', ['ids' => [$f->id], 'charge_recouvrement_id' => $charge->id])->assertOk();
        $this->actingAs($charge, 'sanctum');
        $this->getJson('/api/recouvrement/factures')->assertOk()->assertJsonCount(1, 'data');
        $this->postJson('/api/recouvrement/affectation', ['ids' => [$f->id], 'charge_recouvrement_id' => $autre->id])->assertStatus(422);
        $this->actingAs($autre, 'sanctum');
        $this->getJson('/api/recouvrement/factures')->assertOk()->assertJsonCount(0, 'data');
        // Un client du portail n'y accède pas.
        $this->actingAs(User::factory()->create(['role' => User::ROLE_CLIENT, 'client_id' => $client->id]), 'sanctum');
        $this->getJson('/api/recouvrement/factures')->assertForbidden();
    }

    public function test_reglement_reparti_sur_trois_factures(): void
    {
        $admin = User::factory()->create(['role' => User::ROLE_LAB_ADMIN]);
        $client = Client::query()->create(['name' => 'ACCIONA', 'phone' => '+212600000010']);
        $tiers = Client::query()->create(['name' => 'Autre', 'phone' => '+212600000011']);
        $a = $this->facture($client, 'FC0100', 20000, Invoice::STATUS_SENT);
        $b = $this->facture($client, 'FC0434', 10000, Invoice::STATUS_SENT);
        $c = $this->facture($client, 'FC0987', 30000, Invoice::STATUS_SENT);
        $etrangere = $this->facture($tiers, 'FC0001', 5000, Invoice::STATUS_SENT);
        $this->actingAs($admin, 'sanctum');
        $this->postJson('/api/recouvrement/listes', ['type' => 'banque', 'libelle' => 'BMCE'])->assertCreated();
        $this->postJson('/api/recouvrement/listes', ['type' => 'banque', 'libelle' => 'BMCE'])->assertStatus(422);
        $this->getJson('/api/facturation/suivi/options')->assertOk()->assertJsonPath('banques.0', 'BMCE')->assertJsonCount(5, 'modes');

        $this->getJson('/api/reglements-clients/a-regler?client_id='.$client->id)->assertOk()->assertJsonCount(3, 'data');
        $base = ['client_id' => $client->id, 'date_reglement' => '2026-12-20', 'date_echeance' => '2027-01-20', 'reference' => 'CHQ 778899', 'mode' => 'cheque', 'banque' => 'BMCE', 'montant' => 50000];
        $lignes = fn (float $x, float $y, float $z) => [['invoice_id' => $a->id, 'montant' => $x], ['invoice_id' => $b->id, 'montant' => $y], ['invoice_id' => $c->id, 'montant' => $z]];
        // Contrôles : total = montant, pas plus que le reste, factures du même client.
        $this->postJson('/api/reglements-clients', $base + ['affectations' => $lignes(20000, 10000, 10000)])->assertStatus(422);
        $this->postJson('/api/reglements-clients', $base + ['affectations' => $lignes(25000, 10000, 15000)])->assertStatus(422)->assertJsonPath('message', fn ($m) => str_contains($m, 'FC0100'));
        $this->postJson('/api/reglements-clients', $base + ['affectations' => [['invoice_id' => $etrangere->id, 'montant' => 50000]]])->assertStatus(422);
        $this->assertDatabaseCount('encaissements', 0);

        // L'exemple du cahier des charges : chèque de 50 000 réparti 20 000 / 10 000 / 20 000.
        $this->postJson('/api/reglements-clients', $base + ['affectations' => $lignes(20000, 10000, 20000)])->assertCreated();
        $factures = collect($this->getJson('/api/facturation/suivi/factures?client_id='.$client->id)->assertOk()->json('data'))->keyBy('numero');
        $this->assertSame(['regle', 0.0], [$factures['FC0100']['reglement'], (float) $factures['FC0100']['reste']]);
        $this->assertSame(['regle', 0.0], [$factures['FC0434']['reglement'], (float) $factures['FC0434']['reste']]);
        $this->assertSame(['partiel', 20000.0, 10000.0], [$factures['FC0987']['reglement'], (float) $factures['FC0987']['montant_regle'], (float) $factures['FC0987']['reste']]);
        $this->assertSame(Invoice::STATUS_PAID, $a->fresh()->status);
        $this->assertSame(Invoice::STATUS_SENT, $c->fresh()->status);
        // La facture soldée disparaît des factures à régler, la partielle reste avec son solde.
        $this->getJson('/api/reglements-clients/a-regler?client_id='.$client->id)->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.numero', 'FC0987')->assertJsonPath('data.0.reste', 10000);
        // Recouvrement : statut actualisé ; traçabilité dans les deux sens.
        $this->getJson('/api/recouvrement/factures?reglement=partiel')->assertOk()->assertJsonCount(1, 'data');
        $this->getJson('/api/reglements-clients')->assertOk()->assertJsonCount(1, 'data')->assertJsonCount(3, 'data.0.affectations')->assertJsonPath('data.0.mode_label', 'Chèque');
        $this->getJson("/api/facturation/suivi/factures/{$c->id}")->assertOk()->assertJsonCount(1, 'reglements')->assertJsonPath('reglements.0.reference', 'CHQ 778899');
        // Une facture déjà réglée en partie ne quitte plus le recouvrement.
        $this->putJson("/api/facturation/suivi/factures/{$c->id}", ['suivi' => 'validee'])->assertStatus(422);
    }
}
