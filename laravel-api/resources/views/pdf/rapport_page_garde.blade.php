<!DOCTYPE html>
<html lang="fr">
<head>
    <meta charset="UTF-8">
    <title>Page de garde {{ $rapport->reference_rapport ?: $rapport->numero }}</title>
    <style>
        @page { margin: 22px 30px 26px 30px; }
        body { font-family: DejaVu Sans, sans-serif; font-size: 10.5px; color: #111827; }
        .head { text-align: center; border-bottom: 1px solid #9ca3af; padding-bottom: 8px; }
        .head img { max-height: 70px; max-width: 520px; }
        h1 { text-align: center; font-size: 22px; letter-spacing: 1px; margin: 14px 0 4px; }
        h2 { text-align: center; font-size: 13px; margin: 8px 0 18px; text-transform: uppercase; }
        .type { text-align: center; font-size: 9.5px; color: #6b7280; margin-top: -10px; margin-bottom: 14px; }
        table.layout { width: 100%; border-collapse: collapse; }
        td.sign { width: 34%; vertical-align: top; border-right: 2px solid #ea7a1e; padding-right: 10px; }
        td.infos { vertical-align: top; padding-left: 22px; }
        .sign-block { text-align: center; margin-bottom: 26px; }
        .sign-title { font-weight: bold; font-size: 10px; }
        .sign-space { height: 70px; border: 1px dashed #d1d5db; margin-top: 6px; }
        table.ref { width: 100%; border-collapse: collapse; margin-top: 10px; }
        table.ref td { padding: 9px 4px; vertical-align: top; font-size: 11px; }
        table.ref td.l { width: 38%; font-weight: bold; }
        table.ref td.c { width: 4%; }
        .pages { margin-top: 6px; font-size: 10px; }
        .warn { margin-top: 26px; border-top: 1px solid #111827; padding-top: 4px; font-size: 8px; color: #374151; }
        .warn b { font-size: 8.5px; }
    </style>
</head>
<body>
@php
    $bc = $rapport->bonCommande;
    $om = $rapport->ordreMission;
    $client = $om?->client ?? $bc?->client;
    $site = $om?->site ?? $bc?->dossier?->site;
    $entreprise = $bc?->dossier?->entreprise_chantier ?: $client?->name;
    $isInSitu = $rapport->page_garde_type === 'in_situ';
    $sousTitre = $rapport->titre ?: ($rapport->jalon_label ?: $rapport->jalonArticle?->libelle);
@endphp

<div class="head">
    @if(!empty($brandingLogoDataUri))
        <img src="{{ $brandingLogoDataUri }}" alt="Logo">
    @endif
</div>

<h1>RAPPORT D'ESSAIS</h1>
@if($sousTitre)
<h2>{{ $sousTitre }}</h2>
@endif
<div class="type">{{ $isInSitu ? 'Essais in situ' : 'Essais de laboratoire' }}</div>

<table class="layout">
    <tr>
        <td class="sign">
            <div class="sign-block">
                <div class="sign-title">Direction</div>
                <div class="sign-space"></div>
            </div>
            <div class="sign-block">
                <div class="sign-title">Responsable Activité Contrôle &amp; Pilotage Technique</div>
                <div class="sign-space"></div>
            </div>
            <div class="sign-block">
                <div class="sign-title">Chef Division Laboratoire</div>
                <div class="sign-space"></div>
            </div>
        </td>
        <td class="infos">
            <table class="ref">
                <tr><td class="l">Référence rapport</td><td class="c">:</td><td>{{ $rapport->reference_rapport ?: '—' }}</td></tr>
                <tr><td class="l">Référence laboratoire</td><td class="c">:</td><td>{{ $rapport->reference_labo ?: '—' }}</td></tr>
                @if($rapport->numero_pv)
                <tr><td class="l">Numéro PV</td><td class="c">:</td><td>{{ $rapport->numero_pv }}</td></tr>
                @endif
                <tr><td class="l">Date d'émission</td><td class="c">:</td><td>{{ now()->format('d/m/Y') }}</td></tr>
                <tr><td class="l">Client</td><td class="c">:</td><td>{{ $client?->name ?? '—' }}</td></tr>
                <tr><td class="l">Chantier</td><td class="c">:</td><td>{{ $site?->name ?? '—' }}</td></tr>
                <tr><td class="l">Entreprise</td><td class="c">:</td><td>{{ $entreprise ?: '—' }}</td></tr>
                @if($rapport->chargeAffaires)
                <tr><td class="l">Chargé d'affaires</td><td class="c">:</td><td>{{ $rapport->chargeAffaires->name }}</td></tr>
                @endif
            </table>
            @if($totalPages)
            <div class="pages">Ce document comprend {{ $totalPages }} pages.</div>
            @endif
        </td>
    </tr>
</table>

<div class="warn">
    <b>AVERTISSEMENT :</b><br>
    - La reproduction de ce document n'est autorisée que sous sa forme intégrale.<br>
    - Les résultats ne se rapportent qu'aux éléments soumis à l'essai.<br>
    - Toute réclamation relative aux résultats doit être faite par écrit dans un délai de 20 jours à compter de la livraison du rapport.
</div>
</body>
</html>
