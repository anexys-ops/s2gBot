import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import Login from './Login'
import { AuthProvider } from '../contexts/AuthContext'

const login = vi.fn()
vi.mock('../api/client', () => ({
  authApi: { login: (...a: unknown[]) => login(...a), user: () => Promise.reject(new Error('non connecté')), forgotPassword: vi.fn() },
}))
vi.mock('qrcode', () => ({ default: { toDataURL: () => Promise.resolve('data:image/png;base64,AAAA') } }))
vi.mock('../components/AppVersionFooter', () => ({ default: () => null }))

const monter = () => render(<MemoryRouter><AuthProvider><Login /></AuthProvider></MemoryRouter>)
const saisir = () => {
  fireEvent.change(screen.getByLabelText('Adresse e-mail'), { target: { value: 'a.bri@labo.ma' } })
  fireEvent.change(screen.getByLabelText('Mot de passe'), { target: { value: 'password' } })
  fireEvent.click(screen.getByRole('button', { name: 'Se connecter' }))
}

describe('connexion avec double authentification', () => {
  beforeEach(() => { login.mockReset(); localStorage.clear() })

  it('compte protégé : le code est demandé, puis la connexion aboutit', async () => {
    login.mockResolvedValueOnce({ two_factor: 'code', message: 'Saisissez le code de votre application d’authentification.' })
      .mockResolvedValueOnce({ user: { id: 1, name: 'A', email: 'a.bri@labo.ma', role: 'lab_technician' }, token: 'jeton' })
    monter(); saisir()
    const champ = await screen.findByLabelText(/Code de l’application/)
    expect(localStorage.getItem('token')).toBeNull()
    expect((screen.getByRole('button', { name: 'Valider le code' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(champ, { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: 'Valider le code' }))
    await waitFor(() => expect(localStorage.getItem('token')).toBe('jeton'))
    expect(login).toHaveBeenLastCalledWith('a.bri@labo.ma', 'password', '123456')
  })

  it('délai écoulé : QR code, activation, codes de secours à noter avant d’entrer', async () => {
    login.mockResolvedValueOnce({ two_factor: 'setup', setup: { secret: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', otpauth_url: 'otpauth://totp/S2G' }, message: 'Le délai de 7 jours est écoulé.' })
      .mockResolvedValueOnce({ user: { id: 1, name: 'A', email: 'a.bri@labo.ma', role: 'lab_technician' }, token: 'jeton', recovery_codes: ['AAAA-BBBB-CCCC', 'DDDD-EEEE-FFFF'] })
    monter(); saisir()
    expect(await screen.findByText(/ABCD EFGH IJKL/)).toBeTruthy()
    expect(await screen.findByAltText(/QR code/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Code à 6 chiffres'), { target: { value: '654321' } })
    fireEvent.click(screen.getByRole('button', { name: 'Activer et se connecter' }))
    expect(await screen.findByText('AAAA-BBBB-CCCC')).toBeTruthy()
    expect(screen.getByRole('button', { name: /J’ai noté mes codes/ })).toBeTruthy()
  })
})
