<?php

namespace App\Services;

use App\Models\BetonCommentaire;
use App\Models\BetonEprouvette;
use App\Models\BetonLieu;
use App\Models\BetonPv;
use App\Models\BetonPvCommentaire;
use Illuminate\Support\Collection;
use InvalidArgumentException;

/**
 * Contrôle de béton — lot B : paramétrage des commentaires et des lieux,
 * et génération automatique du commentaire d'un PV pour un âge donné.
 */
class BetonCommentaireService
{
    /** Type de contrôle du paramétrage correspondant à un PV. */
    public function typeControle(BetonPv $pv): string
    {
        return match ($pv->type_essai) {
            BetonPv::TYPE_CONVENANCE => 'CV',
            BetonPv::TYPE_FLEXION => 'FL',
            BetonPv::TYPE_FENDAGE => 'TR',
            default => $pv->antidate || stripos((string) $pv->type_prelevement, 'CPDT') !== false ? 'CPDT' : 'CP',
        };
    }

    /**
     * Commentaire applicable : même type de contrôle, classe (ou toutes), âge (0 = tous) et résistance dans la plage
     * (min = max = 0 : pas de condition de résistance). Le plus précis l'emporte.
     */
    public function trouver(string $type, ?string $classe, int $age, string $unite, ?float $resistance): ?BetonCommentaire
    {
        $classe = $this->classeNormalisee($classe);

        return BetonCommentaire::query()->where('actif', true)->where('type_controle', $type)->get()
            ->filter(function (BetonCommentaire $c) use ($classe, $age, $unite, $resistance) {
                $cClasse = $this->classeNormalisee($c->classe_beton);
                if ($cClasse !== '' && $cClasse !== $classe) {
                    return false;
                }
                if ($c->age_valeur !== 0 && ($c->age_valeur !== $age || $c->age_unite !== $unite)) {
                    return false;
                }
                if ($c->valeur_min == 0.0 && $c->valeur_max == 0.0) {
                    return true;
                }

                return $resistance !== null && $resistance >= $c->valeur_min && $resistance <= $c->valeur_max;
            })
            ->sortByDesc(fn (BetonCommentaire $c) => ($c->classe_beton ? 4 : 0) + ($c->age_valeur !== 0 ? 2 : 0) + ($c->valeur_max != 0.0 ? 1 : 0))
            ->first();
    }

    /** « B35 X M2 » → « B35 » : seule la classe de résistance compte pour choisir le commentaire. */
    public function classeNormalisee(?string $classe): string
    {
        $classe = strtoupper(trim((string) $classe));

        $classe = preg_match('/^B\s*\d+/', $classe, $m) ? str_replace(' ', '', $m[0]) : $classe;

        // Dans la liste du laboratoire, la classe B27 est désignée « B2 ».
        return $classe === 'B2' ? 'B27' : $classe;
    }

    /** Résistance caractéristique visée par la classe (B25 → 25), ou null si la classe n'en donne pas. */
    public function seuilClasse(?string $classe): ?float
    {
        return preg_match('/^B(\d+)$/', $this->classeNormalisee($classe), $m) ? (float) $m[1] : null;
    }

    /** Moyenne arrondie comme sur les rapports : 0,05 MPa en fendage, 0,1 MPa sinon. */
    public function moyenne(string $typeEssai, iterable $resistances): ?float
    {
        $valeurs = collect($resistances)->filter(fn ($v) => $v !== null)->map(fn ($v) => (float) $v);
        if ($valeurs->isEmpty()) {
            return null;
        }
        $moyenne = $valeurs->avg();

        return $typeEssai === BetonPv::TYPE_FENDAGE ? round(round($moyenne / 0.05) * 0.05, 2) : round($moyenne, 1);
    }

    /** Insère la résistance moyenne dans le libellé : « (± 0.07) » devient « (26.9± 0.07) », ou à la place de {resistance}. */
    public function texte(string $libelle, ?float $resistance): string
    {
        if ($resistance === null) {
            return $libelle;
        }
        $valeur = rtrim(rtrim(number_format($resistance, 2, '.', ''), '0'), '.');
        if (str_contains($libelle, '{resistance}')) {
            return str_replace('{resistance}', $valeur, $libelle);
        }
        $pos = mb_strpos($libelle, '(±');

        return $pos === false ? $libelle : mb_substr($libelle, 0, $pos + 1).$valeur.mb_substr($libelle, $pos + 1);
    }

    /**
     * (Re)génère le commentaire d'un PV pour un âge, dès que toutes les éprouvettes de cet âge sont validées.
     * Retourne null tant que la série n'est pas complète.
     */
    public function generer(BetonPv $pv, int $age, string $unite): ?BetonPvCommentaire
    {
        $serie = $pv->eprouvettes()->where('age_valeur', $age)->where('age_unite', $unite)->get();
        if ($serie->isEmpty() || $serie->contains(fn (BetonEprouvette $e) => $e->statut !== BetonEprouvette::STATUT_VALIDE)) {
            return null;
        }
        $moyenne = $this->moyenne($pv->type_essai, $serie->pluck('resistance'));
        $regle = $this->trouver($this->typeControle($pv), $pv->classe_beton, $age, $unite, $moyenne);
        $rapport = BetonPvCommentaire::query()->firstOrNew(['beton_pv_id' => $pv->id, 'age_valeur' => $age, 'age_unite' => $unite]);
        $rapport->beton_commentaire_id = $regle?->id;
        $rapport->resistance_moyenne = $moyenne;
        // Date d'émission proposée : lendemain de la date d'essai (modifiable sur le rapport).
        $rapport->date_emission ??= $serie->max('date_essai')?->copy()->addDay()->toDateString();
        // Un commentaire corrigé à la main n'est pas écrasé par un recalcul.
        if (! $rapport->texte_manuel) {
            $rapport->texte = $regle ? $this->texte($regle->libelle, $moyenne) : null;
        }
        $rapport->save();

        return $rapport;
    }

    /** Après modification d'un PV (classe, âges…) : recalcule ses commentaires et retire ceux des âges disparus. */
    public function synchroniser(BetonPv $pv): void
    {
        $gardes = [];
        foreach ($pv->eprouvettes()->get(['age_valeur', 'age_unite'])->unique(fn ($e) => $e->age_valeur.'|'.$e->age_unite) as $e) {
            $c = $this->generer($pv, $e->age_valeur, $e->age_unite);
            if ($c) {
                $gardes[] = $c->id;
            }
        }
        BetonPvCommentaire::query()->where('beton_pv_id', $pv->id)->whereNotIn('id', $gardes)->delete();
    }

    /** @return array<string, mixed> */
    public function pvCommentaireRow(BetonPvCommentaire $c): array
    {
        return [
            'id' => $c->id,
            'age_valeur' => $c->age_valeur,
            'age_unite' => $c->age_unite,
            'age_label' => $c->age_valeur.' '.($c->age_unite === 'H' ? 'h' : 'j'),
            'resistance_moyenne' => $c->resistance_moyenne,
            'texte' => $c->texte,
            'code' => $c->commentaire?->code,
        ];
    }

    /** @param  array<string, mixed>  $filters */
    public function commentaires(array $filters = []): Collection
    {
        $q = BetonCommentaire::query();
        if (! empty($filters['type_controle'])) {
            $q->where('type_controle', $filters['type_controle']);
        }

        return $q->orderBy('type_controle')->orderBy('classe_beton')->orderBy('age_valeur')->orderBy('valeur_min')->get()
            ->map(fn (BetonCommentaire $c) => $this->commentaireRow($c));
    }

    /** @param  array<string, mixed>  $data */
    public function saveCommentaire(?BetonCommentaire $c, array $data): array
    {
        $min = (float) ($data['valeur_min'] ?? 0);
        $max = (float) ($data['valeur_max'] ?? 0);
        if ($max < $min) {
            throw new InvalidArgumentException('La résistance maximale doit être supérieure ou égale à la minimale.');
        }
        $c ??= new BetonCommentaire;
        $c->fill([
            'code' => trim((string) $data['code']),
            'libelle' => trim((string) $data['libelle']),
            'type_controle' => $data['type_controle'],
            'classe_beton' => ($v = strtoupper(trim((string) ($data['classe_beton'] ?? '')))) !== '' ? $v : null,
            'age_valeur' => (int) ($data['age_valeur'] ?? 0),
            'age_unite' => strtoupper((string) ($data['age_unite'] ?? 'J')) === 'H' ? 'H' : 'J',
            'valeur_min' => $min,
            'valeur_max' => $max,
            'position' => ($p = trim((string) ($data['position'] ?? ''))) !== '' ? $p : null,
            'actif' => (bool) ($data['actif'] ?? true),
        ])->save();

        return $this->commentaireRow($c);
    }

    /** @return array<string, mixed> */
    private function commentaireRow(BetonCommentaire $c): array
    {
        return [
            'id' => $c->id,
            'code' => $c->code,
            'libelle' => $c->libelle,
            'type_controle' => $c->type_controle,
            'type_controle_label' => BetonCommentaire::TYPES[$c->type_controle] ?? $c->type_controle,
            'classe_beton' => $c->classe_beton,
            'age_valeur' => $c->age_valeur,
            'age_unite' => $c->age_unite,
            'valeur_min' => $c->valeur_min,
            'valeur_max' => $c->valeur_max,
            'position' => $c->position,
            'actif' => $c->actif,
        ];
    }

    public function lieux(bool $actifsSeulement = false): Collection
    {
        return BetonLieu::query()->when($actifsSeulement, fn ($q) => $q->where('actif', true))->orderBy('libelle')->get()
            ->map(fn (BetonLieu $l) => ['id' => $l->id, 'libelle' => $l->libelle, 'actif' => $l->actif]);
    }

    /** @param  array<string, mixed>  $data */
    public function saveLieu(?BetonLieu $lieu, array $data): array
    {
        $lieu ??= new BetonLieu;
        $lieu->fill(['libelle' => preg_replace('/\s+/u', ' ', trim((string) $data['libelle'])), 'actif' => (bool) ($data['actif'] ?? true)])->save();

        return ['id' => $lieu->id, 'libelle' => $lieu->libelle, 'actif' => $lieu->actif];
    }
}
