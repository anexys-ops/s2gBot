<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\Site;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** Listes allégées pour les champs de choix (light=1) et taille de page 25 / 50 / 100. */
class ListesAllegeesTest extends TestCase
{
    use RefreshDatabase;

    public function test_liste_allegee_des_clients_et_des_chantiers(): void
    {
        $this->actingAs(User::factory()->create(['role' => User::ROLE_LAB_ADMIN]), 'sanctum');
        $a = Client::query()->create(['name' => 'ZENITH BTP', 'phone' => '+212600000001', 'city' => 'Tanger']);
        $b = Client::query()->create(['name' => 'ACCIONA', 'phone' => '+212600000002']);
        $site = Site::query()->create(['client_id' => $a->id, 'name' => 'Pont Loukkos', 'reference' => 'CH-001']);
        Site::query()->create(['client_id' => $b->id, 'name' => 'Autoroute A5', 'reference' => 'CH-002']);

        // Clients : ordre alphabétique, colonnes d'identification seules, pas de relations.
        $clients = $this->getJson('/api/clients?light=1')->assertOk()->assertJsonCount(2)->assertJsonPath('0.name', 'ACCIONA')->json();
        $this->assertSame(['ca_annuel_tva_regime', 'city', 'email', 'ice', 'id', 'name'], collect(array_keys($clients[1]))->sort()->values()->all());
        $this->assertSame('Tanger', $clients[1]['city']);

        $this->getJson('/api/clients?light=1&search=zen&limit=10')->assertOk()->assertJsonCount(1)->assertJsonPath('0.id', $a->id);
        $this->getJson("/api/clients?light=1&ids={$b->id}")->assertOk()->assertJsonCount(1)->assertJsonPath('0.name', 'ACCIONA');

        // Chantiers : filtrables par client, sans la fiche client embarquée.
        $sites = $this->getJson("/api/sites?light=1&client_id={$a->id}")->assertOk()->assertJsonCount(1)->assertJsonPath('0.id', $site->id)->json();
        $this->assertArrayNotHasKey('client', $sites[0]);
        $this->assertSame('CH-001', $sites[0]['reference']);
        $this->getJson('/api/sites?light=1')->assertOk()->assertJsonCount(2);
        $this->getJson('/api/v1/dossiers?light=1')->assertOk()->assertJsonCount(0);

        // La liste complète reste inchangée (relations présentes).
        $this->assertArrayHasKey('sites', $this->getJson('/api/clients')->assertOk()->json()[0]);
    }

    public function test_taille_de_page_choisie(): void
    {
        $this->actingAs(User::factory()->create(['role' => User::ROLE_LAB_ADMIN]), 'sanctum');
        foreach (range(1, 60) as $i) {
            Client::query()->create(['name' => sprintf('CLIENT %03d', $i), 'phone' => '+2126000'.sprintf('%05d', $i)]);
        }

        $this->getJson('/api/clients?page=1')->assertOk()->assertJsonPath('per_page', 25)->assertJsonCount(25, 'data')->assertJsonPath('total', 60);
        $this->getJson('/api/clients?page=1&per_page=50')->assertOk()->assertJsonCount(50, 'data')->assertJsonPath('last_page', 2);
        $this->getJson('/api/clients?page=1&per_page=100')->assertOk()->assertJsonCount(60, 'data');
        // Bornée à 100.
        $this->getJson('/api/clients?page=1&per_page=5000')->assertOk()->assertJsonPath('per_page', 100);
        // Utilisateurs, factures : la taille demandée est prise en compte.
        $this->getJson('/api/admin/users?per_page=50')->assertOk()->assertJsonPath('per_page', 50);
        $this->getJson('/api/invoices?per_page=100')->assertOk()->assertJsonPath('per_page', 100);
    }
}
