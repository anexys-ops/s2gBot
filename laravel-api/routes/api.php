<?php

use App\Http\Controllers\Api\AccessGroupController;
use App\Http\Controllers\Api\ActionMeasureConfigController;
use App\Http\Controllers\Api\ExpenseReportController;
use App\Http\Controllers\Api\ArticleActionController;
use App\Http\Controllers\Api\ArticleSectionProductController;
use App\Http\Controllers\Api\MissionTaskController;
use App\Http\Controllers\Api\OrdreMissionController;
use App\Http\Controllers\Api\PlanningController;
use App\Http\Controllers\Api\AccountController;
use App\Http\Controllers\Api\AccountingExportController;
use App\Http\Controllers\Api\ActivityLogController;
use App\Http\Controllers\Api\AgencyController;
use App\Http\Controllers\Api\AppBrandingController;
use App\Http\Controllers\Api\AttachmentController;
use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\BoreholeController;
use App\Http\Controllers\Api\BtpCalculationController;
use App\Http\Controllers\Api\CadrageController;
use App\Http\Controllers\Api\CalibrationController;
use App\Http\Controllers\Api\Catalogue\ArticleController;
use App\Http\Controllers\Api\Catalogue\CatalogueArbreController;
use App\Http\Controllers\Api\Catalogue\FamilleArticleController;
use App\Http\Controllers\Api\Catalogue\PackageController;
use App\Http\Controllers\Api\Catalogue\QualificationTagController;
use App\Http\Controllers\Api\Catalogue\TacheController;
use App\Http\Controllers\Api\ClientAddressController;
use App\Http\Controllers\Api\ClientCommercialController;
use App\Http\Controllers\Api\ClientContactController;
use App\Http\Controllers\Api\ClientController;
use App\Http\Controllers\Api\CommercialDocumentLinkController;
use App\Http\Controllers\Api\CommercialOfferingController;
use App\Http\Controllers\Api\CorrectiveActionController;
use App\Http\Controllers\Api\DocumentPdfTemplateController;
use App\Http\Controllers\Api\DocumentStatusDefinitionController;
use App\Http\Controllers\Api\DocumentStatusHistoryController;
use App\Http\Controllers\Api\DossierController;
use App\Http\Controllers\Api\EquipmentController;
use App\Http\Controllers\Api\GeocodeController;
use App\Http\Controllers\Api\LabCentreGroupController;
use App\Http\Controllers\Api\EquipmentMaintenancePlanController;
use App\Http\Controllers\Api\MaterielAffectationController;
use App\Http\Controllers\Api\ExamplePdfController;
use App\Http\Controllers\Api\FxRateController;
use App\Http\Controllers\Api\ExtrafieldDefinitionController;
use App\Http\Controllers\Api\ExtrafieldValueController;
use App\Http\Controllers\Api\InvoiceController;
use App\Http\Controllers\Api\LithologyLayerController;
use App\Http\Controllers\Api\MailController;
use App\Http\Controllers\Api\MailTemplateController;
use App\Http\Controllers\Api\MissionController;
use App\Http\Controllers\Api\Mobile\MobileAuditLogController;
use App\Http\Controllers\Api\Mobile\MobileDossierController;
use App\Http\Controllers\Api\Mobile\MobileTerrainController;
use App\Http\Controllers\Api\Mobile\TaskTestFormController;
use App\Http\Controllers\Api\FormOptionListController;
use App\Http\Controllers\Api\ModuleSettingController;
use App\Http\Controllers\Api\NonConformityController;
use App\Http\Controllers\Api\OpenApiController;
use App\Http\Controllers\Api\OrderController;
use App\Http\Controllers\Api\PdfController;
use App\Http\Controllers\Api\QuoteController;
use App\Http\Controllers\Api\RapportBCController;
use App\Http\Controllers\Api\ReportController;
use App\Http\Controllers\Api\ReportFormDefinitionController;
use App\Http\Controllers\Api\ReportPdfTemplateController;
use App\Http\Controllers\Api\SampleController;
use App\Http\Controllers\Api\LabReceptionController;
use App\Http\Controllers\Api\SampleReceptionController;
use App\Http\Controllers\Api\SiteController;
use App\Http\Controllers\Api\StaffDirectoryController;
use App\Http\Controllers\Api\StatsController;
use App\Http\Controllers\Api\SystemMonitoringController;
use App\Http\Controllers\Api\TestResultController;
use App\Http\Controllers\Api\TestTypeController;
use App\Http\Controllers\Api\UserManagementController;
use App\Http\Controllers\Api\V1\BonCommandeController;
use App\Http\Controllers\Api\V1\BonLivraisonController;
use App\Http\Controllers\Api\V1\DevisTransformController;
use App\Http\Controllers\Api\V1\InvoiceCreditController;
use App\Http\Controllers\Api\V1\PlanningTerrainController;
use App\Http\Controllers\Api\V1\ReglementController;
use App\Http\Controllers\Api\V1\SituationTravauxController;
use App\Http\Controllers\Api\VersionController;
use App\Http\Controllers\Api\Workflow\WorkflowDefinitionController;
use Illuminate\Support\Facades\Route;

Route::post('/login', [AuthController::class, 'login']);
Route::post('/forgot-password', [AuthController::class, 'forgotPassword']);
Route::post('/reset-password', [AuthController::class, 'resetPassword']);
Route::post('/register', [AuthController::class, 'register']);
Route::get('/register/clients', [AuthController::class, 'registerClientList']);
Route::get('/register/sites', [AuthController::class, 'registerSiteList']);
Route::get('/register/agencies', [AuthController::class, 'registerAgencyList']);
Route::get('/version', [VersionController::class, 'show']);
Route::get('/openapi.json', [OpenApiController::class, 'show']);

use App\Http\Controllers\Api\ArticleCompositionController;
use App\Http\Controllers\Api\GlobalSearchController;
use App\Http\Controllers\Api\LabReportController;
use App\Http\Controllers\Api\TagController;
Route::middleware('auth:sanctum')->group(function () {
    Route::prefix('v1')->group(function () {
        Route::get('catalogue/familles', [FamilleArticleController::class, 'index']);
        Route::get('catalogue/familles/{famille}/articles', [FamilleArticleController::class, 'articles']);
        Route::get('catalogue/articles', [ArticleController::class, 'index']);
        Route::get('catalogue/packages', [PackageController::class, 'index']);
        Route::get('catalogue/articles/{article}', [ArticleController::class, 'show'])
            ->whereNumber('article');
        Route::post('catalogue/articles', [ArticleController::class, 'store']);
        Route::put('catalogue/articles/{article}', [ArticleController::class, 'update'])
            ->whereNumber('article');
        Route::put('catalogue/articles/{article}/test-types', [ArticleController::class, 'syncTestTypes'])
            ->whereNumber('article');
        Route::delete('catalogue/articles/{article}', [ArticleController::class, 'destroy'])
            ->whereNumber('article');
        Route::put('catalogue/articles/{article}/lab-visibility', [ArticleController::class, 'syncLabVisibility'])
            ->whereNumber('article');
        Route::get('catalogue/arbre', CatalogueArbreController::class);
        Route::get('catalogue/qualification-tags', [QualificationTagController::class, 'index']);
        Route::get('catalogue/taches', [TacheController::class, 'index']);

        Route::get('geocode/search', [GeocodeController::class, 'search'])->middleware('throttle:20,1');

        Route::get('dossiers', [DossierController::class, 'index']);
        Route::post('dossiers', [DossierController::class, 'store']);
        Route::get('lab-centre-groups', [LabCentreGroupController::class, 'index']);
        Route::post('lab-centre-groups', [LabCentreGroupController::class, 'store']);
        Route::put('lab-centre-groups/{labCentreGroup}', [LabCentreGroupController::class, 'update'])
            ->whereNumber('labCentreGroup');
        Route::delete('lab-centre-groups/{labCentreGroup}', [LabCentreGroupController::class, 'destroy'])
            ->whereNumber('labCentreGroup');
        Route::get('sites/{site}/dossiers', fn (\Illuminate\Http\Request $req, \App\Models\Site $site) => response()->json(
            \App\Models\Dossier::query()
                ->where('site_id', $site->id)
                ->select(['id', 'reference', 'titre', 'statut'])
                ->orderByDesc('id')
                ->get()
        ))->whereNumber('site');
        Route::get('workflow-definitions', [WorkflowDefinitionController::class, 'index']);
        Route::get('workflow-definitions/{workflow_definition}', [WorkflowDefinitionController::class, 'show'])
            ->whereNumber('workflow_definition');

        Route::get('dossiers/{dossier}/devis', [DossierController::class, 'devis'])
            ->whereNumber('dossier');
        Route::get('dossiers/{dossier}/bons', [DossierController::class, 'bons'])
            ->whereNumber('dossier');
        Route::post('devis/{quote}/transformer-bc', [DevisTransformController::class, 'store'])
            ->whereNumber('quote');
        Route::get('bons-commande', [BonCommandeController::class, 'index']);
        Route::get('bons-commande/{bonCommande}', [BonCommandeController::class, 'show'])
            ->whereNumber('bonCommande');
        Route::put('bons-commande/{bonCommande}', [BonCommandeController::class, 'update'])
            ->whereNumber('bonCommande');
        Route::delete('bons-commande/{bonCommande}', [BonCommandeController::class, 'destroy'])
            ->whereNumber('bonCommande');
        Route::put('bons-commande/{bonCommande}/lignes/{ligne}', [BonCommandeController::class, 'updateLigne'])
            ->whereNumber('bonCommande')
            ->whereNumber('ligne');
        // v1.2.0 — validation de statut réservée à responsable / lab_admin (RBAC)
        Route::post('bons-commande/{bonCommande}/sync-prix-devis', [BonCommandeController::class, 'syncPrixDevis'])
            ->whereNumber('bonCommande');
        Route::post('bons-commande/{bonCommande}/completer-depuis-devis', [BonCommandeController::class, 'completerDepuisDevis'])
            ->whereNumber('bonCommande');
        Route::post('bons-commande/{bonCommande}/confirmer', [BonCommandeController::class, 'confirmer'])
            ->middleware('role:responsable')
            ->whereNumber('bonCommande');
        Route::post('bons-commande/{bonCommande}/transformer-bl', [BonCommandeController::class, 'transformerBl'])
            ->middleware('role:responsable')
            ->whereNumber('bonCommande');
        Route::get('planning-terrain/techniciens', [PlanningTerrainController::class, 'techniciens']);
        Route::post('planning-terrain/pdf', [PlanningTerrainController::class, 'pdf']);
        Route::get('planning-terrain', [PlanningTerrainController::class, 'index']);
        Route::post('planning-terrain', [PlanningTerrainController::class, 'store']);
        Route::put('planning-terrain/{bcLignePlanningAffectation}', [PlanningTerrainController::class, 'update'])
            ->whereNumber('bcLignePlanningAffectation');
        Route::delete('planning-terrain/{bcLignePlanningAffectation}', [PlanningTerrainController::class, 'destroy'])
            ->whereNumber('bcLignePlanningAffectation');
        Route::get('bons-livraison', [BonLivraisonController::class, 'index']);
        Route::get('bons-livraison/{bonLivraison}', [BonLivraisonController::class, 'show'])
            ->whereNumber('bonLivraison');
        Route::put('bons-livraison/{bonLivraison}', [BonLivraisonController::class, 'update'])
            ->whereNumber('bonLivraison');
        Route::delete('bons-livraison/{bonLivraison}', [BonLivraisonController::class, 'destroy'])
            ->whereNumber('bonLivraison');
        // v1.2.0 — validation BL réservée à responsable / lab_admin (RBAC)
        Route::post('bons-livraison/{bonLivraison}/valider', [BonLivraisonController::class, 'valider'])
            ->middleware('role:responsable')
            ->whereNumber('bonLivraison');
        // Rapports liés au BL
        Route::post('bons-livraison/{bonLivraison}/rapports', [BonLivraisonController::class, 'addRapport'])
            ->whereNumber('bonLivraison');
        Route::delete('bons-livraison/{bonLivraison}/rapports/{rapportBC}', [BonLivraisonController::class, 'removeRapport'])
            ->whereNumber(['bonLivraison', 'rapportBC']);
        // Accusé de réception portail client
        Route::post('bons-livraison/{bonLivraison}/accuser-reception', [BonLivraisonController::class, 'accuserReception'])
            ->whereNumber('bonLivraison');
        Route::get('reglements', [ReglementController::class, 'index']);
        Route::post('reglements', [ReglementController::class, 'store']);
        Route::get('reglements/{reglement}', [ReglementController::class, 'show'])->whereNumber('reglement');
        Route::get('situations-travaux', [SituationTravauxController::class, 'index']);
        Route::post('situations-travaux', [SituationTravauxController::class, 'store']);
        Route::get('situations-travaux/{situationTravaux}', [SituationTravauxController::class, 'show'])
            ->whereNumber('situationTravaux');
        Route::get('invoice-credits', [InvoiceCreditController::class, 'index']);
        Route::post('invoice-credits', [InvoiceCreditController::class, 'store']);
        Route::get('invoice-credits/{invoiceCredit}', [InvoiceCreditController::class, 'show'])
            ->whereNumber('invoiceCredit');
        Route::post('dossiers/{dossier}/contacts', [DossierController::class, 'addContact'])
            ->whereNumber('dossier');
        Route::get('dossiers/{dossier}', [DossierController::class, 'show'])
            ->whereNumber('dossier');
        Route::put('dossiers/{dossier}', [DossierController::class, 'update'])
            ->whereNumber('dossier');
        Route::delete('dossiers/{dossier}', [DossierController::class, 'destroy'])
            ->whereNumber('dossier');
    });

    Route::post('/logout', [AuthController::class, 'logout']);
    Route::get('/user', [AuthController::class, 'user']);
    // Double authentification : mise en place par l'utilisateur, remise à zéro par un administrateur.
    Route::post('/two-factor/setup', [AuthController::class, 'twoFactorSetup']);
    Route::post('/two-factor/confirm', [AuthController::class, 'twoFactorConfirm']);
    Route::delete('/users/{user}/two-factor', [AuthController::class, 'twoFactorReset'])->whereNumber('user');
    Route::get('staff-users', [StaffDirectoryController::class, 'index']);

    Route::put('user/profile', [AccountController::class, 'updateProfile']);
    Route::put('user/password', [AccountController::class, 'updatePassword']);
    Route::get('user/api-tokens', [AccountController::class, 'listApiTokens']);
    Route::post('user/api-tokens', [AccountController::class, 'createApiToken']);
    Route::delete('user/api-tokens/{tokenId}', [AccountController::class, 'revokeApiToken'])->whereNumber('tokenId');
    Route::get('permissions/catalog', [AccountController::class, 'permissionCatalog']);

    Route::post('user/presence', [SystemMonitoringController::class, 'updatePresence']);

    Route::prefix('admin')->group(function () {
        Route::get('activity-logs', [ActivityLogController::class, 'indexAll']);
        Route::get('monitoring/activity', [SystemMonitoringController::class, 'activityLogs']);
        Route::get('monitoring/errors', [SystemMonitoringController::class, 'errorLogs']);
        Route::get('monitoring/security', [SystemMonitoringController::class, 'securityLogs']);
        Route::get('monitoring/sessions', [SystemMonitoringController::class, 'activeSessions']);
        Route::apiResource('users', UserManagementController::class);
        Route::apiResource('access-groups', AccessGroupController::class);
    });

    Route::get('clients/portal/catalog', [ClientController::class, 'portalCatalog']);
    Route::apiResource('clients', ClientController::class);
    Route::put('clients/{client}/lab-agencies', [ClientController::class, 'syncLabAgencies']);
    Route::put('clients/{client}/portal-modules', [ClientController::class, 'syncPortalModules']);
    Route::get('clients/{client}/agencies', [AgencyController::class, 'index']);
    Route::post('clients/{client}/agencies', [AgencyController::class, 'store']);
    Route::get('agencies/{agency}', [AgencyController::class, 'show']);
    Route::put('agencies/{agency}', [AgencyController::class, 'update']);
    Route::delete('agencies/{agency}', [AgencyController::class, 'destroy']);
    Route::get('clients/{client}/commercial-overview', [ClientCommercialController::class, 'overview']);
    Route::get('clients/{client}/contacts', [ClientContactController::class, 'index']);
    Route::post('clients/{client}/contacts', [ClientContactController::class, 'store']);
    Route::get('client-contacts', [ClientContactController::class, 'all']);
    Route::put('client-contacts/{client_contact}', [ClientContactController::class, 'update'])->whereNumber('client_contact');
    Route::delete('client-contacts/{client_contact}', [ClientContactController::class, 'destroy'])->whereNumber('client_contact');
    Route::get('document-status-histories', [DocumentStatusHistoryController::class, 'index']);
    Route::get('clients/{client}/addresses', [ClientAddressController::class, 'index']);
    Route::post('clients/{client}/addresses', [ClientAddressController::class, 'store']);
    Route::put('client-addresses/{client_address}', [ClientAddressController::class, 'update']);
    Route::delete('client-addresses/{client_address}', [ClientAddressController::class, 'destroy']);
    Route::apiResource('sites', SiteController::class);
    Route::get('missions', [MissionController::class, 'all']);
    Route::post('missions', [MissionController::class, 'storeGlobal']);
    Route::get('sites/{site}/missions', [MissionController::class, 'index']);
    Route::post('sites/{site}/missions', [MissionController::class, 'store']);
    Route::get('missions/{mission}', [MissionController::class, 'show']);
    Route::patch('missions/{mission}', [MissionController::class, 'update']);
    Route::delete('missions/{mission}', [MissionController::class, 'destroy']);
    Route::get('missions/{mission}/boreholes', [BoreholeController::class, 'index']);
    Route::post('missions/{mission}/boreholes', [BoreholeController::class, 'store']);
    Route::get('boreholes/{borehole}', [BoreholeController::class, 'show']);
    Route::patch('boreholes/{borehole}', [BoreholeController::class, 'update']);
    Route::delete('boreholes/{borehole}', [BoreholeController::class, 'destroy']);
    Route::get('boreholes/{borehole}/lithology-layers', [LithologyLayerController::class, 'index']);
    Route::post('boreholes/{borehole}/lithology-layers', [LithologyLayerController::class, 'store']);
    Route::get('lithology-layers/{lithology_layer}', [LithologyLayerController::class, 'show']);
    Route::patch('lithology-layers/{lithology_layer}', [LithologyLayerController::class, 'update']);
    Route::delete('lithology-layers/{lithology_layer}', [LithologyLayerController::class, 'destroy']);
    Route::apiResource('test-types', TestTypeController::class);
    Route::apiResource('form-option-lists', FormOptionListController::class)->except(['show']);
    Route::put('test-types/{testType}/products', [TestTypeController::class, 'syncProducts']);
    Route::get('equipments-maintenance-plans/due', [EquipmentMaintenancePlanController::class, 'dueInRange']);
    Route::get('materiel/affectations', [MaterielAffectationController::class, 'indexAll']);
    Route::apiResource('equipments', EquipmentController::class);
    Route::get('equipments/{equipment}/maintenance-plans', [EquipmentMaintenancePlanController::class, 'index']);
    Route::post('equipments/{equipment}/maintenance-plans', [EquipmentMaintenancePlanController::class, 'store']);
    Route::put('equipments/{equipment}/maintenance-plans/{plan}', [EquipmentMaintenancePlanController::class, 'update']);
    Route::patch('equipments/{equipment}/maintenance-plans/{plan}', [EquipmentMaintenancePlanController::class, 'update']);
    Route::delete('equipments/{equipment}/maintenance-plans/{plan}', [EquipmentMaintenancePlanController::class, 'destroy']);
    Route::post('equipments/{equipment}/maintenance-plans/{plan}/record', [EquipmentMaintenancePlanController::class, 'record']);
    Route::get('equipments/{equipment}/affectations', [MaterielAffectationController::class, 'index']);
    Route::post('equipments/{equipment}/affectations', [MaterielAffectationController::class, 'store']);
    Route::put('equipments/{equipment}/affectations/{affectation}', [MaterielAffectationController::class, 'update']);
    Route::patch('equipments/{equipment}/affectations/{affectation}', [MaterielAffectationController::class, 'update']);
    Route::delete('equipments/{equipment}/affectations/{affectation}', [MaterielAffectationController::class, 'destroy']);
    Route::get('equipments/{equipment}/calibrations', [CalibrationController::class, 'index']);
    Route::post('equipments/{equipment}/calibrations', [CalibrationController::class, 'store']);
    Route::get('equipments/{equipment}/calibrations/{calibration}', [CalibrationController::class, 'show']);
    Route::put('equipments/{equipment}/calibrations/{calibration}', [CalibrationController::class, 'update']);
    Route::patch('equipments/{equipment}/calibrations/{calibration}', [CalibrationController::class, 'update']);
    Route::delete('equipments/{equipment}/calibrations/{calibration}', [CalibrationController::class, 'destroy']);
    // ISO 17025 — non-conformités & actions correctives (CAPA / 8D)
    Route::get('non-conformities/stats', [NonConformityController::class, 'stats']);
    Route::apiResource('non-conformities', NonConformityController::class);
    Route::post('non-conformities/{non_conformity}/corrective-actions', [CorrectiveActionController::class, 'store']);
    Route::patch('corrective-actions/{corrective_action}', [CorrectiveActionController::class, 'update']);
    Route::delete('corrective-actions/{corrective_action}', [CorrectiveActionController::class, 'destroy']);
    Route::apiResource('orders', OrderController::class);
    Route::get('orders/{order}/samples', [SampleController::class, 'index']);
    Route::apiResource('samples', SampleController::class)->except(['index']);
    Route::post('samples/{sample}/results', [TestResultController::class, 'store']);
    Route::get('orders/{order}/results', [TestResultController::class, 'byOrder']);
    Route::post('orders/{order}/reports', [ReportController::class, 'generate']);
    Route::get('orders/{order}/reports', [ReportController::class, 'index']);
    Route::get('reports/{report}/download', [ReportController::class, 'download']);
    Route::get('reports/{report}/versions', [ReportController::class, 'versions']);
    Route::get('reports/{report}/pdf-link', [ReportController::class, 'pdfLink']);
    Route::post('reports/{report}/sign', [ReportController::class, 'sign']);
    Route::post('reports/{report}/submit-review', [ReportController::class, 'submitReview']);
    Route::post('reports/{report}/approve-review', [ReportController::class, 'approveReview']);
    Route::get('branding', [AppBrandingController::class, 'show']);
    Route::post('branding/logo', [AppBrandingController::class, 'uploadLogo']);
    Route::delete('branding/logo', [AppBrandingController::class, 'destroyLogo']);

    Route::get('report-pdf-templates', [ReportPdfTemplateController::class, 'index']);
    Route::put('report-pdf-templates/{report_pdf_template}', [ReportPdfTemplateController::class, 'update']);
    Route::get('report-form-definitions', [ReportFormDefinitionController::class, 'index']);
    Route::post('invoices/from-orders', [InvoiceController::class, 'fromOrders']);
    Route::get('invoices/eligible-bons-commande', [InvoiceController::class, 'eligibleBonsCommande']);
    Route::post('invoices/from-bons-commande', [InvoiceController::class, 'fromBonsCommande']);
    Route::get('invoices/unpaid', [InvoiceController::class, 'unpaid']);
    Route::get('invoices/{invoice}/pdf-link', [InvoiceController::class, 'pdfLink']);
    Route::post('invoices/{invoice}/send-email', [InvoiceController::class, 'sendEmail']);
    Route::post('invoices/{invoice}/send-reminder', [InvoiceController::class, 'sendReminder']);
    Route::apiResource('invoices', InvoiceController::class);
    Route::apiResource('quotes', QuoteController::class);
    Route::post('quotes/{id}/send-email', [QuoteController::class, 'sendEmail'])->whereNumber('id');
    Route::get('commercial-offerings/{commercialOffering}/stock-movements', [CommercialOfferingController::class, 'stockMovements']);
    Route::post('commercial-offerings/{commercialOffering}/stock-movements', [CommercialOfferingController::class, 'storeStockMovement']);
    Route::apiResource('commercial-offerings', CommercialOfferingController::class);
    Route::get('pdf/templates', [PdfController::class, 'templates']);
    Route::get('pdf/preview-link', [PdfController::class, 'previewLink']);
    Route::post('pdf/generate', [PdfController::class, 'generate']);
    Route::get('pdf/examples/{slug}', [ExamplePdfController::class, 'download']);
    Route::get('mail/templates', [MailController::class, 'templates']);
    Route::apiResource('mail-templates', MailTemplateController::class)->only(['index', 'store', 'update', 'destroy']);
    Route::get('mail/logs', [MailController::class, 'logs']);
    Route::post('mail/send', [MailController::class, 'send']);

    // LIMS BTP — Cadrage (Semaine 0) et exemples de calculs
    Route::get('cadrage', [CadrageController::class, 'show']);
    Route::put('cadrage', [CadrageController::class, 'update']);
    Route::get('btp-calculations/exemples', [BtpCalculationController::class, 'exemples']);
    Route::post('btp-calculations/calculer', [BtpCalculationController::class, 'calculer']);
    Route::post('btp-calculations/granulometry', [BtpCalculationController::class, 'granulometry']);
    Route::get('activity-logs', [ActivityLogController::class, 'index']);
    Route::get('stats/essais', [StatsController::class, 'essais']);
    Route::get('stats/dashboard', [StatsController::class, 'dashboard']);
    Route::get('stats/kpi', [StatsController::class, 'kpi']);
    Route::get('accounting/exports', [AccountingExportController::class, 'export']);

    Route::get('attachments', [AttachmentController::class, 'index']);
    Route::post('attachments', [AttachmentController::class, 'store']);
    Route::get('attachments/{attachment}/download', [AttachmentController::class, 'download']);
    Route::delete('attachments/{attachment}', [AttachmentController::class, 'destroy']);

    Route::get('commercial-links', [CommercialDocumentLinkController::class, 'index']);
    Route::post('commercial-links', [CommercialDocumentLinkController::class, 'store']);
    Route::delete('commercial-links/{commercial_document_link}', [CommercialDocumentLinkController::class, 'destroy']);

    Route::get('document-pdf-templates/options', [DocumentPdfTemplateController::class, 'options']);
    Route::get('document-pdf-templates', [DocumentPdfTemplateController::class, 'index']);
    Route::post('document-pdf-templates', [DocumentPdfTemplateController::class, 'store']);
    Route::get('document-pdf-templates/{document_pdf_template}', [DocumentPdfTemplateController::class, 'show']);
    Route::put('document-pdf-templates/{document_pdf_template}', [DocumentPdfTemplateController::class, 'update']);
    Route::delete('document-pdf-templates/{document_pdf_template}', [DocumentPdfTemplateController::class, 'destroy']);

    Route::get('document-status-definitions/document-types', [DocumentStatusDefinitionController::class, 'documentTypes']);
    Route::get('document-status-definitions', [DocumentStatusDefinitionController::class, 'index']);
    Route::post('document-status-definitions', [DocumentStatusDefinitionController::class, 'store']);
    Route::put('document-status-definitions/{document_status_definition}', [DocumentStatusDefinitionController::class, 'update']);
    Route::delete('document-status-definitions/{document_status_definition}', [DocumentStatusDefinitionController::class, 'destroy']);

    Route::get('extrafield-definitions', [ExtrafieldDefinitionController::class, 'index']);
    Route::post('extrafield-definitions', [ExtrafieldDefinitionController::class, 'store']);
    Route::put('extrafield-definitions/{extrafield_definition}', [ExtrafieldDefinitionController::class, 'update']);
    Route::delete('extrafield-definitions/{extrafield_definition}', [ExtrafieldDefinitionController::class, 'destroy']);
    Route::get('extrafield-values', [ExtrafieldValueController::class, 'index']);
    Route::put('extrafield-values', [ExtrafieldValueController::class, 'sync']);

    Route::get('module-settings/{module_key}', [ModuleSettingController::class, 'show']);
    Route::put('module-settings/{module_key}', [ModuleSettingController::class, 'update']);

    Route::get('currencies', [FxRateController::class, 'catalog']);
    Route::get('fx-rates', [FxRateController::class, 'show']);
    Route::get('fx-rates/settings', [FxRateController::class, 'settings']);
    Route::get('fx-rates/status', [FxRateController::class, 'status']);
    Route::post('fx-rates/refresh', [FxRateController::class, 'refresh']);

    // ── Actions par article & matériel requis ────────────────────────────────
    // Config catalogue interne — aucune page portail client n'y accède.
    Route::middleware('role:receptionnaire,responsable,laborantin,lab_technician,ingenieur,commercial')->group(function () {
        Route::get('articles/{article}/actions', [ArticleActionController::class, 'index']);
        Route::post('articles/{article}/actions', [ArticleActionController::class, 'store']);
        Route::put('articles/{article}/actions/{action}', [ArticleActionController::class, 'update']);
        Route::delete('articles/{article}/actions/{action}', [ArticleActionController::class, 'destroy']);
        Route::get('articles/{article}/equipment-requirements', [ArticleActionController::class, 'equipmentIndex']);
        Route::post('articles/{article}/equipment-requirements', [ArticleActionController::class, 'equipmentStore']);
        Route::delete('articles/{article}/equipment-requirements/{requirement}', [ArticleActionController::class, 'equipmentDestroy']);
        Route::get('articles/{article}/section-products', [ArticleSectionProductController::class, 'index']);
        Route::post('articles/{article}/section-products', [ArticleSectionProductController::class, 'store']);
        Route::patch('articles/{article}/section-products/{sectionProduct}', [ArticleSectionProductController::class, 'update']);
        Route::delete('articles/{article}/section-products/{sectionProduct}', [ArticleSectionProductController::class, 'destroy']);
        Route::put('articles/{article}/section-products', [ArticleSectionProductController::class, 'sync']);

        // ── Configuration des mesures par action ─────────────────────────────
        Route::get('articles/{article}/actions/{action}/measures', [ActionMeasureConfigController::class, 'index']);
        Route::post('articles/{article}/actions/{action}/measures', [ActionMeasureConfigController::class, 'store']);
        Route::put('articles/{article}/actions/{action}/measures/{measure}', [ActionMeasureConfigController::class, 'update']);
        Route::delete('articles/{article}/actions/{action}/measures/{measure}', [ActionMeasureConfigController::class, 'destroy']);
    });

    // ── Tâches de mission ────────────────────────────────────────────────────
    // Réservé au personnel interne (aucune de ces routes n'était protégée par un
    // rôle jusqu'ici — seul auth:sanctum s'appliquait, donc n'importe quel compte
    // authentifié, y compris un compte portail client externe, pouvait modifier/
    // supprimer des tâches internes). Même périmètre de rôles que le module
    // Réception (fonctionnellement adjacent) ; lab_admin passe toujours.
    Route::middleware('role:receptionnaire,responsable,laborantin,lab_technician,ingenieur')->group(function () {
        Route::get('mission-tasks/labo', [MissionTaskController::class, 'laboBoard']);
        Route::get('mission-tasks/terrain/history', [MissionTaskController::class, 'terrainHistory']);
        Route::get('mission-tasks/terrain/measures', [MissionTaskController::class, 'terrainMeasuresBoard']);
        Route::get('mobile-measure-submissions', [\App\Http\Controllers\Api\MobileMeasureSubmissionController::class, 'index']);
        Route::get('mission-tasks/terrain', [MissionTaskController::class, 'terrainBoard']);
        Route::get('mission-tasks', [MissionTaskController::class, 'index']);
        Route::post('mission-tasks/bulk-validate', [MissionTaskController::class, 'bulkValidate']);
        Route::get('mission-tasks/{task}', [MissionTaskController::class, 'show']);
        Route::put('mission-tasks/{task}', [MissionTaskController::class, 'update']);
        Route::get('mission-tasks/{task}/available-samples', [MissionTaskController::class, 'availableSamples']);
        Route::post('mission-tasks/{task}/samples', [MissionTaskController::class, 'attachSamples']);
        Route::delete('mission-tasks/{task}/samples/{sampleId}', [MissionTaskController::class, 'detachSample']);
        Route::post('mission-tasks/{task}/close-reception', [MissionTaskController::class, 'closeReception']);
        Route::post('mission-tasks/{task}/duplicate', [MissionTaskController::class, 'duplicate']);
        Route::post('mission-tasks/{task}/measures', [MissionTaskController::class, 'storeMeasures']);
        Route::post('mission-tasks/{task}/validate', [MissionTaskController::class, 'validate']);
        Route::delete('mission-tasks/{task}', [MissionTaskController::class, 'destroy']);
    });

    // ── Rapport BC ───────────────────────────────────────────────────────────
    Route::get('rapport-bc', [RapportBCController::class, 'index']);
    Route::get('rapport-bc/statuts', [RapportBCController::class, 'statuts']);
    Route::put('rapport-bc/statuts', [RapportBCController::class, 'updateStatutsConfig']);
    Route::get('rapport-bc/bons-commande', [RapportBCController::class, 'bcsWithRapports']);
    Route::get('rapport-bc/signaletique-options', [RapportBCController::class, 'signaletiqueOptions']);
    Route::get('rapport-bc/jalons', [RapportBCController::class, 'jalonOptions']);
    Route::get('rapport-bc/reference-preview', [RapportBCController::class, 'referencePreview']);
    Route::get('rapport-bc/by-task/{task}', [RapportBCController::class, 'byTask']);
    Route::post('mission-tasks/{task}/referencement', [RapportBCController::class, 'sendToReferencement']);
    Route::get('operations', [\App\Http\Controllers\Api\OperationsController::class, 'index']);
    Route::post('operations/blc', [\App\Http\Controllers\Api\OperationsController::class, 'transformerEnBlc']);
    // Module Facturation (lot 1) : rapports facturés / non facturés, attachement multi-devis.
    Route::get('facturation/rapports', [\App\Http\Controllers\Api\AttachementController::class, 'rapports']);
    // Module « Contrôle de béton » (lot A) : PV et éprouvettes, réception, liste d'écrasement.
    // Facturation / Recouvrement / Règlement : suivi des factures, chargés de recouvrement, règlements répartis sur plusieurs factures.
    Route::get('facturation/suivi/options', [\App\Http\Controllers\Api\RecouvrementController::class, 'options']);
    Route::get('facturation/suivi/factures', [\App\Http\Controllers\Api\RecouvrementController::class, 'factures']);
    Route::get('facturation/suivi/factures/{invoice}', [\App\Http\Controllers\Api\RecouvrementController::class, 'facture'])->whereNumber('invoice');
    Route::put('facturation/suivi/factures/{invoice}', [\App\Http\Controllers\Api\RecouvrementController::class, 'modifier'])->whereNumber('invoice');
    Route::get('recouvrement/factures', [\App\Http\Controllers\Api\RecouvrementController::class, 'recouvrement']);
    Route::post('recouvrement/affectation', [\App\Http\Controllers\Api\RecouvrementController::class, 'affecter']);
    Route::get('reglements-clients', [\App\Http\Controllers\Api\RecouvrementController::class, 'encaissements']);
    Route::post('reglements-clients', [\App\Http\Controllers\Api\RecouvrementController::class, 'encaisser']);
    Route::get('reglements-clients/a-regler', [\App\Http\Controllers\Api\RecouvrementController::class, 'aRegler']);
    Route::get('recouvrement/listes', [\App\Http\Controllers\Api\RecouvrementController::class, 'listes']);
    Route::post('recouvrement/listes', [\App\Http\Controllers\Api\RecouvrementController::class, 'listeStore']);
    Route::put('recouvrement/listes/{liste}', [\App\Http\Controllers\Api\RecouvrementController::class, 'listeUpdate'])->whereNumber('liste');
    // Module « Essai de compactage » : PV, points contrôlés, indice de compactage, rapports et circuit de validation.
    Route::get('compactage/options', [\App\Http\Controllers\Api\CompactageController::class, 'options']);
    Route::get('compactage/pvs', [\App\Http\Controllers\Api\CompactageController::class, 'index']);
    Route::post('compactage/pvs', [\App\Http\Controllers\Api\CompactageController::class, 'store']);
    Route::get('compactage/pvs/{pv}', [\App\Http\Controllers\Api\CompactageController::class, 'show'])->whereNumber('pv');
    Route::put('compactage/pvs/{pv}', [\App\Http\Controllers\Api\CompactageController::class, 'update'])->whereNumber('pv');
    Route::delete('compactage/pvs/{pv}', [\App\Http\Controllers\Api\CompactageController::class, 'destroy'])->whereNumber('pv');
    Route::get('compactage/rapports', [\App\Http\Controllers\Api\CompactageController::class, 'rapports']);
    Route::post('compactage/rapports/suivant', [\App\Http\Controllers\Api\CompactageController::class, 'suivant']);
    Route::post('compactage/pvs/{pv}/statut', [\App\Http\Controllers\Api\CompactageController::class, 'statut'])->whereNumber('pv');
    Route::get('compactage/commentaires', [\App\Http\Controllers\Api\CompactageController::class, 'commentaires']);
    Route::put('compactage/commentaires/{commentaire}', [\App\Http\Controllers\Api\CompactageController::class, 'commentaireUpdate'])->whereNumber('commentaire');
    // Module « Essai Proctor » : PV traités un par un ; son résultat (optimum) est repris par l'essai de compactage.
    Route::get('proctor/options', [\App\Http\Controllers\Api\ProctorController::class, 'options']);
    Route::get('proctor/pvs', [\App\Http\Controllers\Api\ProctorController::class, 'index']);
    Route::post('proctor/pvs', [\App\Http\Controllers\Api\ProctorController::class, 'store']);
    Route::get('proctor/pvs/{pv}', [\App\Http\Controllers\Api\ProctorController::class, 'show'])->whereNumber('pv');
    Route::get('proctor/pvs/{pv}/resultat', [\App\Http\Controllers\Api\ProctorController::class, 'resultat'])->whereNumber('pv');
    Route::put('proctor/pvs/{pv}', [\App\Http\Controllers\Api\ProctorController::class, 'update'])->whereNumber('pv');
    Route::delete('proctor/pvs/{pv}', [\App\Http\Controllers\Api\ProctorController::class, 'destroy'])->whereNumber('pv');
    Route::get('beton/options', [\App\Http\Controllers\Api\BetonController::class, 'options']);
    Route::get('beton/pvs', [\App\Http\Controllers\Api\BetonController::class, 'index']);
    Route::post('beton/pvs', [\App\Http\Controllers\Api\BetonController::class, 'store']);
    Route::get('beton/pvs/{pv}', [\App\Http\Controllers\Api\BetonController::class, 'show'])->whereNumber('pv');
    Route::put('beton/pvs/{pv}', [\App\Http\Controllers\Api\BetonController::class, 'update'])->whereNumber('pv');
    Route::put('beton/pvs/{pv}/reception', [\App\Http\Controllers\Api\BetonController::class, 'reception'])->whereNumber('pv');
    Route::delete('beton/pvs/{pv}', [\App\Http\Controllers\Api\BetonController::class, 'destroy'])->whereNumber('pv');
    Route::get('beton/ecrasement', [\App\Http\Controllers\Api\BetonController::class, 'ecrasement']);
    Route::post('beton/ecrasement', [\App\Http\Controllers\Api\BetonController::class, 'saisir']);
    Route::get('beton/commentaires', [\App\Http\Controllers\Api\BetonController::class, 'commentairesIndex']);
    Route::get('beton/rapports', [\App\Http\Controllers\Api\BetonController::class, 'rapportsIndex']);
    Route::post('beton/rapports/statut-suivant', [\App\Http\Controllers\Api\BetonController::class, 'rapportsSuivant']);
    Route::get('beton/rapports/{rapport}', [\App\Http\Controllers\Api\BetonController::class, 'rapportShow'])->whereNumber('rapport');
    Route::put('beton/rapports/{rapport}', [\App\Http\Controllers\Api\BetonController::class, 'rapportUpdate'])->whereNumber('rapport');
    Route::post('beton/rapports/{rapport}/regenerer', [\App\Http\Controllers\Api\BetonController::class, 'rapportRegenerer'])->whereNumber('rapport');
    Route::post('beton/rapports/{rapport}/statut', [\App\Http\Controllers\Api\BetonController::class, 'rapportStatut'])->whereNumber('rapport');
    Route::put('beton/rapports/{rapport}/resultats', [\App\Http\Controllers\Api\BetonController::class, 'rapportResultats'])->whereNumber('rapport');
    Route::post('beton/reception/valider', [\App\Http\Controllers\Api\BetonController::class, 'receptionValider']);
    Route::get('beton/signataires', [\App\Http\Controllers\Api\BetonController::class, 'signatairesShow']);
    Route::put('beton/signataires', [\App\Http\Controllers\Api\BetonController::class, 'signatairesUpdate']);
    Route::get('circuits/{module}', [\App\Http\Controllers\Api\CircuitController::class, 'show'])->whereIn('module', ['beton', 'compactage', 'rapport_bc']);
    Route::put('circuits/{module}', [\App\Http\Controllers\Api\CircuitController::class, 'update'])->whereIn('module', ['beton', 'compactage', 'rapport_bc']);
    Route::get('beton/referentiels', [\App\Http\Controllers\Api\BetonController::class, 'referentielsIndex']);
    Route::post('beton/referentiels', [\App\Http\Controllers\Api\BetonController::class, 'referentielStore']);
    Route::put('beton/referentiels/{referentiel}', [\App\Http\Controllers\Api\BetonController::class, 'referentielUpdate'])->whereNumber('referentiel');
    Route::delete('beton/referentiels/{referentiel}', [\App\Http\Controllers\Api\BetonController::class, 'referentielDestroy'])->whereNumber('referentiel');
    Route::get('beton/recap', [\App\Http\Controllers\Api\BetonController::class, 'recap']);
    Route::get('beton/lieux-prelevement', [\App\Http\Controllers\Api\BetonController::class, 'lieuxPrelevement']);
    Route::post('beton/commentaires', [\App\Http\Controllers\Api\BetonController::class, 'commentaireStore']);
    Route::put('beton/commentaires/{commentaire}', [\App\Http\Controllers\Api\BetonController::class, 'commentaireUpdate'])->whereNumber('commentaire');
    Route::delete('beton/commentaires/{commentaire}', [\App\Http\Controllers\Api\BetonController::class, 'commentaireDestroy'])->whereNumber('commentaire');
    Route::get('beton/lieux', [\App\Http\Controllers\Api\BetonController::class, 'lieuxIndex']);
    Route::post('beton/lieux', [\App\Http\Controllers\Api\BetonController::class, 'lieuStore']);
    Route::put('beton/lieux/{lieu}', [\App\Http\Controllers\Api\BetonController::class, 'lieuUpdate'])->whereNumber('lieu');
    Route::delete('beton/lieux/{lieu}', [\App\Http\Controllers\Api\BetonController::class, 'lieuDestroy'])->whereNumber('lieu');
    Route::get('attachements/preparer', [\App\Http\Controllers\Api\AttachementController::class, 'preparer']);
    Route::post('attachements', [\App\Http\Controllers\Api\AttachementController::class, 'store']);
    // Module Facturation (lot 2) : suivi des attachements (statuts, agent, modification, historique).
    Route::get('attachements', [\App\Http\Controllers\Api\AttachementController::class, 'index']);
    // Module Facturation (lot 3) : transformer des attachements en facture.
    Route::get('attachements/facture/preparer', [\App\Http\Controllers\Api\AttachementController::class, 'preparerFacture']);
    Route::post('attachements/facture', [\App\Http\Controllers\Api\AttachementController::class, 'facturer']);
    Route::get('attachements/{bonLivraison}', [\App\Http\Controllers\Api\AttachementController::class, 'show'])->whereNumber('bonLivraison');
    Route::get('attachements/{bonLivraison}/edition', [\App\Http\Controllers\Api\AttachementController::class, 'edition'])->whereNumber('bonLivraison');
    Route::put('attachements/{bonLivraison}', [\App\Http\Controllers\Api\AttachementController::class, 'update'])->whereNumber('bonLivraison');
    Route::post('attachements/{bonLivraison}/statut', [\App\Http\Controllers\Api\AttachementController::class, 'statut'])->whereNumber('bonLivraison');
    Route::put('attachements/{bonLivraison}/references', [\App\Http\Controllers\Api\AttachementController::class, 'references'])->whereNumber('bonLivraison');
    Route::get('rapport-bc/bons-commande/{bonCommande}/taches', [RapportBCController::class, 'bcTaches']);
    Route::get('rapport-bc/bons-commande/{bonCommande}', [RapportBCController::class, 'indexByBc']);
    Route::post('rapport-bc/bons-commande/{bonCommande}', [RapportBCController::class, 'store']);
    Route::get('rapport-bc/{rapportBC}', [RapportBCController::class, 'show']);
    Route::put('rapport-bc/{rapportBC}', [RapportBCController::class, 'update']);
    Route::delete('rapport-bc/{rapportBC}', [RapportBCController::class, 'destroy']);
    Route::get('rapport-bc/{rapportBC}/recap', [RapportBCController::class, 'recap']);
    Route::post('rapport-bc/{rapportBC}/referencer', [RapportBCController::class, 'referencer']);
    Route::get('rapport-bc/{rapportBC}/page-garde', [RapportBCController::class, 'pageGarde']);
    Route::get('rapport-bc/{rapportBC}/final-pdf', [RapportBCController::class, 'finalPdf']);
    Route::get('rapport-bc/{rapportBC}/suivis', [RapportBCController::class, 'listSuivis']);
    Route::post('rapport-bc/{rapportBC}/suivis', [RapportBCController::class, 'addSuivi']);
    Route::post('rapport-bc/{rapportBC}/request-validation', [RapportBCController::class, 'requestValidation']);
    Route::post('rapport-bc/{rapportBC}/versions', [RapportBCController::class, 'uploadVersion']);
    Route::post('rapport-bc/{rapportBC}/taches/{task}/mesures-pdf', [RapportBCController::class, 'addTaskMeasurementsPdf']);
    Route::get('rapport-bc/{rapportBC}/versions/{version}/download', [RapportBCController::class, 'downloadVersion']);
    Route::delete('rapport-bc/{rapportBC}/versions/{version}', [RapportBCController::class, 'destroyVersion']);

    // ── Planning & stock ─────────────────────────────────────────────────────
    Route::middleware('role:receptionnaire,responsable,laborantin,lab_technician,ingenieur')->group(function () {
        Route::get('planning/overview', [PlanningController::class, 'overview']);
        Route::get('planning/humans', [PlanningController::class, 'humansIndex']);
        Route::post('planning/humans', [PlanningController::class, 'humansStore']);
        Route::delete('planning/humans/{id}', [PlanningController::class, 'humansDestroy']);
        Route::get('planning/equipments', [PlanningController::class, 'equipmentsIndex']);
        Route::post('planning/equipments', [PlanningController::class, 'equipmentsStore']);
        Route::delete('planning/equipments/{id}', [PlanningController::class, 'equipmentsDestroy']);
        Route::get('planning/stock/personnel', [PlanningController::class, 'stockPersonnelIndex']);
        Route::post('planning/stock/personnel', [PlanningController::class, 'stockPersonnelStore']);
        Route::delete('planning/stock/personnel/{id}', [PlanningController::class, 'stockPersonnelDestroy']);
        Route::get('planning/stock/equipment', [PlanningController::class, 'stockEquipmentIndex']);
        Route::post('planning/stock/equipment', [PlanningController::class, 'stockEquipmentStore']);
        Route::delete('planning/stock/equipment/{id}', [PlanningController::class, 'stockEquipmentDestroy']);
    });

    // ── Ordres de mission ────────────────────────────────────────────────────
    Route::get('ordres-mission', [OrdreMissionController::class, 'index']);
    Route::get('ordres-mission/planning', [OrdreMissionController::class, 'planning']);
    Route::get('ordres-mission/{ordre_mission}', [OrdreMissionController::class, 'show']);
    Route::put('ordres-mission/{ordre_mission}', [OrdreMissionController::class, 'update']);
    Route::delete('ordres-mission/{ordre_mission}', [OrdreMissionController::class, 'destroy']);
    Route::post('ordres-mission/{ordre_mission}/lignes', [OrdreMissionController::class, 'storeLigne']);
    Route::post('ordres-mission/{ordre_mission}/lignes/batch', [OrdreMissionController::class, 'storeLignesBatch']);
    Route::put('ordres-mission/{ordre_mission}/lignes', [OrdreMissionController::class, 'updateLignes']);
    Route::put('ordres-mission/{ordre_mission}/lignes/{ligne}', [OrdreMissionController::class, 'updateLigne']);
    Route::delete('ordres-mission/{ordre_mission}/lignes/{ligne}', [OrdreMissionController::class, 'destroyLigne']);
    Route::get('ordres-mission/{ordre_mission}/frais', [OrdreMissionController::class, 'fraisIndex']);
    Route::post('ordres-mission/{ordre_mission}/frais', [OrdreMissionController::class, 'fraisStore']);
    Route::put('ordres-mission/{ordre_mission}/frais/{frais}', [OrdreMissionController::class, 'fraisUpdate']);
    Route::delete('ordres-mission/{ordre_mission}/frais/{frais}', [OrdreMissionController::class, 'fraisDestroy']);
    Route::get('bons-commande/{bon_commande}/ordres-mission-jalons', [OrdreMissionController::class, 'getBonCommandeLignesForGeneration']);
    Route::post('bons-commande/{bon_commande}/generate-ordres-mission', [OrdreMissionController::class, 'generateFromBC']);

    // ── Notes de frais ───────────────────────────────────────────────────────
    // ⚠️ Aucune de ces routes n'est protégée par un rôle (données financières +
    // pièces jointes accessibles à tout compte authentifié, y compris portail
    // client externe). Repéré pendant l'audit sécurité mais NON corrigé ici :
    // les tests existants (ExpenseLineCrudTest, FraisDeplacementExpenseUnificationTest)
    // utilisent un user sans rôle explicite (rôle par défaut de la factory =
    // "client"), ce qui suggère un périmètre d'accès métier plus large que celui
    // de mission-tasks/réception — à clarifier avec le métier avant de restreindre.
    Route::get('expense-reports/eligible-oms', [ExpenseReportController::class, 'eligibleOrdresMission']);
    Route::get('expense-reports', [ExpenseReportController::class, 'index']);
    Route::post('expense-reports', [ExpenseReportController::class, 'store']);
    Route::get('expense-reports/{expenseReport}', [ExpenseReportController::class, 'show']);
    Route::put('expense-reports/{expenseReport}', [ExpenseReportController::class, 'update']);
    Route::post('expense-reports/{expenseReport}/send-email', [ExpenseReportController::class, 'sendEmail']);
    Route::delete('expense-reports/{expenseReport}', [ExpenseReportController::class, 'destroy']);
    Route::post('expense-reports/{expenseReport}/lines', [ExpenseReportController::class, 'storeLine']);
    Route::put('expense-reports/{expenseReport}/lines/{line}', [ExpenseReportController::class, 'updateLine']);
    Route::delete('expense-reports/{expenseReport}/lines/{line}', [ExpenseReportController::class, 'destroyLine']);
    Route::post('expense-reports/{expenseReport}/lines/{line}/receipt', [ExpenseReportController::class, 'uploadLineReceipt']);
    Route::get('expense-reports/{expenseReport}/lines/{line}/receipt', [ExpenseReportController::class, 'downloadLineReceipt']);
    Route::delete('expense-reports/{expenseReport}/lines/{line}/receipt', [ExpenseReportController::class, 'deleteLineReceipt']);

    // App mobile terrain — données limitées aux missions du compte connecté.
    Route::prefix('mobile/terrain')->group(function () {
        Route::get('calendar', [MobileTerrainController::class, 'calendar']);
        Route::get('tasks', [MobileTerrainController::class, 'tasks']);
        Route::get('tasks/{task}', [MobileTerrainController::class, 'task'])->whereNumber('task');
        Route::patch('tasks/{task}/status', [MobileTerrainController::class, 'updateTaskStatus'])->whereNumber('task');
        Route::patch('tasks/{task}/notes', [MobileTerrainController::class, 'updateTaskNotes'])->whereNumber('task');
        Route::put('tasks/{task}/samples', [MobileTerrainController::class, 'updateTaskSamples'])->whereNumber('task');
        Route::get('tasks/{task}/pv-numbers', [MobileTerrainController::class, 'taskPvNumbers'])->whereNumber('task');
        Route::post('tasks/{task}/pv-numbers', [MobileTerrainController::class, 'addTaskPvNumber'])->whereNumber('task');
        Route::delete('tasks/{task}/pv-numbers', [MobileTerrainController::class, 'removeTaskPvNumber'])->whereNumber('task');
        Route::get('expense-options', [MobileTerrainController::class, 'expenseOptions']);
        Route::get('expense-reports', [MobileTerrainController::class, 'expenses']);
        Route::post('expense-reports', [MobileTerrainController::class, 'storeExpense']);
        Route::post('expense-reports/standalone', [MobileTerrainController::class, 'storeStandaloneExpense']);
        Route::post('expense-reports/{expenseReport}/lines', [MobileTerrainController::class, 'storeExpenseLine'])->whereNumber('expenseReport');
        Route::post('expense-reports/{expenseReport}/lines/{line}/photo', [MobileTerrainController::class, 'uploadExpenseLinePhoto'])->whereNumber('expenseReport')->whereNumber('line');
        Route::get('expense-reports/{expenseReport}/lines/{line}/photo', [MobileTerrainController::class, 'downloadExpenseLinePhoto'])->whereNumber('expenseReport')->whereNumber('line');
        Route::post('expense-reports/{expenseReport}/submit', [MobileTerrainController::class, 'submitExpense'])->whereNumber('expenseReport');
    });

    Route::prefix('mobile/task-forms')->group(function () {
        Route::get('/', [TaskTestFormController::class, 'indexAll']);
        Route::get('tasks/{task}', [TaskTestFormController::class, 'index'])->whereNumber('task');
        Route::put('tasks/{task}/types/{testType}', [TaskTestFormController::class, 'save'])->whereNumber('task')->whereNumber('testType');
        Route::post('tasks/{task}/types/{testType}/submit', [TaskTestFormController::class, 'submit'])->whereNumber('task')->whereNumber('testType');
        Route::post('tasks/{task}/types/{testType}/review', [TaskTestFormController::class, 'review'])->whereNumber('task')->whereNumber('testType');
        Route::post('tasks/{task}/types/{testType}/photos', [TaskTestFormController::class, 'uploadPhoto'])->whereNumber('task')->whereNumber('testType');
        Route::get('tasks/{task}/types/{testType}/report.docx', [TaskTestFormController::class, 'downloadWord'])->whereNumber('task')->whereNumber('testType');
        Route::get('tasks/{task}/types/{testType}/report.xlsx', [TaskTestFormController::class, 'downloadExcel'])->whereNumber('task')->whereNumber('testType');
        Route::get('photos/{photo}', [TaskTestFormController::class, 'downloadPhoto'])->whereNumber('photo');
        Route::delete('photos/{photo}', [TaskTestFormController::class, 'deletePhoto'])->whereNumber('photo');
    });

    // Journal d'audit mobile (geolocalisation) — POST ouvert a tout compte authentifie
    // (chacun journalise ses propres actions) ; GET reserve aux admins labo dans le
    // controleur (memes conventions que /settings/journaux).
    Route::prefix('mobile/audit-logs')->group(function () {
        Route::post('/', [MobileAuditLogController::class, 'store']);
        Route::get('/', [MobileAuditLogController::class, 'index']);
    });

    // App mobile laboratoire / terrain — dossiers (mesures + photos)
    Route::prefix('mobile/dossiers')->group(function () {
        Route::get('{kind}/{id}/measure-forms', [MobileDossierController::class, 'measureForms'])
            ->where('kind', 'order|site')
            ->whereNumber('id');
        Route::post('{kind}/{id}/measure-submissions', [MobileDossierController::class, 'storeMeasureSubmission'])
            ->where('kind', 'order|site')
            ->whereNumber('id');
        Route::get('{kind}/{id}/photos', [MobileDossierController::class, 'photos'])
            ->where('kind', 'order|site')
            ->whereNumber('id');
        Route::post('{kind}/{id}/photos', [MobileDossierController::class, 'storePhotoMeta'])
            ->where('kind', 'order|site')
            ->whereNumber('id');
    });
    // ── v1.2.0 — Menu RÉCEPTION (échantillons FOLD) ──────────────────────────
    Route::prefix('v1')->group(function () {
        Route::get('lab/reception/attendus', [LabReceptionController::class, 'attendus']);
        Route::get('lab/reception/stats',    [LabReceptionController::class, 'stats']);
        Route::get('lab/reception/jalons-recus', [LabReceptionController::class, 'jalonsRecus']);
        Route::post('lab/reception/receive-from-line', [SampleReceptionController::class, 'receiveFromLine'])
            ->middleware('role:receptionnaire,responsable,laborantin,lab_technician,ingenieur');
        Route::post('lab/reception/receive-batch-from-line', [SampleReceptionController::class, 'receiveBatchFromLine'])
            ->middleware('role:receptionnaire,responsable,laborantin,lab_technician,ingenieur');
        Route::get('lab/reception/cancellations', [SampleReceptionController::class, 'lineCancellations'])
            ->middleware('role:receptionnaire,responsable,laborantin,lab_technician,ingenieur,lab_admin');
        Route::get('samples',                 [SampleReceptionController::class, 'index']);
        Route::get('samples/stats',           [SampleReceptionController::class, 'stats']);
        Route::get('samples/search',          [SampleReceptionController::class, 'searchByFold']);
        Route::get('samples/{sample}',        [SampleReceptionController::class, 'show'])->whereNumber('sample');
        Route::get('samples/{sample}/label',  [SampleReceptionController::class, 'labelData'])->whereNumber('sample');
        Route::get('samples/{sample}/photo',  [SampleReceptionController::class, 'downloadPhoto'])->whereNumber('sample');
        Route::post('samples',                [SampleReceptionController::class, 'store'])
            ->middleware('role:lab_technician,receptionnaire,laborantin,ingenieur');
        Route::post('samples/{sample}/photo', [SampleReceptionController::class, 'uploadPhoto'])
            ->middleware('role:receptionnaire,responsable,laborantin,lab_technician,ingenieur')->whereNumber('sample');
        Route::put('samples/{sample}',        [SampleReceptionController::class, 'update'])->whereNumber('sample');
        Route::delete('samples/{sample}',     [SampleReceptionController::class, 'destroy'])
            ->middleware('role:responsable,receptionnaire')->whereNumber('sample');
        Route::patch('samples/{sample}/cancel', [SampleReceptionController::class, 'cancel'])
            ->middleware('role:receptionnaire,responsable,laborantin,lab_technician,ingenieur')->whereNumber('sample');
        Route::patch('samples/{sample}/receive',     [SampleReceptionController::class, 'receive'])
            ->middleware('role:receptionnaire,responsable,laborantin')->whereNumber('sample');
        Route::patch('samples/{sample}/start-test',  [SampleReceptionController::class, 'startTest'])
            ->middleware('role:laborantin,responsable')->whereNumber('sample');
        Route::patch('samples/{sample}/complete',    [SampleReceptionController::class, 'complete'])
            ->middleware('role:laborantin,responsable')->whereNumber('sample');
        Route::patch('samples/{sample}/reject',      [SampleReceptionController::class, 'reject'])
            ->middleware('role:responsable')->whereNumber('sample');
        Route::get('samples/{sample}/history',       [SampleReceptionController::class, 'history'])->whereNumber('sample');
        Route::patch('samples/{sample}/change-status', [SampleReceptionController::class, 'changeStatus'])
            ->middleware('role:receptionnaire,responsable,laborantin,lab_technician,ingenieur,lab_admin')->whereNumber('sample');
    });

    // ── Recherche globale & tags ──────────────────────────────────────────────
    // Cherche parmi TOUS les clients (nom, ICE, email) et documents commerciaux :
    // fuite de données inter-clients si un compte portail externe y accédait.
    Route::middleware('role:receptionnaire,responsable,laborantin,lab_technician,ingenieur,commercial')->group(function () {
        Route::get('global-search', [GlobalSearchController::class, 'search']);
        Route::get('tags', [TagController::class, 'index']);
        Route::post('tags/sync', [TagController::class, 'sync']);
        Route::get('tags/entity', [TagController::class, 'forEntity']);
    });

    // ── v1.2.0 — Multi-agences labo (standalone) ─────────────────────────────
    Route::get('agences', [AgencyController::class, 'indexStandalone']);
    Route::post('agences', [AgencyController::class, 'storeStandalone']);
    Route::get('agences/{id}', [AgencyController::class, 'showStandalone'])->whereNumber('id');
    Route::put('agences/{id}', [AgencyController::class, 'updateStandalone'])->whereNumber('id');
    Route::delete('agences/{id}', [AgencyController::class, 'destroyStandalone'])->whereNumber('id');
    Route::post('agences/{id}/assign-user', [AgencyController::class, 'assignUser'])->whereNumber('id');
    Route::get('agences/{id}/users', [AgencyController::class, 'agencyUsers'])->whereNumber('id');

    // ── v1.2.0 — Rapports labo ───────────────────────────────────────────────
    Route::get('lab-reports', [LabReportController::class, 'index']);
    Route::post('lab-reports', [LabReportController::class, 'store']);
    Route::get('lab-reports/{id}', [LabReportController::class, 'show'])->whereNumber('id');
    Route::put('lab-reports/{id}', [LabReportController::class, 'update'])->whereNumber('id');
    Route::delete('lab-reports/{id}', [LabReportController::class, 'destroy'])->whereNumber('id');
    Route::post('lab-reports/{id}/transition', [LabReportController::class, 'transition'])->whereNumber('id');
    Route::post('lab-reports/{id}/sections', [LabReportController::class, 'addSection'])->whereNumber('id');
    Route::put('lab-reports/{id}/sections/{sid}', [LabReportController::class, 'updateSection'])
        ->whereNumber('id')->whereNumber('sid');
    Route::delete('lab-reports/{id}/sections/{sid}', [LabReportController::class, 'removeSection'])
        ->whereNumber('id')->whereNumber('sid');

    // ── v1.2.0 — Compositions d'articles ────────────────────────────────────
    Route::middleware('role:receptionnaire,responsable,laborantin,lab_technician,ingenieur,commercial')->group(function () {
        Route::get('articles/{articleId}/compositions', [ArticleCompositionController::class, 'index'])
            ->whereNumber('articleId');
        Route::post('articles/{articleId}/compositions', [ArticleCompositionController::class, 'store'])
            ->whereNumber('articleId');
        Route::post('articles/{articleId}/compositions/reorder', [ArticleCompositionController::class, 'reorder'])
            ->whereNumber('articleId');
        Route::put('articles/{articleId}/compositions/{id}', [ArticleCompositionController::class, 'update'])
            ->whereNumber('articleId')->whereNumber('id');
        Route::delete('articles/{articleId}/compositions/{id}', [ArticleCompositionController::class, 'destroy'])
            ->whereNumber('articleId')->whereNumber('id');
    });
});

Route::middleware('signed')->group(function () {
    Route::get('invoices/{invoice}/pdf', [InvoiceController::class, 'signedPdf'])
        ->name('invoice.pdf.signed');
    Route::get('reports/{report}/pdf', [ReportController::class, 'signedPdf'])
        ->name('report.pdf.signed');
    Route::get('pdf/preview/{type}/{id}/{template_id}', [PdfController::class, 'signedGenerate'])
        ->where('template_id', '[0-9]+')
        ->whereNumber('id')
        ->name('commercial.pdf.signed');
});
