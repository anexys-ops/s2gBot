<?php

namespace Tests\Feature;

use Tests\TestCase;

class PlateformeVersionTest extends TestCase
{
    public function test_la_version_annonce_la_prod_par_defaut(): void
    {
        config(['app.plateforme' => 'prod']);
        $this->getJson('/api/version')->assertOk()->assertJsonPath('plateforme', 'prod');
    }

    public function test_la_version_annonce_la_plateforme_de_tests(): void
    {
        config(['app.plateforme' => 'test']);
        $this->getJson('/api/version')->assertOk()->assertJsonPath('plateforme', 'test');
    }

    public function test_une_valeur_inconnue_vaut_prod(): void
    {
        config(['app.plateforme' => 'nimporte']);
        $this->getJson('/api/version')->assertOk()->assertJsonPath('plateforme', 'prod');
    }
}
