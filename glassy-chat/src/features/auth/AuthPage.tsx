import { useState } from 'react'
import { ArrowUpRight, ShieldCheck } from 'lucide-react'
import { getSupabaseClient, isSupabaseConfigured, supabaseConfigurationError } from '../../lib/supabase'

export function AuthPage() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function signIn() {
    if (!isSupabaseConfigured) {
      setError(supabaseConfigurationError ?? 'Supabase configuration is invalid.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const { error: authError } = await getSupabaseClient().auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: `${window.location.origin}/auth/callback` },
      })
      if (authError) {
        setError(authError.message)
        setBusy(false)
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not connect to Google sign-in.')
      setBusy(false)
    }
  }

  return (
    <main className="auth-shell">
      <section className="auth-story" aria-label="Glassy Chat introduction">
        <div className="auth-story-top">
          <div className="brand-lockup">
            <div className="brand-mark"><img src="/iconsax/iconsax-ai-commentary-4a1ec5ec3987-.svg" alt="" /></div>
            <span className="brand-word">glassy<span className="brand-light">chat</span></span>
          </div>
          <span className="edition-label">A PRIVATE MESSAGING SPACE</span>
        </div>

        <div className="auth-artwork-wrap">
          <img
            className="auth-artwork"
            src="/images/conversation-study.svg"
            alt="An editorial illustration of two people sharing a quiet conversation"
            loading="eager"
          />
          <div className="artwork-caption">
            <span className="caption-rule" />
            <span>Made for the conversations that matter.</span>
          </div>
        </div>

        <div className="auth-story-footer">
          <span>ONE-TO-ONE, BY DESIGN</span>
          <span className="footer-ornament" aria-hidden="true">✳</span>
          <span>GLASSY CHAT</span>
        </div>
      </section>

      <section className="auth-panel">
        <div className="auth-panel-top">
          <span className="eyebrow">WELCOME TO YOUR SPACE</span>
          <span className="auth-index">01 <i /> 02</span>
        </div>
        <div className="auth-copy">
          <p className="eyebrow auth-kicker">A LITTLE MORE PERSONAL</p>
          <h1>Come a little<br /><em>closer.</em></h1>
          <p className="muted auth-description">
            A thoughtful place for your people. Find someone, begin a conversation, and keep the good things close.
          </p>
          <button
            className="google-button pill-action"
            onClick={signIn}
            disabled={busy || !isSupabaseConfigured}
            type="button"
          >
            <span className="pill-action-content">
              <span className="google-g" aria-hidden="true">G</span>
              <span>{busy ? 'Connecting to Google…' : 'Continue with Google'}</span>
              <ArrowUpRight className="button-arrow" size={17} />
            </span>
          </button>
          {!isSupabaseConfigured && (
            <p className="form-error" role="alert">
              {supabaseConfigurationError}
            </p>
          )}
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="secure-note"><ShieldCheck size={15} /> Secure sign-in powered by Supabase Auth</div>
        </div>
        <div className="auth-panel-footer">
          <span>YOUR SPACE. YOUR PEOPLE.</span>
          <span>PRIVATE CONVERSATIONS</span>
        </div>
      </section>
    </main>
  )
}
