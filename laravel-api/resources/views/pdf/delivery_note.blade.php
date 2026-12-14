<!DOCTYPE html>
<html lang="fr">
<head>
    <meta charset="UTF-8">
    <title>Bon de livraison {{ $bonLivraison->numero }}</title>
    <style>
        body { font-family: DejaVu Sans, sans-serif; font-size: 11px; }
        h1 { font-size: 16px; }
        table { width: 100%; border-collapse: collapse; margin-top: 15px; }
        th, td { border: 1px solid #333; padding: 6px; text-align: left; }
        th { background: #eee; }
        .meta { margin: 5px 0; color: #555; }
        .text-right { text-align: right; }
    </style>
</head>
<body>
@php extract(\App\Support\AppBranding::commercialLayoutViewVars($layoutConfig ?? [])); @endphp
@php
    $currencyLabel = $currencyLabel ?? 'DH';
    $fmt = fn ($n) => number_format((float) $n, 2, ',', ' ');
    $bc = $bonLivraison->bonCommande;
@endphp
    @include('pdf.partials.branding-header', ['layoutConfig' => $layoutConfig ?? [], 'brandingLogoDataUri' => $brandingLogoDataUri ?? null])
@php
    $jalonLines = $bonLivraison->lignes->filter(fn ($l) => !empty($l->jalon_key));
@endphp
@if($jalonLines->isNotEmpty())
@php
    $dossier = $bonLivraison->dossier;
    $client = $bonLivraison->client;
    $affaire = $dossier?->site?->name ?: ($dossier?->titre ?: '—');
    $centre = $bonLivraison->centreGroup?->name;
    $livrables = $jalonLines->groupBy(fn ($l) => trim((string) $l->libelle))->map(function ($lines, $libelle) {
        $qty = $lines->sum(fn ($l) => (float) $l->quantite_livree);
        $refs = $lines->map(function ($l) {
            $q = (float) $l->quantite_livree;
            $u = $l->unite ?: 'U';
            return trim(($l->reference ?: '—').'..'.(fmod($q, 1.0) == 0.0 ? (int) $q : $q).$u);
        })->implode(' / ');
        return ['libelle' => $libelle, 'refs' => $refs, 'qty' => fmod($qty, 1.0) == 0.0 ? (int) $qty : $qty];
    });
@endphp
    <style>
        .blc td, .blc th { border: 1px solid #333; padding: 7px; font-size: 10.5px; vertical-align: top; }
        .blc th { background: #d1d5db; text-align: center; }
        .box { border: 1px solid #333; padding: 10px; margin-top: 12px; }
        .lbl { font-weight: bold; }
    </style>
    <table style="margin-top: 8px; border: none;">
        <tr>
            <td style="border: 1px solid #333; width: 55%; font-size: 15px; font-weight: bold; padding: 12px;">BON DE LIVRAISON N° {{ $bonLivraison->numero }}</td>
            <td style="border: none; padding-left: 20px;">{{ $centre ? $centre.', le' : 'Le' }} <strong>{{ $bonLivraison->date_livraison?->format('d/m/Y') ?? now()->format('d/m/Y') }}</strong></td>
        </tr>
    </table>
    <table style="border: none; margin-top: 10px;">
        <tr>
            <td style="border: none; width: 40%;"></td>
            <td style="border: 1px solid #333; text-align: center; padding: 18px; font-weight: bold;">{{ $client?->name ?? '—' }}</td>
        </tr>
    </table>
    <table class="blc">
        <tr><td colspan="2"><span class="lbl">Affaire :</span> {{ $affaire }}</td></tr>
        <tr>
            <td style="width: 50%;"><span class="lbl">Code client :</span> {{ $client?->prolab_code ?: ($client?->id ? 'CL-'.$client->id : '—') }}</td>
            <td><span class="lbl">Service émetteur :</span> {{ $centre ?? '' }}</td>
        </tr>
        <tr>
            <td><span class="lbl">Commande N° :</span> {{ $bc?->numero ?? '—' }}</td>
            <td><span class="lbl">Initiateur :</span> {{ $bonLivraison->createur?->name ?? '—' }}</td>
        </tr>
    </table>
    <table class="blc">
        <thead><tr><th style="width: 34%;">Livrables</th><th>Références</th><th style="width: 14%;">Quantité</th></tr></thead>
        <tbody>
        @foreach($livrables as $l)
            <tr><td>{{ $l['libelle'] }}</td><td>{{ $l['refs'] }}</td><td style="text-align: center;">{{ $l['qty'] }}</td></tr>
        @endforeach
        </tbody>
    </table>
    <table class="blc">
        <tr>
            <td style="width: 50%;"><span class="lbl">Transmis par :</span> {{ $bonLivraison->createur?->name ?? '' }}</td>
            <td><span class="lbl">Accusé par :</span></td>
        </tr>
        <tr>
            <td><span class="lbl">Date d'envoi :</span> {{ $bonLivraison->date_livraison?->format('d/m/Y') ?? '' }}</td>
            <td><span class="lbl">Date réception :</span></td>
        </tr>
        <tr>
            <td style="height: 70px; text-align: center; font-weight: bold;">Visa Laboratoire</td>
            <td style="text-align: center; font-weight: bold;">Visa client</td>
        </tr>
    </table>
    <div class="box" style="min-height: 40px;"><span class="lbl">Observation :</span> {{ $bonLivraison->notes }}</div>
@else
    <h1>Bon de livraison n° {{ $bonLivraison->numero }}</h1>
    <p class="meta">Date livraison : {{ $bonLivraison->date_livraison?->format('d/m/Y') ?? '—' }}</p>
    @if($showClientName)
    <p class="meta">Client : {{ $bonLivraison->client?->name ?? '—' }}</p>
    @endif
    @if($bc)
    <p class="meta">Bon de commande : {{ $bc->numero }}</p>
    @endif

    <table>
        <thead>
            <tr>
                @if($showDesignation || $showArticleCode)
                <th>Désignation</th>
                @endif
                @if($showQuantity)
                <th>Qté livrée</th>
                @endif
                @if($showPuPtCols)
                <th>PU HT</th>
                <th class="text-right">Total HT</th>
                @endif
            </tr>
        </thead>
        <tbody>
            @foreach($bonLivraison->lignes as $ligne)
            @php
                $bcLigne = $ligne->bonCommandeLigne;
                $articleCode = trim((string) ($bcLigne?->article?->code ?? $bcLigne?->article?->s2g_code ?? ''));
                $lineParts = [];
                if ($showArticleCode && $articleCode !== '') { $lineParts[] = $articleCode; }
                if ($showDesignation && !empty($ligne->libelle)) { $lineParts[] = $ligne->libelle; }
                $lineLabel = $lineParts !== [] ? implode(' — ', $lineParts) : '—';
            @endphp
            <tr>
                @if($showDesignation || $showArticleCode)
                <td>{{ $lineLabel }}</td>
                @endif
                @if($showQuantity)
                <td>{{ $ligne->quantite_livree ?? '—' }}</td>
                @endif
                @if($showPuPtCols)
                <td>{{ $fmt($bcLigne?->prix_unitaire_ht ?? 0) }} {{ $currencyLabel }}</td>
                <td class="text-right">{{ $fmt(($bcLigne?->prix_unitaire_ht ?? 0) * ($ligne->quantite_livree ?? 0)) }} {{ $currencyLabel }}</td>
                @endif
            </tr>
            @endforeach
        </tbody>
    </table>

    @if($bc && ($showTotalHt || $showTotalTva || $showTotalTtc))
    <div style="margin-top: 20px; text-align: right;">
        @if($showTotalHt)
        <p>Total HT : {{ $fmt($bc->montant_ht ?? 0) }} {{ $currencyLabel }}</p>
        @endif
        @if($showTotalTva)
        @php $tva = max(0, (float) ($bc->montant_ttc ?? 0) - (float) ($bc->montant_ht ?? 0)); @endphp
        <p>TVA : {{ $fmt($tva) }} {{ $currencyLabel }}</p>
        @endif
        @if($showTotalTtc)
        <p><strong>Total TTC : {{ $fmt($bc->montant_ttc ?? 0) }} {{ $currencyLabel }}</strong></p>
        @endif
    </div>
    @endif
@endif
</body>
</html>
