<?php

namespace Tests\Feature;

use App\Models\AccessGroup;
use App\Models\BonCommande;
use App\Models\Client;
use App\Models\LabCentreGroup;
use App\Models\RapportBC;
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
            ->assertJsonPath('composition.ciment.nature', 'CPJ 45')    // convenance : composition toujours saisie, même en béton livré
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
        $gLabo = AccessGroup::query()->create(['name' => 'Responsables laboratoire', 'permissions' => []]);
        $gControle = AccessGroup::query()->create(['name' => 'Responsables contrôle', 'permissions' => []]);
        $gLabo->users()->attach($respLabo->id);
        $gControle->users()->attach($respControle->id);
        $centre = LabCentreGroup::query()->create(['code' => 'MO', 'name' => 'Mohammedia', 'active' => true]);
        $this->actingAs($admin, 'sanctum');

        // Circuit paramétré : statuts libres (un statut « 15 » ajouté), groupes par statut, transitions par groupe.
        $this->getJson('/api/circuits/beton')->assertOk()->assertJsonCount(4, 'statuts')->assertJsonPath('parametre', false)->assertJsonCount(2, 'groupes');
        $circuit = [
            ['code' => '01', 'libelle' => 'Responsable laboratoire', 'modification' => true, 'modification_pv' => false, 'impression' => false,
                'groupes_traitement' => [$gLabo->id], 'transitions' => [['vers' => '10']]],
            ['code' => '10', 'libelle' => 'Responsable contrôle', 'modification' => true, 'modification_pv' => true, 'impression' => false,
                'groupes_traitement' => [$gControle->id], 'groupes_consultation' => [$gControle->id],
                'transitions' => [['vers' => '15'], ['vers' => '01', 'groupes' => [$gControle->id]]]],
            ['code' => '15', 'libelle' => 'Relecture qualité', 'modification' => false, 'impression' => false, 'transitions' => [['vers' => '30'], ['vers' => '10']]],
            ['code' => '30', 'libelle' => 'À imprimer', 'modification' => false, 'impression' => true, 'final' => true, 'transitions' => [['vers' => '15']]],
        ];
        $this->putJson('/api/circuits/beton', ['statuts' => [['code' => '10'], ['code' => '10']]])->assertStatus(422);
        $this->putJson('/api/circuits/beton', ['statuts' => [['code' => '10', 'transitions' => [['vers' => '99']]]]])->assertStatus(422);
        $this->putJson('/api/circuits/beton', ['statuts' => $circuit])->assertOk()->assertJsonCount(4, 'statuts')
            ->assertJsonPath('parametre', true)->assertJsonPath('statuts.2.libelle', 'Relecture qualité')->assertJsonPath('statuts.1.transitions.1.groupes.0', $gControle->id);
        $this->actingAs($technicien, 'sanctum');
        $this->putJson('/api/circuits/beton', ['statuts' => $circuit])->assertForbidden();
        $this->actingAs($admin, 'sanctum');

        // Signataires du centre : fonction, nom et date de dépôt de la signature, repris dans le QR code de chaque page.
        $this->putJson('/api/beton/signataires', ['signataires' => [
            'defaut' => ['page1' => ['nom' => 'Signataire par défaut'], 'page2' => []],
            (string) $centre->id => [
                'page1' => ['fonction' => 'Responsable Contrôle Technique', 'nom' => 'F. Hajjami', 'date_depot' => '2015-01-01'],
                'page2' => ['fonction' => 'Chef Division Laboratoire', 'nom' => 'A. Bri', 'date_depot' => '2001-01-01'],
            ],
        ]])->assertOk()->assertJsonPath('signataires.'.$centre->id.'.page2.nom', 'A. Bri');

        $payload = ['numero_pv' => '0166150', 'type_essai' => 'compression', 'classe_beton' => 'B25', 'classe_beton_rapport' => 'B25 X M2',
            'date_prelevement' => '2026-12-15', 'lieu' => 'Poteaux RDC', 'lab_centre_group_id' => $centre->id,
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
            ->assertJsonPath('statut', '01')->assertJsonPath('statut_label', 'Responsable laboratoire')
            ->assertJsonPath('droits.imprimer', false)->assertJsonPath('signe', false)
            ->assertJsonPath('signataires.page1.nom', 'F. Hajjami')
            ->assertJsonPath('signataires.page1.qr', "Fonction : Responsable Contrôle Technique\nNom : F. Hajjami\nDate de dépôt : 01/01/2015")
            ->assertJsonPath('signataires.page2.qr', "Fonction : Chef Division Laboratoire\nNom : A. Bri\nDate de dépôt : 01/01/2001");
        // Rapport à 7 j : cumulatif, 3 éprouvettes de 3 j puis 3 de 7 j, chacune avec la moyenne de son âge.
        $this->getJson('/api/beton/rapports/'.$r7['id'])->assertOk()
            ->assertJsonCount(6, 'eprouvettes')
            ->assertJsonPath('eprouvettes.0.age_label', '3 J')->assertJsonPath('eprouvettes.0.moyenne', 18.9)->assertJsonPath('eprouvettes.0.courant', false)
            ->assertJsonPath('eprouvettes.5.age_label', '7 J')->assertJsonPath('eprouvettes.5.moyenne', 26.9)->assertJsonPath('eprouvettes.5.courant', true)
            ->assertJsonPath('statistiques.n', 3)->assertJsonPath('date_emission', '2026-12-23');

        // Statut 01 : seul le groupe « Responsables laboratoire » traite ; il corrige un résultat, pas le PV.
        $this->actingAs($technicien, 'sanctum');
        $this->getJson('/api/beton/rapports/'.$r7['id'])->assertOk()->assertJsonPath('droits.resultats', false)->assertJsonCount(0, 'droits.transitions');
        $this->postJson('/api/beton/rapports/'.$r7['id'].'/statut', ['vers' => '10'])->assertStatus(422);
        $this->putJson('/api/beton/rapports/'.$r7['id'], ['texte' => 'x'])->assertStatus(422);
        $this->putJson('/api/beton/pvs/'.$pv['id'], $payload)->assertStatus(422);

        $this->actingAs($respLabo, 'sanctum');
        $this->getJson('/api/beton/rapports/'.$r7['id'])->assertOk()->assertJsonPath('droits.resultats', true)->assertJsonPath('droits.pv', false)
            ->assertJsonPath('droits.transitions.0.code', '10');
        $this->putJson('/api/beton/rapports/'.$r7['id'].'/resultats', ['eprouvettes' => [['id' => $ids[5], 'charge' => 520] + self::MESURES]])->assertOk()
            ->assertJsonPath('eprouvettes.5.charge', 520)
            ->assertJsonPath('resistance_moyenne', 27.8)             // 29,84 / 27,85 / 25,86 → 27,85
            ->assertJsonPath('historique.0.action', 'resultats');
        $this->putJson('/api/beton/pvs/'.$pv['id'], $payload)->assertStatus(422);
        $this->postJson('/api/beton/rapports/'.$r7['id'].'/statut', ['vers' => '15'])->assertStatus(422);   // 01 ne mène qu'à 10
        $this->postJson('/api/beton/rapports/'.$r7['id'].'/statut', ['vers' => '10'])->assertOk()->assertJsonPath('statut', '10')->assertJsonCount(0, 'droits.transitions');
        // Onglets du responsable laboratoire : le rapport à 3 j (statut 01) reste à traiter, celui passé à 10 est « en cours ».
        $this->getJson('/api/beton/rapports?onglet=a_traiter')->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $r3['id']);
        $this->getJson('/api/beton/rapports?onglet=en_cours')->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $r7['id']);
        $this->getJson('/api/beton/rapports?onglet=clotures')->assertOk()->assertJsonCount(0, 'data');
        $this->getJson('/api/beton/rapports/'.$r7['id'])->assertOk()->assertJsonPath('droits.resultats', false);   // en cours : consultation seule

        // Statut 10 : le groupe contrôle modifie le PV, les résultats et le commentaire.
        $this->actingAs($respControle, 'sanctum');
        $this->getJson('/api/beton/rapports?onglet=a_traiter')->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $r7['id']);
        $this->getJson('/api/beton/rapports/'.$r7['id'])->assertOk()->assertJsonPath('droits.pv', true)->assertJsonCount(2, 'droits.transitions');
        $this->putJson('/api/beton/pvs/'.$pv['id'], ['lieu' => 'Voiles RDC'] + $payload)->assertOk()->assertJsonPath('lieu', 'Voiles RDC');
        $this->putJson('/api/beton/rapports/'.$r7['id'], ['texte' => 'Commentaire du contrôle.', 'annexe' => true])->assertOk()
            ->assertJsonPath('annexe', true)->assertJsonPath('lieu', 'Voiles RDC');
        $this->postJson('/api/beton/rapports/'.$r7['id'].'/statut', ['vers' => '15'])->assertOk()->assertJsonPath('statut', '15');

        // Statut 15 : droit de modification « non autorisé » — personne ne modifie, même le groupe qui traitait ; ni impression.
        $this->putJson('/api/beton/rapports/'.$r7['id'], ['texte' => 'y'])->assertStatus(422);
        $this->actingAs($respLabo, 'sanctum');       // sans groupe désigné au statut 15 : les responsables traitent
        $this->getJson('/api/beton/rapports/'.$r7['id'])->assertOk()->assertJsonPath('droits.commentaire', false)->assertJsonPath('droits.imprimer', false);
        $this->postJson('/api/beton/rapports/'.$r7['id'].'/statut', ['vers' => '30'])->assertOk()->assertJsonPath('statut', '30')
            ->assertJsonPath('droits.imprimer', true)->assertJsonPath('droits.commentaire', false)->assertJsonPath('emis', true)->assertJsonPath('signe', true);

        $this->getJson('/api/beton/rapports?onglet=clotures')->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $r7['id']);
        $this->getJson('/api/beton/rapports?onglet=en_cours')->assertOk()->assertJsonCount(0, 'data');

        // Statut 30 : PV, résultats et commentaire verrouillés — y compris pour l'administration.
        $this->actingAs($admin, 'sanctum');
        $this->putJson('/api/beton/pvs/'.$pv['id'], $payload)->assertStatus(422);
        $this->putJson('/api/beton/rapports/'.$r7['id'], ['texte' => 'y'])->assertStatus(422);
        $this->putJson('/api/beton/rapports/'.$r7['id'].'/resultats', ['eprouvettes' => [['id' => $ids[5], 'charge' => 500] + self::MESURES]])->assertStatus(422);
        $this->getJson('/api/beton/pvs/'.$pv['id'])->assertOk()->assertJsonPath('verrouille', true);
        // Le rapport à 3 j (toujours à 01) ne peut pas corriger une éprouvette de 7 j, qui n'en fait pas partie.
        // Un groupe est désigné au statut 01 : même l'administrateur ne le traite pas à sa place.
        $this->getJson('/api/beton/rapports/'.$r3['id'])->assertOk()->assertJsonPath('droits.traiter', false);
        $this->getJson('/api/beton/rapports?onglet=a_traiter')->assertOk()->assertJsonCount(0, 'data');
        $this->actingAs($respLabo, 'sanctum');
        $this->putJson('/api/beton/rapports/'.$r3['id'].'/resultats', ['eprouvettes' => [['id' => $ids[5], 'charge' => 500] + self::MESURES]])->assertStatus(422);
        $this->putJson('/api/beton/rapports/'.$r3['id'].'/resultats', ['eprouvettes' => [['id' => $ids[0], 'charge' => 380] + self::MESURES]])->assertOk();
        $this->actingAs($admin, 'sanctum');
        // Un statut encore utilisé ne peut pas être supprimé du circuit.
        $this->putJson('/api/circuits/beton', ['statuts' => array_slice($circuit, 0, 3)])->assertStatus(422);
        // Renvoi au statut 15, tracé dans l'historique.
        $this->postJson('/api/beton/rapports/'.$r7['id'].'/statut', ['vers' => '15', 'note' => 'Erreur de lieu'])->assertOk()
            ->assertJsonPath('statut', '15')->assertJsonPath('historique.0.action', 'renvoi')->assertJsonPath('historique.0.detail', 'Erreur de lieu');
        Carbon::setTestNow();
    }

    public function test_circuit_des_rapports_de_mission_et_centres_d_un_utilisateur(): void
    {
        $admin = User::factory()->create(['role' => User::ROLE_LAB_ADMIN]);
        $responsable = User::factory()->create(['role' => User::ROLE_RESPONSABLE]);
        $groupe = AccessGroup::query()->create(['name' => 'Assistantes techniques', 'permissions' => []]);
        $client = Client::query()->create(['name' => 'Client rapport', 'phone' => '+212600000003']);
        $site = \App\Models\Site::query()->create(['client_id' => $client->id, 'name' => 'Chantier rapport']);
        $dossier = \App\Models\Dossier::query()->create(['reference' => 'DOS-RAP-001', 'titre' => 'Dossier rapport', 'client_id' => $client->id, 'site_id' => $site->id,
            'statut' => \App\Models\Dossier::STATUT_BROUILLON, 'date_debut' => '2026-12-01', 'created_by' => $admin->id]);
        $quote = \App\Models\Quote::query()->create(['number' => 'DEV-RAP-001', 'client_id' => $client->id, 'quote_date' => '2026-12-01', 'amount_ht' => 100, 'amount_ttc' => 120,
            'status' => \App\Models\Quote::STATUS_DRAFT]);
        $bc = BonCommande::query()->create(['numero' => 'BCC-TEST-1', 'quote_id' => $quote->id, 'dossier_id' => $dossier->id, 'client_id' => $client->id,
            'statut' => BonCommande::STATUT_BROUILLON, 'date_commande' => '2026-12-01', 'montant_ht' => 100, 'montant_ttc' => 120, 'created_by' => $admin->id]);
        $rapport = RapportBC::query()->create(['numero' => 'RAP-2026-0001', 'titre' => 'Rapport test', 'statut' => 'brouillon', 'bon_commande_id' => $bc->id]);

        // Sans paramétrage : comportement d'origine (tout changement de statut reste possible pour un responsable).
        $this->actingAs($responsable, 'sanctum');
        $this->getJson('/api/rapport-bc/'.$rapport->id)->assertOk()->assertJsonPath('circuit.parametre', false)->assertJsonPath('circuit.modification', true);
        $this->putJson('/api/rapport-bc/'.$rapport->id, ['titre' => 'Rapport modifié'])->assertOk();

        // Circuit paramétré : « contrôle » ajouté, non modifiable ni imprimable, réservé au groupe.
        $this->actingAs($admin, 'sanctum');
        $statuts = $this->getJson('/api/circuits/rapport_bc')->assertOk()->json('statuts');
        $this->assertContains('brouillon', array_column($statuts, 'code'));
        $this->putJson('/api/circuits/rapport_bc', ['statuts' => [
            ['code' => 'brouillon', 'libelle' => 'Brouillon', 'modification' => true, 'impression' => true, 'transitions' => [['vers' => 'controle']]],
            ['code' => 'controle', 'libelle' => 'Contrôle', 'modification' => false, 'impression' => false,
                'groupes_consultation' => [$groupe->id], 'groupes_traitement' => [$groupe->id], 'transitions' => [['vers' => 'valide'], ['vers' => 'brouillon']]],
            ['code' => 'valide', 'libelle' => 'Validé', 'modification' => false, 'impression' => true, 'transitions' => []],
        ]])->assertOk();
        $this->assertSame(['brouillon', 'controle', 'valide'], RapportBC::getStatuts());

        $this->actingAs($responsable, 'sanctum');
        $this->getJson('/api/rapport-bc/'.$rapport->id)->assertOk()->assertJsonPath('circuit.parametre', true)->assertJsonPath('circuit.transitions.0.code', 'controle');
        $this->putJson('/api/rapport-bc/'.$rapport->id, ['statut' => 'valide'])->assertForbidden();           // transition non prévue
        $this->putJson('/api/rapport-bc/'.$rapport->id, ['statut' => 'controle'])->assertOk()->assertJsonPath('statut', 'controle');
        // Statut « contrôle » : hors du groupe, ni consultation, ni modification, ni impression, ni transition.
        $this->getJson('/api/rapport-bc/'.$rapport->id)->assertForbidden();
        $this->assertCount(0, $this->getJson('/api/rapport-bc')->assertOk()->json());
        $this->putJson('/api/rapport-bc/'.$rapport->id, ['titre' => 'Interdit'])->assertForbidden();
        $this->putJson('/api/rapport-bc/'.$rapport->id, ['statut' => 'valide'])->assertForbidden();
        $groupe->users()->attach($responsable->id);
        $this->getJson('/api/rapport-bc/'.$rapport->id)->assertOk()->assertJsonPath('circuit.modification', false)->assertJsonPath('circuit.impression', false);
        $this->putJson('/api/rapport-bc/'.$rapport->id, ['titre' => 'Toujours interdit'])->assertForbidden();   // droit de modification du statut : non autorisé
        $this->getJson('/api/rapport-bc/'.$rapport->id.'/final-pdf')->assertForbidden();
        $this->putJson('/api/rapport-bc/'.$rapport->id, ['statut' => 'valide', 'titre' => 'Ignoré'])->assertOk()
            ->assertJsonPath('statut', 'valide')->assertJsonPath('titre', 'Rapport modifié')->assertJsonPath('circuit.impression', true);

        // Un utilisateur peut être affecté à plusieurs centres.
        $mo = LabCentreGroup::query()->create(['code' => 'MO', 'name' => 'Mohammedia', 'active' => true]);
        $ca = LabCentreGroup::query()->create(['code' => 'CA', 'name' => 'Casablanca', 'active' => true]);
        $this->actingAs($admin, 'sanctum');
        $this->putJson('/api/admin/users/'.$responsable->id, ['lab_centre_group_ids' => [$mo->id, $ca->id]])->assertOk()->assertJsonCount(2, 'lab_centre_groups');
        $this->putJson('/api/admin/users/'.$responsable->id, ['lab_centre_group_ids' => [$ca->id]])->assertOk()->assertJsonPath('lab_centre_groups.0.code', 'CA');
    }

    public function test_v13_age_en_jours_et_heures_transitions_et_signature(): void
    {
        Carbon::setTestNow('2026-12-24 09:00:00');
        $admin = User::factory()->create(['role' => User::ROLE_LAB_ADMIN]);
        $labo = User::factory()->create(['role' => User::ROLE_LAB_TECHNICIAN]);
        $gLabo = AccessGroup::query()->create(['name' => 'Dépouillement', 'permissions' => []]);
        $gControle = AccessGroup::query()->create(['name' => 'Contrôle', 'permissions' => []]);
        $gLabo->users()->attach($labo->id);
        $this->actingAs($admin, 'sanctum');

        // Âge en jours et heures : 7 j 8 h à partir d'un coulage à 20 h → essai le lendemain du 7e jour ; 0 j 16 h reste une série « 16 H ».
        $pv = $this->postJson('/api/beton/pvs', ['numero_pv' => 'AGE-1', 'type_essai' => 'compression', 'type_beton' => 'confectionne', 'classe_beton' => 'B25',
            'date_prelevement' => '2026-12-10', 'heure_coulage' => '20:00', 'lieu' => 'Dalle', 'composition' => ['ciment' => ['nature' => 'CPJ 45']],
            'eprouvettes' => [['age_valeur' => 7], ['age_valeur' => 7, 'age_heures' => 8], ['age_valeur' => 0, 'age_heures' => 16]],
        ])->assertCreated()
            ->assertJsonPath('composition', [])                       // béton confectionné par l'entreprise : composition grisée
            ->assertJsonPath('eprouvettes.0.age_label', '7 J')->assertJsonPath('eprouvettes.0.date_essai', '2026-12-17')
            ->assertJsonPath('eprouvettes.1.age_label', '7 J 8 H')->assertJsonPath('eprouvettes.1.age_heures', 8)->assertJsonPath('eprouvettes.1.date_essai', '2026-12-18')
            ->assertJsonPath('eprouvettes.2.age_label', '16 H')->assertJsonPath('eprouvettes.2.age_unite', 'H')->assertJsonPath('eprouvettes.2.date_essai', '2026-12-11')
            ->assertJsonPath('ages', '7 / 7 j 8 h / 16 h')->json();
        $ids = array_column($pv['eprouvettes'], 'id');
        $this->postJson('/api/beton/ecrasement', ['valider' => true, 'eprouvettes' => [
            ['id' => $ids[0], 'charge' => 400] + self::MESURES, ['id' => $ids[1], 'charge' => 410] + self::MESURES]])->assertOk();
        $r = $this->getJson('/api/beton/rapports?onglet=a_traiter')->assertOk()->assertJsonCount(1, 'data')->json('data.0');
        // Les deux éprouvettes forment la série « 7 J » ; chacune garde son âge exact dans le rapport.
        $this->getJson('/api/beton/rapports/'.$r['id'])->assertOk()->assertJsonCount(2, 'eprouvettes')
            ->assertJsonPath('eprouvettes.1.age_label', '7 J 8 H')->assertJsonPath('eprouvettes.1.serie', '7 J')
            ->assertJsonPath('pv.composition', null);

        // Circuit saisi « à la Bouchra » : le groupe porté par la transition est celui qui REÇOIT le rapport.
        // Celui qui traite le statut doit quand même pouvoir faire la transition.
        $this->putJson('/api/circuits/beton', ['statuts' => [
            ['code' => '01', 'libelle' => 'Laboratoire', 'groupes_traitement' => [$gLabo->id], 'transitions' => [['vers' => '10', 'groupes' => [$gControle->id]]]],
            ['code' => '10', 'libelle' => 'Contrôle', 'groupes_traitement' => [$gControle->id], 'transitions' => [['vers' => 'ZZ']]],
            ['code' => 'ZZ', 'libelle' => 'Imprimer', 'modification' => false, 'impression' => true],
        ]])->assertOk()->assertJsonPath('statuts.2.final', true)->assertJsonPath('statuts.0.final', false);
        $this->actingAs($labo, 'sanctum');
        $this->getJson('/api/beton/rapports?onglet=a_traiter')->assertOk()->assertJsonCount(1, 'data');
        $this->postJson('/api/beton/rapports/'.$r['id'].'/statut', ['vers' => '10'])->assertOk()->assertJsonPath('statut', '10')->assertJsonCount(0, 'droits.transitions');
        $this->getJson('/api/beton/rapports?onglet=a_traiter')->assertOk()->assertJsonCount(0, 'data');
        $this->getJson('/api/beton/rapports?onglet=en_cours')->assertOk()->assertJsonCount(1, 'data');

        // Image de signature d'un signataire : reprise dans le rapport ; une valeur qui n'est pas une image est écartée.
        $this->actingAs($admin, 'sanctum');
        $image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
        $this->putJson('/api/beton/signataires', ['signataires' => ['defaut' => [
            'page1' => ['nom' => 'F. Hajjami', 'signature' => $image], 'page2' => ['nom' => 'A. Bri', 'signature' => 'javascript:alert(1)']]]])->assertOk()
            ->assertJsonPath('signataires.defaut.page1.signature', $image)->assertJsonPath('signataires.defaut.page2.signature', '');
        $this->getJson('/api/beton/rapports/'.$r['id'])->assertOk()->assertJsonPath('signataires.page1.signature', $image);
        Carbon::setTestNow();
    }
}
