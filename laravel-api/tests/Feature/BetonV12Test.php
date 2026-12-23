<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\User;
use App\Services\BetonCalculService;
use App\Services\BetonCommentaireService;
use App\Services\BetonService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\TestCase;

/** Contrôle de béton — retours V12 : champs du PV, réception validée, rapport cumulatif, circuit 01 → 30. */
class BetonV12Test extends TestCase
{
    use RefreshDatabase;

    private const MESURES = ['d1' => 160, 'd2' => 160, 'd3' => 160, 'd4' => 160, 'd5' => 160, 'd6' => 160, 'h1' => 320, 'h2' => 320, 'h3' => 320, 'masse' => 15.5];

    public function test_hauteur_moyenne_et_classe_b27(): void
    {
        $calc = app(BetonCalculService::class);
        $this->assertSame(320.0, $calc->calculer('compression', ['d1' => 160, 'h1' => 320, 'h2' => 322, 'h3' => 0])['moyen_hauteur']);
        $this->assertSame(320.0, $calc->calculer('compression', ['d1' => 160, 'h1' => 320, 'h2' => 0, 'h3' => 322])['moyen_hauteur']);
        $this->assertSame(321.0, $calc->calculer('compression', ['d1' => 160, 'h1' => 320, 'h2' => 321, 'h3' => 322])['moyen_hauteur']);

        $c = app(BetonCommentaireService::class);
        $this->assertSame('B27', $c->classeNormalisee('B2'));
        $this->assertSame(27.0, $c->seuilClasse('B2'));
        $this->assertSame(27.0, $c->seuilClasse('B27'));
        $this->assertSame(86400 + 3600 + 60 + 1, BetonService::dureeSecondes('01 01 01 01'));
        $this->assertNull(BetonService::dureeSecondes('24 h'));
    }

    public function test_pv_reception_et_volet_cpdt(): void
    {
        Carbon::setTestNow('2026-12-23 09:00:00');
        $admin = User::factory()->create(['role' => User::ROLE_LAB_ADMIN]);
        $client = Client::query()->create(['name' => 'SOCIÉTÉ RIFAK', 'phone' => '+212600000002']);
        $this->actingAs($admin, 'sanctum');

        // Tables de référence : les 4 dimensions de départ, puis une entreprise et un livreur.
        $this->getJson('/api/beton/options')->assertOk()->assertJsonCount(4, 'dimensions')->assertJsonCount(3, 'types_beton');
        $this->postJson('/api/beton/referentiels', ['type' => 'livreur', 'libelle' => 'SPAB'])->assertCreated();
        $ref = $this->postJson('/api/beton/referentiels', ['type' => 'entreprise', 'libelle' => 'SOLAFAK'])->assertCreated()->json();
        $this->postJson('/api/beton/referentiels', ['type' => 'entreprise', 'libelle' => 'SOLAFAK'])->assertStatus(422);
        $this->putJson('/api/beton/referentiels/'.$ref['id'], ['libelle' => 'SOLAFAK SA'])->assertOk()->assertJsonPath('libelle', 'SOLAFAK SA');
        $this->getJson('/api/beton/options')->assertJsonPath('entreprises.0', 'SOLAFAK SA')->assertJsonPath('livreurs.0', 'SPAB');

        $pv = $this->postJson('/api/beton/pvs', [
            'numero_pv' => '0166150', 'type_essai' => 'convenance', 'client_id' => $client->id, 'classe_beton' => 'B2', 'classe_beton_rapport' => 'B27 hydrofuge',
            'date_prelevement' => '2026-12-15', 'lieu' => 'Poteaux RDC', 'nature_controle' => 'etude', 'type_beton' => 'livre',
            'composition' => ['ciment' => ['nature' => 'CPJ 45', 'dosage' => '350']],
            'nombre_st' => 2, 'affaissements' => [['heure' => '10:00', 'affaissement' => '120']],
            'affaissement_type' => 'cisaillement',
            'imputations' => [['lieu' => 'PH 1er', 'immeuble' => 'Imm. A'], ['lieu' => 'PH 2e', 'immeuble' => 'Imm. B'], ['lieu' => '', 'immeuble' => '']],
            'rapport_infos' => ['duree_avant_demoulage' => '01 12 00 00', 'fournisseur' => 'SPAB'],
            'eprouvettes' => [['age_valeur' => 3], ['age_valeur' => 3], ['age_valeur' => 3], ['age_valeur' => 7], ['age_valeur' => 7], ['age_valeur' => 7]],
        ])->assertCreated()
            ->assertJsonPath('entreprise', 'SOCIÉTÉ RIFAK')          // par défaut : le client
            ->assertJsonPath('classe_beton_rapport', 'B27 hydrofuge')
            ->assertJsonPath('nature_controle', 'etude')
            ->assertJsonPath('type_beton', 'livre')
            ->assertJsonPath('composition', [])                      // béton livré : pas de composition
            ->assertJsonCount(2, 'affaissements')
            ->assertJsonPath('affaissements.0.affaissement', '120')
            ->assertJsonPath('affaissements.1.st', 'ST2')
            ->assertJsonCount(2, 'imputations')
            ->assertJsonPath('immeuble', 'Imm. A')
            ->assertJsonPath('date_reception', '2026-12-16')         // 15/12 + 1 j 12 h
            ->assertJsonPath('reception_validee', false)->json();

        // Réception : à réceptionner → validation → réceptionnés ; la date corrigée à la main est conservée.
        $this->putJson('/api/beton/pvs/'.$pv['id'].'/reception', ['date_reception' => '2026-12-18'])->assertOk();
        $this->getJson('/api/beton/pvs?reception=a_receptionner')->assertOk()->assertJsonCount(1, 'data');
        $this->postJson('/api/beton/reception/valider', ['ids' => [$pv['id']]])->assertOk()->assertJsonPath('valides', 1);
        $this->getJson('/api/beton/pvs?reception=a_receptionner')->assertOk()->assertJsonCount(0, 'data');
        $this->getJson('/api/beton/pvs?reception=receptionnes&reception_du=2026-12-18&reception_au=2026-12-18&numero=0166')->assertOk()
            ->assertJsonCount(1, 'data')->assertJsonPath('data.0.reception_validee', true);
        $this->postJson('/api/beton/reception/valider', ['ids' => [$pv['id']], 'annuler' => true])->assertOk();
        $this->getJson('/api/beton/pvs?reception=receptionnes')->assertOk()->assertJsonCount(0, 'data');

        // Hors convenance, pas de suivi d'affaissement ; la compression antidatée a son propre volet.
        $base = ['type_essai' => 'compression', 'classe_beton' => 'B25', 'date_prelevement' => '2026-12-20', 'lieu' => 'Dalle', 'nombre_st' => 3,
            'eprouvettes' => [['age_valeur' => 3]]];
        $this->postJson('/api/beton/pvs', ['numero_pv' => 'CP-1'] + $base)->assertCreated()->assertJsonPath('nombre_st', null)->assertJsonPath('antidate', false);
        $this->postJson('/api/beton/pvs', ['numero_pv' => 'CPDT-1', 'antidate' => true] + $base)->assertCreated()->assertJsonPath('antidate', true);
        $this->assertSame(['CP-1/1'], $this->getJson('/api/beton/ecrasement?type_essai=compression&date=2026-12-23')->json('data.*.numero'));
        $this->assertSame(['CPDT-1/1'], $this->getJson('/api/beton/ecrasement?type_essai=compression&antidate=1&date=2026-12-23')->json('data.*.numero'));
        Carbon::setTestNow();
    }

    public function test_rapport_cumulatif_et_circuit_de_validation(): void
    {
        Carbon::setTestNow('2026-12-23 09:00:00');
        $admin = User::factory()->create(['role' => User::ROLE_LAB_ADMIN]);
        $respLabo = User::factory()->create(['role' => User::ROLE_RESPONSABLE]);
        $respControle = User::factory()->create(['role' => User::ROLE_INGENIEUR]);
        $technicien = User::factory()->create(['role' => User::ROLE_LAB_TECHNICIAN]);
        $this->actingAs($admin, 'sanctum');
        $this->putJson('/api/beton/circuit', ['01' => [$respLabo->id], '10' => [$respControle->id], '20' => []])->assertOk()
            ->assertJsonPath('circuit.10.0', $respControle->id);

        $payload = ['numero_pv' => '0166150', 'type_essai' => 'compression', 'classe_beton' => 'B25', 'classe_beton_rapport' => 'B25 X M2',
            'date_prelevement' => '2026-12-15', 'lieu' => 'Poteaux RDC',
            'eprouvettes' => [['age_valeur' => 3], ['age_valeur' => 3], ['age_valeur' => 3], ['age_valeur' => 7], ['age_valeur' => 7], ['age_valeur' => 7]]];
        $pv = $this->postJson('/api/beton/pvs', $payload)->assertCreated()->json();
        $ids = array_column($pv['eprouvettes'], 'id');
        $valider = fn (array $charges, int $from) => $this->postJson('/api/beton/ecrasement', ['valider' => true, 'eprouvettes' => collect($charges)
            ->map(fn ($c, $i) => ['id' => $ids[$from + $i], 'charge' => $c] + self::MESURES)->all()])->assertOk();
        $valider([370, 395, 376], 0);
        $valider([600, 560, 460], 3);

        $rapports = collect($this->getJson('/api/beton/rapports?type_essai=compression&antidate=0')->assertOk()->assertJsonCount(2, 'data')->json('data'));
        $this->getJson('/api/beton/rapports?antidate=1')->assertOk()->assertJsonCount(0, 'data');
        $r3 = $rapports->firstWhere('age_valeur', 3);
        $r7 = $rapports->firstWhere('age_valeur', 7);

        // Rapport à 3 j : 3 lignes, date d'essai prévue (18/12, pas la date de saisie), émission proposée le lendemain.
        $this->getJson('/api/beton/rapports/'.$r3['id'])->assertOk()
            ->assertJsonCount(3, 'eprouvettes')
            ->assertJsonPath('eprouvettes.0.date_essai', '2026-12-18')
            ->assertJsonPath('date_emission', '2026-12-19')
            ->assertJsonPath('classe_beton', 'B25 X M2')
            ->assertJsonPath('statut', '01')->assertJsonPath('droits.imprimer', false);
        // Rapport à 7 j : cumulatif, 3 éprouvettes de 3 j puis 3 de 7 j, chacune avec la moyenne de son âge.
        $this->getJson('/api/beton/rapports/'.$r7['id'])->assertOk()
            ->assertJsonCount(6, 'eprouvettes')
            ->assertJsonPath('eprouvettes.0.age_label', '3 J')->assertJsonPath('eprouvettes.0.moyenne', 18.9)->assertJsonPath('eprouvettes.0.courant', false)
            ->assertJsonPath('eprouvettes.5.age_label', '7 J')->assertJsonPath('eprouvettes.5.moyenne', 26.9)->assertJsonPath('eprouvettes.5.courant', true)
            ->assertJsonPath('statistiques.n', 3)->assertJsonPath('date_emission', '2026-12-23');

        // Étape 01 : seul le responsable laboratoire affecté intervient ; il corrige un résultat, pas le PV.
        $this->actingAs($technicien, 'sanctum');
        $this->getJson('/api/beton/rapports/'.$r7['id'])->assertOk()->assertJsonPath('droits.resultats', false)->assertJsonPath('droits.avancer', false);
        $this->postJson('/api/beton/rapports/'.$r7['id'].'/statut')->assertStatus(422);
        $this->putJson('/api/beton/rapports/'.$r7['id'], ['texte' => 'x'])->assertStatus(422);
        $this->putJson('/api/beton/pvs/'.$pv['id'], $payload)->assertStatus(422);

        $this->actingAs($respLabo, 'sanctum');
        $this->getJson('/api/beton/rapports/'.$r7['id'])->assertOk()->assertJsonPath('droits.resultats', true)->assertJsonPath('droits.pv', false);
        $this->putJson('/api/beton/rapports/'.$r7['id'].'/resultats', ['eprouvettes' => [['id' => $ids[5], 'charge' => 520] + self::MESURES]])->assertOk()
            ->assertJsonPath('eprouvettes.5.charge', 520)
            ->assertJsonPath('resistance_moyenne', 27.8)             // 29,84 / 27,85 / 25,86 → 27,85
            ->assertJsonPath('historique.0.action', 'resultats');
        $this->putJson('/api/beton/pvs/'.$pv['id'], $payload)->assertStatus(422);
        $this->postJson('/api/beton/rapports/'.$r7['id'].'/statut')->assertOk()->assertJsonPath('statut', '10')->assertJsonPath('droits.avancer', false);

        // Étape 10 : le responsable contrôle modifie le PV, les résultats et le commentaire.
        $this->actingAs($respControle, 'sanctum');
        $this->getJson('/api/beton/rapports/'.$r7['id'])->assertOk()->assertJsonPath('droits.pv', true);
        $this->putJson('/api/beton/pvs/'.$pv['id'], ['lieu' => 'Voiles RDC'] + $payload)->assertOk()->assertJsonPath('lieu', 'Voiles RDC');
        $this->putJson('/api/beton/rapports/'.$r7['id'], ['texte' => 'Commentaire du contrôle.', 'annexe' => true])->assertOk()
            ->assertJsonPath('annexe', true)->assertJsonPath('lieu', 'Voiles RDC');
        $this->postJson('/api/beton/rapports/'.$r7['id'].'/statut')->assertOk()->assertJsonPath('statut', '20');
        // Étape 20 sans personne affectée : les responsables (et l'administration) interviennent.
        $this->postJson('/api/beton/rapports/'.$r7['id'].'/statut')->assertStatus(422);
        $this->actingAs($respLabo, 'sanctum');
        $this->postJson('/api/beton/rapports/'.$r7['id'].'/statut')->assertOk()->assertJsonPath('statut', '30')
            ->assertJsonPath('droits.imprimer', true)->assertJsonPath('droits.commentaire', false)->assertJsonPath('emis', true);

        // Statut 30 : PV, résultats et commentaire verrouillés — y compris pour l'administration.
        $this->actingAs($admin, 'sanctum');
        $this->putJson('/api/beton/pvs/'.$pv['id'], $payload)->assertStatus(422);
        $this->putJson('/api/beton/rapports/'.$r7['id'], ['texte' => 'y'])->assertStatus(422);
        $this->putJson('/api/beton/rapports/'.$r7['id'].'/resultats', ['eprouvettes' => [['id' => $ids[5], 'charge' => 500] + self::MESURES]])->assertStatus(422);
        $this->getJson('/api/beton/pvs/'.$pv['id'])->assertOk()->assertJsonPath('verrouille', true);
        // Le rapport à 3 j (toujours à 01) ne peut pas corriger une éprouvette... de 7 j, qui n'en fait pas partie.
        $this->putJson('/api/beton/rapports/'.$r3['id'].'/resultats', ['eprouvettes' => [['id' => $ids[5], 'charge' => 500] + self::MESURES]])->assertStatus(422);
        $this->putJson('/api/beton/rapports/'.$r3['id'].'/resultats', ['eprouvettes' => [['id' => $ids[0], 'charge' => 380] + self::MESURES]])->assertOk();
        // Renvoi à l'étape 20 : le rapport redevient modifiable.
        $this->postJson('/api/beton/rapports/'.$r7['id'].'/statut', ['avancer' => false, 'note' => 'Erreur de lieu'])->assertOk()
            ->assertJsonPath('statut', '20')->assertJsonPath('historique.0.action', 'renvoi')->assertJsonPath('historique.0.detail', 'Erreur de lieu');
        Carbon::setTestNow();
    }
}
