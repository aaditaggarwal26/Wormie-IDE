import { useState } from 'react'
import { ArrowLeft, ArrowRight, BookOpenText, CloudOff, KeyRound, Link2, Mail, MailCheck, ShieldCheck } from 'lucide-react'
import type { CloudAuthCredentials } from '@shared/contracts'
import { BrandLogo } from './BrandLogo'
import './AuthScreen.css'

type AuthScreenProps = {
  busy: boolean
  confirmationRequired: boolean
  error: string | null
  googleBusy?: boolean
  loading: boolean
  passwordResetRequired?: boolean
  resetEmailSent?: boolean
  onContinueOffline?: () => void
  onGoogleSignIn: () => void
  onRequestPasswordReset?: (email: string) => void
  onSubmitAuthLink: (link: string) => void
  onSubmit: (mode: 'sign-in' | 'sign-up', credentials: CloudAuthCredentials) => void
  onUpdatePassword: (password: string) => void
}

type AuthView = 'sign-in' | 'sign-up' | 'reset'
type RequestStatus = 'idle' | 'pending' | 'sent'

function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function GoogleMark(): React.JSX.Element {
  return <svg aria-hidden="true" viewBox="0 0 18 18">
    <path d="M17.64 9.205c0-.638-.057-1.252-.164-1.841H9v3.482h4.844a4.14 4.14 0 0 1-1.797 2.715v2.258h2.909c1.702-1.567 2.684-3.878 2.684-6.614Z" fill="#4285f4" />
    <path d="M9 18c2.43 0 4.468-.806 5.956-2.181l-2.91-2.258c-.805.54-1.835.859-3.046.859-2.344 0-4.328-1.585-5.036-3.714H.957v2.332A9 9 0 0 0 9 18Z" fill="#34a853" />
    <path d="M3.964 10.706A5.41 5.41 0 0 1 3.682 9c0-.592.102-1.168.282-1.706V4.962H.957A9 9 0 0 0 0 9c0 1.452.347 2.827.957 4.038l3.007-2.332Z" fill="#fbbc05" />
    <path d="M9 3.58c1.322 0 2.508.454 3.441 1.346l2.582-2.582C13.463.892 11.425 0 9 0A9 9 0 0 0 .957 4.962l3.007 2.332C4.672 5.165 6.656 3.58 9 3.58Z" fill="#ea4335" />
  </svg>
}

export function AuthScreen({
  busy,
  confirmationRequired,
  error,
  googleBusy = false,
  loading,
  onContinueOffline,
  onGoogleSignIn,
  onRequestPasswordReset,
  onSubmitAuthLink,
  onSubmit,
  onUpdatePassword,
  passwordResetRequired = false,
  resetEmailSent = false
}: AuthScreenProps): React.JSX.Element {
  const [view, setView] = useState<AuthView>('sign-in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [authLink, setAuthLink] = useState('')
  const [resetStatus, setResetStatus] = useState<RequestStatus>('idle')
  const [resetError, setResetError] = useState<string | null>(null)
  const [resendStatus, setResendStatus] = useState<RequestStatus>('idle')
  const [resendError, setResendError] = useState<string | null>(null)

  const disabled = busy || loading || resetStatus === 'pending'
  const resetView = view === 'reset' && !passwordResetRequired

  const switchView = (next: AuthView): void => {
    setView(next)
    setResetStatus('idle')
    setResetError(null)
  }

  const sendReset = async (): Promise<void> => {
    setResetStatus('pending')
    setResetError(null)
    try {
      if (onRequestPasswordReset) onRequestPasswordReset(email)
      else await window.desktop.resetPassword(email)
      setResetStatus('sent')
    } catch (cause) {
      setResetStatus('idle')
      setResetError(toMessage(cause))
    }
  }

  const resendConfirmation = async (): Promise<void> => {
    setResendStatus('pending')
    setResendError(null)
    try {
      await window.desktop.resendConfirmation(email)
      setResendStatus('sent')
    } catch (cause) {
      setResendStatus('idle')
      setResendError(toMessage(cause))
    }
  }

  return <main className="auth-screen">
    <section className="auth-story" aria-label="About Wormie">
      <div className="auth-brand"><BrandLogo /><b>Wormie</b></div>
      <div className="auth-story-copy">
        <span className="auth-kicker"><BookOpenText size={14} /> Learn before you code</span>
        <h1>Your classroom lives beside the code.</h1>
      </div>
    </section>

    <section className="auth-entry">
      <div className="auth-card">
        <div className="auth-brand"><BrandLogo /><b>Wormie</b></div>
        <span className="auth-card-index">{resetView ? 'ACCOUNT / RESET' : 'ACCOUNT / 001'}</span>
        <h2>{passwordResetRequired
          ? 'Set a new password'
          : view === 'sign-in' ? 'Welcome back.' : view === 'sign-up' ? 'Create your account.' : 'Reset your password.'}</h2>
        {!passwordResetRequired && <p>{view === 'sign-in'
          ? 'Sign in to open your classrooms and assignments.'
          : view === 'sign-up' ? 'One account can teach in one classroom and learn in another.'
          : 'Enter your email and we will send you a link to choose a new password.'}</p>}

        {confirmationRequired && !resetView && !passwordResetRequired && <div className="auth-notice" role="status">
          <Mail size={16} />
          <span>If this is a new account, check your email to confirm it. Otherwise, sign in.</span>
          <button
            className="auth-resend"
            disabled={disabled || !email || resendStatus !== 'idle'}
            onClick={() => void resendConfirmation()}
            type="button"
          >
            {resendStatus === 'sent' ? <><MailCheck size={13} /> Sent</> : resendStatus === 'pending' ? 'Sending...' : 'Resend email'}
          </button>
        </div>}
        {resendError && !resetView && <div className="auth-error" role="alert">{resendError}</div>}
        {resetEmailSent && <div className="auth-notice" role="status"><Mail size={16} /><span>Check your email for a password reset link.</span></div>}
        {error && !resetView && <div className="auth-error" role="alert">{error}</div>}

        {resetView && resetStatus === 'sent' && <div className="auth-notice" role="status">
          <MailCheck size={16} />
          <span>Reset link sent to {email}. Follow it to set a new password, then sign in.</span>
        </div>}
        {resetView && resetError && <div className="auth-error" role="alert">{resetError}</div>}

        {!passwordResetRequired && !resetView && <>
          <button className="auth-google" disabled={busy || loading} onClick={onGoogleSignIn} type="button">
            <GoogleMark />
            <span>{googleBusy ? 'Opening browser...' : 'Continue with Google'}</span>
          </button>
          <div className="auth-divider"><span>or</span></div>
        </>}

        <form onSubmit={(event) => {
          event.preventDefault()
          if (passwordResetRequired) onUpdatePassword(password)
          else if (resetView) void sendReset()
          else onSubmit(view === 'sign-up' ? 'sign-up' : 'sign-in', { email, password })
        }}>
          {!passwordResetRequired && <label><span>Email</span><div><Mail size={15} /><input autoComplete="email" disabled={disabled} maxLength={320} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" required type="email" value={email} /></div></label>}
          {!resetView && <label><span>{passwordResetRequired ? 'New password' : 'Password'}</span><div><KeyRound size={15} /><input autoComplete={view === 'sign-in' && !passwordResetRequired ? 'current-password' : 'new-password'} disabled={disabled} maxLength={128} minLength={8} onChange={(event) => setPassword(event.target.value)} placeholder="At least 8 characters" required type="password" value={password} /></div></label>}
          <button disabled={disabled || (resetView && resetStatus === 'sent')} type="submit">
            <span>
              {loading ? 'Restoring session...'
                : busy ? 'Connecting...'
                : passwordResetRequired ? 'Update password'
                : resetView ? (resetStatus === 'pending' ? 'Sending link...' : resetStatus === 'sent' ? 'Link sent' : 'Send reset link')
                : view === 'sign-in' ? 'Sign in' : 'Create account'}
            </span>
            <ArrowRight size={15} />
          </button>
        </form>

        {!passwordResetRequired && <>
          {view === 'sign-in' && <button className="auth-forgot" disabled={disabled} onClick={() => switchView('reset')} type="button">
            Forgot your password?
          </button>}
          {resetView
            ? <button className="auth-mode-switch" disabled={disabled} onClick={() => switchView('sign-in')} type="button">
                <ArrowLeft size={13} /> Back to sign in
              </button>
            : <button className="auth-mode-switch" disabled={disabled} onClick={() => switchView(view === 'sign-in' ? 'sign-up' : 'sign-in')} type="button">
                {view === 'sign-in' ? 'New to Wormie? Create an account' : 'Already have an account? Sign in'}
              </button>}

          <details className="auth-link-fallback">
            <summary><Link2 size={14} /><span>Have a reset or confirmation link?</span></summary>
            <form onSubmit={(event) => {
              event.preventDefault()
              const link = authLink.trim()
              if (link) onSubmitAuthLink(link)
            }}>
              <p>If clicking the link in your email didn't open Wormie, paste it here — either the link itself or the address-bar URL it opened.</p>
              <label><span>Link from email</span><div><Link2 size={15} /><input autoComplete="off" disabled={busy || loading} maxLength={8192} onChange={(event) => setAuthLink(event.target.value)} placeholder="wormie-ide://auth/callback?... or http://localhost:3000/#access_token=..." type="text" value={authLink} /></div></label>
              <button disabled={busy || loading || authLink.trim().length === 0} type="submit">
                <span>{busy ? 'Opening...' : 'Continue with link'}</span><ArrowRight size={15} />
              </button>
            </form>
          </details>

          {onContinueOffline && <div className="auth-offline">
            <button className="auth-offline-btn" disabled={busy || loading} onClick={onContinueOffline} type="button">
              <CloudOff size={14} />
              <span>Continue without an account</span>
            </button>
            <p>Work locally with the full editor and AI tutor. Classrooms stay disabled until you sign in.</p>
          </div>}
        </>}

        <div className="auth-security"><ShieldCheck size={13} /><span>Your password goes directly to Supabase Auth. Wormie never stores it.</span></div>
      </div>
    </section>
  </main>
}
