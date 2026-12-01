import React from 'react';
import { isAssetLoadError, recoverBrowserAsset } from '../utils/assetRecovery';
import { returnToHomepage } from '../utils/returnToHomepage';

export class AssetLoadBoundary extends React.Component<React.PropsWithChildren, { error: Error | null }> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { recoverBrowserAsset(error); }
  render() {
    if (!this.state.error) return this.props.children;
    return <main role="alert" className="min-h-screen bg-slate-100 px-6 py-16 text-center text-slate-900 dark:bg-slate-950 dark:text-white">
      <div className="mx-auto max-w-lg space-y-5">
        <h1 className="text-2xl font-bold">{isAssetLoadError(this.state.error) ? 'Une mise à jour est disponible' : 'Cet espace ne peut pas être affiché'}</h1>
        <p>Rechargez la page pour retrouver votre espace. Vos données enregistrées sont conservées.</p>
        <div className="flex flex-wrap justify-center gap-3">
          <button type="button" onClick={() => window.location.reload()} className="rounded-xl bg-blue-800 px-5 py-3 font-bold text-white">Recharger la page</button>
          <button type="button" onClick={returnToHomepage} className="rounded-xl border border-slate-400 px-5 py-3 font-bold">Retour à l’accueil</button>
        </div>
      </div>
    </main>;
  }
}
