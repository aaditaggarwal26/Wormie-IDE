import { useState } from 'react'
import { ArrowLeft, ArrowRight, BookOpenText, CloudOff, KeyRound, Mail, MailCheck, ShieldCheck } from 'lucide-react'
import type { CloudAuthCredentials } from '@shared/contracts'
import './AuthScreen.css'

type AuthScreenProps = {
  busy: boolean
  confirmationRequired: boolean
  error: string | null
  loading: boolean
  onSubmit: (mode: 'sign-in' | 'sign-up', credentials: CloudAuthCredentials) => void
  onContinueOffline: () => void
}

type AuthView = 'sign-in' | 'sign-up' | 'reset'
type RequestStatus = 'idle' | 'pending' | 'sent'

function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function AuthScreen({ busy, confirmationRequired, error, loading, onSubmit, onContinueOffline }: AuthScreenProps): React.JSX.Element {
  const [view, setView] = useState<AuthView>('sign-in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [resetStatus, setResetStatus] = useState<RequestStatus>('idle')
  const [resetError, setResetError] = useState<string | null>(null)
  const [resendStatus, setResendStatus] = useState<RequestStatus>('idle')
  const [resendError, setResendError] = useState<string | null>(null)

  const disabled = busy || loading || resetStatus === 'pending'

  const switchView = (next: AuthView): void => {
    setView(next)
    setResetStatus('idle')
    setResetError(null)
  }

  const sendReset = async (): Promise<void> => {
    setResetStatus('pending')
    setResetError(null)
    try {
      await window.desktop.resetPassword(email)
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
      <div className="auth-brand"><span className="auth-worm"><i /><i /><i /></span><b>Wormie</b></div>
      <div className="auth-story-copy">
        <span className="auth-kicker"><BookOpenText size={14} /> Learn before you code</span>
        <h1>Your classroom lives beside the code.</h1>
      </div>
    </section>

    <section className="auth-entry">
      <div className="auth-card">
        <span className="auth-card-index">{view === 'reset' ? 'ACCOUNT / RESET' : 'ACCOUNT / 001'}</span>
        <h2>{view === 'sign-in' ? 'Welcome back.' : view === 'sign-up' ? 'Create your account.' : 'Reset your password.'}</h2>
        <p>{view === 'sign-in' ? 'Sign in to open your classrooms and assignments.' : view === 'sign-up' ? 'One account can teach in one classroom and learn in another.' : 'Enter your email and we will send you a link to choose a new password.'}</p>

        {confirmationRequired && view !== 'reset' && <div className="auth-notice" role="status">
          <Mail size={16} />
          <span>Check your email to confirm the account, then sign in.</span>
          <button
            className="auth-resend"
            disabled={disabled || !email || resendStatus !== 'idle'}
            onClick={() => void resendConfirmation()}
            type="button"
          >
            {resendStatus === 'sent' ? <><MailCheck size={13} /> Sent</> : resendStatus === 'pending' ? 'Sending...' : 'Resend email'}
          </button>
        </div>}
        {resendError && view !== 'reset' && <div className="auth-error" role="alert">{resendError}</div>}
        {error && view !== 'reset' && <div className="auth-error" role="alert">{error}</div>}

        {view === 'reset' && resetStatus === 'sent' && <div className="auth-notice" role="status">
          <MailCheck size={16} />
          <span>Reset link sent to {email}. Follow it to set a new password, then sign in.</span>
        </div>}
        {view === 'reset' && resetError && <div className="auth-error" role="alert">{resetError}</div>}

        <form onSubmit={(event) => {
          event.preventDefault()
          if (view === 'reset') {
            void sendReset()
          } else {
            onSubmit(view, { email, password })
          }
        }}>
          <label><span>Email</span><div><Mail size={15} /><input autoComplete="email" disabled={disabled} maxLength={320} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" required type="email" value={email} /></div></label>
          {view !== 'reset' && <label><span>Password</span><div><KeyRound size={15} /><input autoComplete={view === 'sign-in' ? 'current-password' : 'new-password'} disabled={disabled} maxLength={128} minLength={8} onChange={(event) => setPassword(event.target.value)} placeholder="At least 8 characters" required type="password" value={password} /></div></label>}
          <button disabled={disabled || (view === 'reset' && resetStatus === 'sent')} type="submit">
            <span>
              {loading ? 'Restoring session...'
                : busy ? 'Connecting...'
                : view === 'reset' ? (resetStatus === 'pending' ? 'Sending link...' : resetStatus === 'sent' ? 'Link sent' : 'Send reset link')
                : view === 'sign-in' ? 'Sign in' : 'Create account'}
            </span>
            <ArrowRight size={15} />
          </button>
        </form>

        {view === 'sign-in' && <button className="auth-forgot" disabled={disabled} onClick={() => switchView('reset')} type="button">
          Forgot your password?
        </button>}
        {view === 'reset'
          ? <button className="auth-mode-switch" disabled={disabled} onClick={() => switchView('sign-in')} type="button">
              <ArrowLeft size={13} /> Back to sign in
            </button>
          : <button className="auth-mode-switch" disabled={disabled} onClick={() => switchView(view === 'sign-in' ? 'sign-up' : 'sign-in')} type="button">
              {view === 'sign-in' ? 'New to Wormie? Create an account' : 'Already have an account? Sign in'}
            </button>}

        <div className="auth-offline">
          <button className="auth-offline-btn" disabled={busy || loading} onClick={onContinueOffline} type="button">
            <CloudOff size={14} />
            <span>Continue without an account</span>
          </button>
          <p>Work locally with the full editor and AI tutor. Classrooms stay disabled until you sign in.</p>
        </div>

        <div className="auth-security"><ShieldCheck size={13} /><span>Your password goes directly to Supabase Auth. Wormie never stores it.</span></div>
      </div>
    </section>
  </main>
}
