import { returnToHomepage } from '../utils/returnToHomepage';
import { useEffect, useState } from 'react';
import { ArmpLogo } from './ArmpLogo';
import { AuthShowcase } from './AuthShowcase';
import { ArrowLeft, ArrowRight, CheckCircle2, Eye, EyeOff, KeyRound, Lock, RefreshCw } from 'lucide-react';
import './AuthPortal.css';

export function PasswordActivation({ token, onComplete }: { token: string; onComplete: () => void }) {
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  useEffect(() => { window.history.replaceState(null, '', window.location.pathname + window.location.search); }, []);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (password !== confirmation) { setMessage('Les mots de passe doivent être identiques.'); return; }
    setBusy(true); setMessage('');
    try {
      const response = await fetch('/api/auth/password/confirm', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, password }), signal: AbortSignal.timeout(30000) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Réinitialisation indisponible.');
      setPassword(''); setConfirmation(''); setDone(true);
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Serveur indisponible.'); }
    finally { setBusy(false); }
  };
  return <main className="auth-portal auth-portal--compact grid min-h-screen grid-cols-1 bg-white text-slate-900 dark:bg-slate-950 dark:text-slate-100 lg:h-screen lg:grid-cols-12 lg:overflow-hidden">
    <AuthShowcase onClose={returnToHomepage} />
    <section className="auth-portal__panel flex flex-col bg-white dark:bg-slate-950 lg:col-span-6 lg:overflow-y-auto" aria-labelledby="password-activation-title">
      <div className="auth-portal__content w-full space-y-5">
          <button type="button" onClick={returnToHomepage} className="auth-portal__home"><ArrowLeft size={16} aria-hidden="true" />Retour à l’accueil</button>
        <header className="auth-portal__brand">
          <ArmpLogo size="lg" />
          <div className="auth-portal__brand-text"><strong>ACADEMIA</strong><span>Votre espace de formation</span></div>
        </header>
        <div className="auth-portal__welcome">
          <span className="auth-portal__eyebrow">{done ? 'VOTRE ACCÈS EST PRÊT' : 'RÉINITIALISATION'}</span>
          <h2 id="password-activation-title">{done ? <>Retrouvez<br />votre espace.</> : <>Un nouveau départ,<br />en toute sécurité.</>}</h2>
          <p>{done ? 'Votre mot de passe est enregistré. Connectez-vous avec votre adresse email et ce nouveau mot de passe.' : 'Définissez votre nouveau mot de passe pour retrouver votre espace de formation.'}</p>
        </div>
        {done ? <div className="space-y-5">
          <div role="status" className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-100">
            <CheckCircle2 className="mt-0.5 shrink-0" size={20} aria-hidden="true" /><span>Votre nouveau mot de passe a bien été enregistré.</span>
          </div>
          <button type="button" onClick={onComplete} className="auth-portal__submit flex w-full items-center justify-center gap-2 rounded-xl bg-[#0C3B7C] py-3.5 text-sm font-extrabold text-white">Retour à la connexion<ArrowRight size={16} aria-hidden="true" /></button>
        </div> : <form onSubmit={submit} className="auth-portal__credentials space-y-5">
          <div>
            <label htmlFor="activation-password" className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-300">Nouveau mot de passe</label>
            <div className="relative">
              <KeyRound className="absolute left-3.5 top-3.5 text-slate-400" size={16} aria-hidden="true" />
              <input id="activation-password" required minLength={12} maxLength={256} disabled={busy} type={showPassword ? 'text' : 'password'} autoComplete="new-password" aria-describedby="activation-password-help" value={password} onChange={event => setPassword(event.target.value)} placeholder="Votre nouveau mot de passe" className="w-full rounded-xl border border-slate-200 bg-slate-50 py-3 pl-10 pr-12 text-sm font-medium text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white" />
              <button type="button" disabled={busy} onClick={() => setShowPassword(value => !value)} aria-label={showPassword ? 'Masquer les mots de passe' : 'Afficher les mots de passe'} aria-pressed={showPassword} className="absolute right-1 top-0 grid h-11 w-11 place-items-center text-slate-500">{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button>
            </div>
            <p id="activation-password-help" className="mt-2 text-xs text-slate-500 dark:text-slate-400">12 caractères minimum.</p>
          </div>
          <div>
            <label htmlFor="activation-confirmation" className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-300">Confirmer le mot de passe</label>
            <div className="relative">
              <Lock className="absolute left-3.5 top-3.5 text-slate-400" size={16} aria-hidden="true" />
              <input id="activation-confirmation" required minLength={12} maxLength={256} disabled={busy} type={showPassword ? 'text' : 'password'} autoComplete="new-password" value={confirmation} onChange={event => setConfirmation(event.target.value)} placeholder="Saisissez-le une seconde fois" className="w-full rounded-xl border border-slate-200 bg-slate-50 py-3 pl-10 pr-4 text-sm font-medium text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white" />
            </div>
          </div>
          {message && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-100">{message}</p>}
          <button disabled={busy} className="auth-portal__submit flex w-full items-center justify-center gap-2 rounded-xl bg-[#0C3B7C] py-3.5 text-sm font-extrabold text-white disabled:opacity-50">{busy ? <><RefreshCw size={16} className="animate-spin" aria-hidden="true" />Enregistrement…</> : <>Enregistrer le mot de passe<ArrowRight size={16} aria-hidden="true" /></>}</button>
          <button type="button" disabled={busy} onClick={onComplete} className="mx-auto flex min-h-11 items-center justify-center gap-2 text-xs font-semibold text-blue-800 dark:text-blue-300"><ArrowLeft size={15} aria-hidden="true" />Retour à la connexion</button>
        </form>}
      </div>
      <footer className="auth-portal__footer"><span>ARMP · République démocratique du Congo</span><span><Lock size={12} aria-hidden="true" />Connexion sécurisée</span></footer>
    </section>
  </main>;
}
