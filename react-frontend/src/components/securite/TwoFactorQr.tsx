import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import type { TwoFactorSetup } from '../../api/client'

/** QR code et clé à saisir dans l'application d'authentification (Google Authenticator, Microsoft Authenticator…). */
export function TwoFactorQr({ setup }: { setup: TwoFactorSetup }) {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    let actif = true
    QRCode.toDataURL(setup.otpauth_url, { margin: 1, width: 220 }).then((d) => { if (actif) setSrc(d) }).catch(() => setSrc(null))
    return () => { actif = false }
  }, [setup.otpauth_url])
  return (
    <div className="two-factor-qr">
      <ol className="two-factor-qr__etapes">
        <li>Installez une application d’authentification sur votre téléphone (Google Authenticator, Microsoft Authenticator…).</li>
        <li>Scannez ce QR code, ou saisissez la clé à la main.</li>
        <li>Saisissez ci-dessous le code à 6 chiffres affiché par l’application.</li>
      </ol>
      {src ? <img src={src} alt="QR code à scanner avec l’application d’authentification" width={220} height={220} /> : null}
      <p className="two-factor-qr__cle">Clé : <code>{setup.secret.replace(/(.{4})/g, '$1 ').trim()}</code></p>
    </div>
  )
}

/** Codes de secours, montrés une seule fois après l'activation. */
export function TwoFactorCodesSecours({ codes }: { codes: string[] }) {
  return (
    <div className="two-factor-codes" role="status">
      <p><strong>Double authentification activée.</strong> Notez ces codes de secours : chacun permet une connexion si vous n’avez plus votre téléphone. Ils ne seront plus affichés.</p>
      <ul>{codes.map((c) => <li key={c}><code>{c}</code></li>)}</ul>
    </div>
  )
}
