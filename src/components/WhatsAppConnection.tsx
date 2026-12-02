import React, { useEffect, useState } from 'react';
import { authenticatedFetch } from '../lib/adminApi';
import type { UserProfile } from '../types';
type Status={configured:boolean;linked:boolean;number:string|null;notifications:boolean;notificationReady:boolean};
async function whatsappApi(path:string,body?:unknown) {
  const response=await authenticatedFetch('/api/whatsapp'+path,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const data=await response.json();if(!response.ok)throw new Error(data.error || 'WhatsApp est indisponible.');return data;
}
export function WhatsAppConnection({uid}:{uid:string}) {
  const [status,setStatus]=useState<Status|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[link,setLink]=useState<{url:string;expiresAt:number}|null>(null);
  useEffect(()=>{let active=true;setStatus(null);setLink(null);void whatsappApi('/status').then(data=>{if(active)setStatus(data);}).catch(failure=>{if(active)setError(failure.message);});return()=>{active=false;};},[uid]);
  async function action(work:()=>Promise<void>){if(busy)return;setBusy(true);setError('');try{await work();}catch(failure){setError(failure instanceof Error?failure.message:'Opération non confirmée.');}finally{setBusy(false);}}
  return <section className="space-y-5 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900" aria-label="Liaison WhatsApp">
    <h3 className="text-lg font-bold">WhatsApp et tutrice Academia</h3>
    <p className="text-sm text-slate-600 dark:text-slate-300">Liez votre compte pour poser vos questions de formation et recevoir les notifications que vous avez acceptées.</p>
    {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
    <p role="status" className="text-sm font-bold">{!status?'Vérification de la liaison…':!status.configured?'Le service WhatsApp attend sa configuration par l’administrateur.':status.linked?`Numéro lié : ${status.number}`:'Votre compte n’est pas encore lié à WhatsApp.'}</p>
    <div className="flex flex-wrap gap-3">
      {status?.configured && !status.linked && <button type="button" disabled={busy} onClick={()=>void action(async()=>setLink(await whatsappApi('/link')))} className="min-h-11 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">Lier mon WhatsApp</button>}
      <button type="button" disabled={busy} onClick={()=>void action(async()=>{setStatus(await whatsappApi('/status'));setLink(null);})} className="min-h-11 rounded-xl border border-slate-300 px-4 py-2 text-sm font-bold">Vérifier ma liaison</button>
      {status?.linked && <button type="button" disabled={busy} onClick={()=>{if(window.confirm('Dissocier ce compte Academia de WhatsApp ?'))void action(async()=>{await whatsappApi('/unlink',{});setStatus(await whatsappApi('/status'));setLink(null);});}} className="min-h-11 px-4 py-2 text-sm font-bold text-red-700">Dissocier WhatsApp</button>}
    </div>
    {link && Date.now()<link.expiresAt && <div className="space-y-3 rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-sm dark:bg-emerald-950/30">
      <p>Ouvrez WhatsApp et envoyez le message prérempli au numéro professionnel doccheck. Ce message confirme que le numéro vous appartient. Le lien expire après dix minutes.</p>
      <a href={link.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center rounded-xl bg-emerald-700 px-4 py-2 font-bold text-white">Ouvrir WhatsApp pour confirmer</a>
      <p>Après confirmation, revenez ici et cliquez sur « Vérifier ma liaison ».</p>
    </div>}
    <label className="flex items-start gap-3 rounded-xl border border-slate-200 p-4 text-sm dark:border-slate-700">
      <input type="checkbox" checked={status?.notifications===true} disabled={!status?.linked || busy} onChange={event=>{const notifications=event.target.checked;void action(async()=>{await whatsappApi('/preferences',{notifications});setStatus(await whatsappApi('/status'));});}} className="mt-1 h-5 w-5" />
      <span><strong>J’accepte les notifications Academia sur WhatsApp</strong><span className="mt-1 block text-xs text-slate-500">Informations de formation et rappels. Vous pouvez retirer cet accord ici ou envoyer STOP sur WhatsApp.</span></span>
    </label>
  </section>;
}
export function WhatsAppNotifications({profiles}:{profiles:UserProfile[]}) {
  const [uid,setUid]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
  async function send(){if(busy || !uid || !message.trim())return;setBusy(true);setNotice('');try{await whatsappApi('/notify',{uid,message,requestId:crypto.randomUUID()});setNotice('Notification transmise à Meta. La réception doit être vérifiée dans WhatsApp.');setMessage('');}catch(failure){setNotice(failure instanceof Error?failure.message:'Envoi non confirmé.');}finally{setBusy(false);}}
  return <section className="space-y-4 rounded-2xl border border-slate-200 p-5 dark:border-slate-700"><h3 className="font-bold">Notification WhatsApp</h3><p className="text-xs text-slate-500">L’envoi exige un numéro lié, l’accord du destinataire et un modèle Meta approuvé. Les notifications peuvent être facturées par Meta.</p>
    <label className="block text-sm">Destinataire<select value={uid} onChange={event=>setUid(event.target.value)} disabled={busy} className="mt-1 min-h-11 w-full rounded-xl border bg-white p-2 dark:bg-slate-900"><option value="">Choisir un compte</option>{profiles.map(profile=><option key={profile.id} value={profile.id}>{profile.name} — {profile.email}</option>)}</select></label>
    <label className="block text-sm">Message<textarea rows={3} maxLength={600} value={message} disabled={busy} onChange={event=>setMessage(event.target.value)} className="mt-1 w-full rounded-xl border bg-white p-3 dark:bg-slate-900" /></label>
    <button type="button" disabled={busy || !uid || !message.trim()} onClick={()=>{if(window.confirm('Envoyer cette notification WhatsApp au compte sélectionné ? Cet envoi peut être facturé par Meta.'))void send();}} className="min-h-11 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{busy?'Envoi en cours…':'Envoyer la notification'}</button>
    {notice && <p role="status" className="text-sm">{notice}</p>}
  </section>;
}
