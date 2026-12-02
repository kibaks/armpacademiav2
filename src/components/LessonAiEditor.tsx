import React, { useState } from 'react';
import { authenticatedFetch } from '../lib/adminApi';

export function LessonAiEditor({ courseId, title, content, legalRef, onApply, autoOpen = false }: {
  courseId?: string; title: string; content: string; legalRef: string; autoOpen?: boolean; onApply: (content: string) => void;
}) {
  const [open, setOpen] = useState(autoOpen);
  const [instruction, setInstruction] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [proposal, setProposal] = useState<{ original: string; title: string; instruction: string; legalRef: string; content: string } | null>(null);
  const stale = proposal && (proposal.original !== content || proposal.title !== title || proposal.instruction !== instruction || proposal.legalRef !== legalRef);
  async function generate() {
    if (busy) return;
    setBusy(true); setError(''); setProposal(null);
    const original = content, originalTitle = title, requestInstruction = instruction, originalRef = legalRef;
    try {
      const response = await authenticatedFetch('/api/operations/revise-lesson', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ courseId, title, content, legalRef, instruction }), signal: AbortSignal.timeout(60000) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Proposition indisponible.');
      if (typeof data.content !== 'string' || !data.content.trim()) throw new Error('Le moteur n’a pas produit de proposition.');
      setProposal({ original, title: originalTitle, instruction: requestInstruction, legalRef: originalRef, content: data.content });
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Le moteur est indisponible. Réessayez.'); }
    finally { setBusy(false); }
  }
  return <div data-lesson-ai className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/50 p-3 dark:border-blue-900 dark:bg-blue-950/30">
    <button type="button" aria-expanded={open} onClick={() => setOpen(value => !value)} className="min-h-11 text-sm font-bold text-blue-800 dark:text-blue-200">Modifier avec l’IA</button>
    {open && <div className="space-y-3">
      <label className="block text-xs font-bold">Consigne de modification
        <textarea value={instruction} disabled={busy} maxLength={2000} rows={3} onChange={event => setInstruction(event.target.value)} placeholder="Ex. : simplifier cette explication, ajouter un exemple de marché de fournitures et respecter le vocabulaire de l’ARMP." className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-3 text-sm font-normal dark:border-slate-700 dark:bg-slate-900" />
      </label>
      <p className="text-xs text-slate-600 dark:text-slate-300">L’IA propose une révision de cette leçon. Relisez les références juridiques avant d’appliquer, puis enregistrez le module pour publier.</p>
      <button type="button" disabled={busy || instruction.trim().length < 5 || content.trim().length < 20} onClick={() => void generate()} className="min-h-11 rounded-lg bg-blue-800 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{busy ? 'Préparation de la proposition…' : 'Générer une proposition'}</button>
      {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
      {proposal && <div className="space-y-3">
        <label className="block text-xs font-bold">Proposition à relire<textarea readOnly rows={10} value={proposal.content} className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-3 text-sm font-normal dark:bg-slate-900" /></label>
        {stale && <p role="status" className="text-xs text-amber-800 dark:text-amber-200">La leçon ou la consigne a changé. Générez une nouvelle proposition.</p>}
        <div className="flex flex-wrap gap-3">
          <button type="button" disabled={!!stale} onClick={() => { onApply(proposal.content); setProposal(null); }} className="min-h-11 rounded-lg bg-blue-800 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">Appliquer à la leçon</button>
          <button type="button" onClick={() => setProposal(null)} className="min-h-11 px-3 text-xs font-bold">Ignorer la proposition</button>
        </div>
      </div>}
    </div>}
  </div>;
}
