import { useState } from 'react'
import { MessageCircle, ShieldCheck, Sparkles } from 'lucide-react'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'

export function AuthPage() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function signIn() {
    setBusy(true); setError('')
    try {
      const { error: authError } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${window.location.origin}/auth/callback` } })
      if (authError) { setError(authError.message); setBusy(false) }
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not connect to Google sign-in.'); setBusy(false) }
  }
  return <main className="auth-shell">
    <div className="auth-art"><div className="art-orbit orbit-one"/><div className="art-orbit orbit-two"/><div className="art-card card-back"><div className="art-dot"/><span>Good conversations<br/>start here.</span></div><div className="art-card card-front"><div className="art-top"><span className="online-dot"/> <span>PRIVATE SPACE</span></div><div className="art-bubble">Some things are better<br/>said in a message.</div><div className="art-lines"><i/><i/><i/></div></div><div className="art-caption"><Sparkles size={15}/> A quieter place to connect</div></div>
    <section className="auth-panel"><div className="brand-lockup"><div className="brand-mark"><MessageCircle size={21}/></div><span>glassy<span className="brand-light">chat</span></span></div><div className="auth-copy"><p className="eyebrow">YOUR SPACE. YOUR PEOPLE.</p><h1>Conversations,<br/><em>without the noise.</em></h1><p className="muted auth-description">A thoughtful space for the people who matter. Private by design, simple by nature.</p><button className="google-button" onClick={signIn} disabled={busy || !isSupabaseConfigured}><span className="google-g">G</span>{busy ? 'Connecting to Google…' : 'Continue with Google'}<span className="button-arrow">↗</span></button>{!isSupabaseConfigured && <p className="form-error">Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to your .env.local file, then restart the app.</p>}{error && <p className="form-error">{error}</p>}<div className="secure-note"><ShieldCheck size={15}/> Secure sign-in powered by Supabase Auth</div></div><div className="auth-footer"><span>GLASSY CHAT</span><span>MADE FOR MEANINGFUL CONNECTIONS</span></div></section>
  </main>
}
