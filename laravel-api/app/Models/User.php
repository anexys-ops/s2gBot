<?php

namespace App\Models;

use App\Support\PermissionCatalog;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Laravel\Sanctum\HasApiTokens;

class User extends Authenticatable
{
    use HasApiTokens, HasFactory, Notifiable;

    public const ROLE_LAB_ADMIN = 'lab_admin';
    public const ROLE_LAB_TECHNICIAN = 'lab_technician';
    public const ROLE_CLIENT = 'client';
    public const ROLE_SITE_CONTACT = 'site_contact';

    /** v1.2.0 — rôles métier détaillés (RBAC LIMS géotechnique). */
    public const ROLE_COMMERCIAL = 'commercial';
    public const ROLE_INGENIEUR = 'ingenieur';
    public const ROLE_LABORANTIN = 'laborantin';
    public const ROLE_RESPONSABLE = 'responsable';
    public const ROLE_RECEPTIONNAIRE = 'receptionnaire';

    /** Rôles internes pouvant se voir affecter des tâches / OM (listes « Assigné à »). */
    public const ASSIGNABLE_STAFF_ROLES = [
        self::ROLE_LAB_ADMIN,
        self::ROLE_LAB_TECHNICIAN,
        self::ROLE_LABORANTIN,
        self::ROLE_RECEPTIONNAIRE,
        self::ROLE_INGENIEUR,
        self::ROLE_RESPONSABLE,
    ];

    public const ROLES_INTERNAL = [
        self::ROLE_LAB_ADMIN,
        self::ROLE_LAB_TECHNICIAN,
        self::ROLE_COMMERCIAL,
        self::ROLE_INGENIEUR,
        self::ROLE_LABORANTIN,
        self::ROLE_RESPONSABLE,
        self::ROLE_RECEPTIONNAIRE,
    ];

    protected $fillable = [
        'name',
        'email',
        'phone',
        'poste',
        'expense_taux_km',
        'expense_plafond_repas',
        'expense_forfait_repas',
        'password',
        'role',
        'client_id',
        'site_id',
        'agency_id',
    ];

    protected $hidden = [
        'password',
        'remember_token',
        'two_factor_secret',
        'two_factor_recovery_codes',
        'two_factor_last_step',
    ];

    protected function casts(): array
    {
        return [
            'email_verified_at'     => 'datetime',
            'password'              => 'hashed',
            'first_login_at'            => 'datetime',
            'two_factor_confirmed_at'   => 'datetime',
            'two_factor_secret'         => 'encrypted',
            'two_factor_recovery_codes' => 'encrypted:array',
            'expense_taux_km'       => 'float',
            'expense_plafond_repas' => 'float',
            'expense_forfait_repas' => 'float',
        ];
    }

    public function client(): BelongsTo
    {
        return $this->belongsTo(Client::class);
    }

    public function site(): BelongsTo
    {
        return $this->belongsTo(Site::class);
    }

    public function agency(): BelongsTo
    {
        return $this->belongsTo(Agency::class);
    }

    public function dossiersCreees(): HasMany
    {
        return $this->hasMany(Dossier::class, 'created_by');
    }

    /** Centres du laboratoire auxquels l'utilisateur est affecté (un ou plusieurs). */
    public function labCentreGroups(): BelongsToMany
    {
        // L'affectation elle-même n'est pas soumise au filtre par centre.
        return $this->belongsToMany(LabCentreGroup::class, 'lab_centre_group_user')->withoutGlobalScope('centres')->withTimestamps();
    }

    public function accessGroups(): BelongsToMany
    {
        return $this->belongsToMany(AccessGroup::class, 'access_group_user')->withTimestamps();
    }

    public function agencies(): BelongsToMany
    {
        return $this->belongsToMany(Agency::class, 'agency_user')->withTimestamps();
    }

    /**
     * Capacité métier (groupes). Les administrateurs laboratoire ont tout.
     */
    public function hasCapability(string $permission): bool
    {
        if ($this->isLabAdmin()) {
            return true;
        }

        return in_array($permission, $this->effectivePermissionKeys(), true);
    }

    /**
     * Liste des clés de permission effectives (fusion groupes, sans doublons).
     *
     * @return list<string>
     */
    public function effectivePermissionKeys(): array
    {
        if ($this->isLabAdmin()) {
            return PermissionCatalog::keys();
        }

        $this->loadMissing('accessGroups');
        $raw = [];
        foreach ($this->accessGroups as $group) {
            $perms = $group->permissions ?? [];
            if (! is_array($perms)) {
                continue;
            }
            if (in_array(PermissionCatalog::ALL_MARKER, $perms, true)) {
                return PermissionCatalog::keys();
            }
            foreach ($perms as $p) {
                if (is_string($p)) {
                    $raw[] = $p;
                }
            }
        }

        return PermissionCatalog::expandEffective($raw);
    }

    public function isLabAdmin(): bool
    {
        return $this->role === self::ROLE_LAB_ADMIN;
    }

    public function isLabTechnician(): bool
    {
        return $this->role === self::ROLE_LAB_TECHNICIAN;
    }

    /**
     * Lecture des commandes / bons de commande : lab (admin, technicien) ou personnel
     * interne dont un groupe d'accès porte la permission orders.read.
     */
    public function canReadOrders(): bool
    {
        return $this->isLab()
            || ($this->isInternal() && $this->hasCapability(PermissionCatalog::ORDERS_READ));
    }

    /**
     * Génération d'ordres de mission depuis un BC : admin lab ou personnel interne
     * dont un groupe d'accès porte la permission orders.write (ex. « Responsable
     * contrôle technique »).
     */
    public function canGenerateMissionOrders(): bool
    {
        return $this->isLabAdmin()
            || ($this->isInternal() && $this->hasCapability(PermissionCatalog::ORDERS_WRITE));
    }

    /** Consultation du matériel (équipements, planning, étalonnages, maintenance) : rôles labo et responsable. */
    public function canViewEquipment(): bool
    {
        return $this->isLab() || $this->role === self::ROLE_RESPONSABLE;
    }

    public function isLab(): bool
    {
        return in_array($this->role, [self::ROLE_LAB_ADMIN, self::ROLE_LAB_TECHNICIAN], true);
    }

    public function posteLabel(): string
    {
        return \App\Support\UserPresentation::posteLabel($this->poste, $this->role);
    }

    public function isClient(): bool
    {
        return $this->role === self::ROLE_CLIENT;
    }

    public function isSiteContact(): bool
    {
        return $this->role === self::ROLE_SITE_CONTACT;
    }

    public function isCommercial(): bool
    {
        return $this->role === self::ROLE_COMMERCIAL;
    }

    public function isIngenieur(): bool
    {
        return $this->role === self::ROLE_INGENIEUR;
    }

    public function isLaborantin(): bool
    {
        return $this->role === self::ROLE_LABORANTIN;
    }

    public function isResponsable(): bool
    {
        return $this->role === self::ROLE_RESPONSABLE;
    }

    public function isReceptionnaire(): bool
    {
        return $this->role === self::ROLE_RECEPTIONNAIRE;
    }

    /** Peut valider un changement de statut (workflow). */
    public function canValidateStatus(): bool
    {
        return in_array($this->role, [self::ROLE_LAB_ADMIN, self::ROLE_RESPONSABLE], true);
    }

    /** Membre interne du laboratoire (terrain, labo, ingé, commercial, admin, responsable). */
    public function isInternal(): bool
    {
        return in_array($this->role, self::ROLES_INTERNAL, true);
    }

    // ── Multi-agences (v1.2.0) ───────────────────────────────────────────────

    /** Vrai si l'utilisateur appartient au siège (aucune agence assignée ou rôle lab_admin). */
    public function isSiege(): bool
    {
        return $this->agency_id === null || $this->role === self::ROLE_LAB_ADMIN;
    }

    /** Code court de l'agence de l'utilisateur (fallback 'MHD' si siège). */
    public function agencyCode(): string
    {
        return $this->agency?->code ?? 'MHD';
    }
}
