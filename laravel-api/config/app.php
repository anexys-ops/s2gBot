<?php

use Illuminate\Support\Facades\Facade;

return [
    'name' => env('APP_NAME', 'Lab BTP'),
    /**
     * Ne pas stocker la version applicative ici : avec `php artisan config:cache`, la valeur
     * serait figée au moment du cache. Voir {@see \App\Http\Controllers\Api\VersionController}
     * et {@see \App\Support\AppVersion::resolve()}.
     */
    'env' => env('APP_ENV', 'production'),

    /** Plateforme affichée dans l'interface : « prod » ou « test » (bandeau sur la plateforme de tests). */
    'plateforme' => env('APP_PLATEFORME', 'prod'),
    'debug' => (bool) env('APP_DEBUG', false),
    'url' => env('APP_URL', 'http://localhost'),
    'timezone' => env('APP_TIMEZONE', 'Africa/Casablanca'),
    'locale' => 'fr',
    'fallback_locale' => 'en',
    'faker_locale' => 'fr_FR',
    /** Libellé monnaie affiché sur PDF et documents (dirham marocain, ISO MAD). */
    'currency_display' => env('APP_CURRENCY_DISPLAY', 'DH'),
    'key' => env('APP_KEY'),
    'cipher' => 'AES-256-CBC',
    'maintenance' => [
        'driver' => 'file',
    ],
    'providers' => [
        Illuminate\Auth\AuthServiceProvider::class,
        Illuminate\Broadcasting\BroadcastServiceProvider::class,
        Illuminate\Bus\BusServiceProvider::class,
        Illuminate\Cache\CacheServiceProvider::class,
        Illuminate\Foundation\Providers\ConsoleSupportServiceProvider::class,
        Illuminate\Cookie\CookieServiceProvider::class,
        Illuminate\Database\DatabaseServiceProvider::class,
        Illuminate\Encryption\EncryptionServiceProvider::class,
        Illuminate\Filesystem\FilesystemServiceProvider::class,
        Illuminate\Foundation\Providers\FoundationServiceProvider::class,
        Illuminate\Hashing\HashServiceProvider::class,
        Illuminate\Mail\MailServiceProvider::class,
        Illuminate\Notifications\NotificationServiceProvider::class,
        Illuminate\Pagination\PaginationServiceProvider::class,
        Illuminate\Pipeline\PipelineServiceProvider::class,
        Illuminate\Queue\QueueServiceProvider::class,
        Illuminate\Redis\RedisServiceProvider::class,
        Illuminate\Auth\Passwords\PasswordResetServiceProvider::class,
        Illuminate\Session\SessionServiceProvider::class,
        Illuminate\Translation\TranslationServiceProvider::class,
        Illuminate\Validation\ValidationServiceProvider::class,
        Illuminate\View\ViewServiceProvider::class,
        App\Providers\AppServiceProvider::class,
        Laravel\Sanctum\SanctumServiceProvider::class,
    ],
    'aliases' => Facade::defaultAliases()->merge([
        //
    ])->toArray(),

    /*
    | Remarques V8 : les BLC se créent uniquement depuis Planification › Opérations
    | (jalons exécutés). La création directe depuis un BC reste disponible pour les tests.
    */
    'bl_from_bc_enabled' => (bool) env('BL_FROM_BC_ENABLED', false),

];
