import express, { Router, type RequestHandler } from 'express';
import { createHash, randomBytes } from 'node:crypto';
import { waitUntil } from '@vercel/functions';
import { authenticate } from './admin.js';
import { authenticationDb } from './authStore.js';
import { readInitiationAccess } from './initiationAccess.js';
import { generateQwenTutor } from './qwenTutor.js';
import { quickTutorReply } from '../shared/tutorQuestion.js';
import knowledge from '../shared/initiationKnowledge.json' with { type: 'json' };
import { whatsappConfig, whatsappMessages, verifyWhatsAppSignature, sameSecret, sendWhatsAppText, sendWhatsApp, type WhatsAppText } from './whatsappCloud.js';
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
const fail=(status:number,error:string)=>Object.assign(new Error(error),{status});
export function createWhatsAppRouter(deps:{db?:any;authenticate?:RequestHandler;env?:NodeJS.ProcessEnv;generate?:typeof generateQwenTutor;fetcher?:typeof fetch;background?:(work:Promise<unknown>)=>void;readAccess?:typeof readInitiationAccess}={}) {
  const router=Router(), env=()=>deps.env || process.env, db=()=>deps.db || authenticationDb();
  const wrap=(fn:(req:any,res:any)=>Promise<any>):RequestHandler=>(req,res,next)=>{void fn(req,res).catch(next);};
  const background=(work:Promise<unknown>)=>{const safe=work.catch(()=>console.error('[WhatsApp] background processing unavailable'));if(deps.background)deps.background(safe);else if(process.env.VERCEL)waitUntil(safe);else void safe;};
  const reply=(message:WhatsAppText,text:string)=>sendWhatsAppText(message.from,text.slice(0,3900),message.at,env(),deps.fetcher);
  async function answer(message:WhatsAppText) {
    const event=db().collection('whatsappEvents').doc(hash(message.id));
    const claimed=await db().runTransaction(async(tx:any)=>{const previous=(await tx.get(event)).data();if(previous && !['queued','failed'].includes(previous.state))return false;tx.set(event,{...message,state:'processing',startedAt:Date.now()});return true;});
    if(!claimed)return;
    let sending=false;
    const respond=async(text:string)=>{await event.update({state:'sending'});sending=true;return reply(message,text);};
    try {
      const code=/^LIER\s+([a-f0-9]{32})$/i.exec(message.text);
      if(code){
        const linked=await db().runTransaction(async(tx:any)=>{
          const ref=db().collection('whatsappCodes').doc(hash(code[1].toLowerCase())),request=(await tx.get(ref)).data();
          if(!request || request.expiresAt<Date.now())return false;
          const byPhone=db().collection('whatsappLinks').doc('phone-'+hash(message.from)),byUser=db().collection('whatsappLinks').doc(request.uid);
          const other=(await tx.get(byPhone)).data(),previous=(await tx.get(byUser)).data();
          if(other?.uid && other.uid!==request.uid)return false;
          if(previous?.waId && previous.waId!==message.from)tx.delete(db().collection('whatsappLinks').doc('phone-'+hash(previous.waId)));
          tx.set(byPhone,{uid:request.uid});tx.set(byUser,{uid:request.uid,waId:message.from,linkedAt:Date.now(),notifications:false});tx.delete(ref);return true;
        });
        await respond(linked?'Votre compte Academia est lié à ce numéro WhatsApp. Posez une question sur votre formation en commande publique. Activez les notifications dans votre profil si vous souhaitez les recevoir.':'Ce lien est expiré ou ce numéro est déjà lié. Recommencez depuis votre profil Academia.');
      } else {
        const owner=(await db().collection('whatsappLinks').doc('phone-'+hash(message.from)).get()).data();
        const link=owner?.uid?(await db().collection('whatsappLinks').doc(owner.uid).get()).data():null;
        if(!link || link.waId!==message.from){await event.update({state:'ignored',completedAt:Date.now()});return;}
        else {
          const p=(await db().collection('users').doc(owner.uid).get()).data(),account=(await db().collection('authAccounts').doc(owner.uid).get()).data();
          if(/^STOP$/i.test(message.text)) {await db().collection('whatsappLinks').doc(owner.uid).update({notifications:false});await respond('Les notifications WhatsApp sont désactivées.');}
          else if(!p || p.disabled || account?.disabled || (account?.demoExpiresAt && account.demoExpiresAt<Date.now())) {await respond('Votre accès doit être vérifié. Reconnectez-vous à Academia pour renouveler votre accès.');}
          else if((await (deps.readAccess || readInitiationAccess)({uid:owner.uid,role:account?.role || p.role})).expired) {await respond('Votre période d’initiation est terminée. Reconnectez-vous à Academia pour valider son renouvellement.');}
          else {
            const minute=db().collection('whatsappEvents').doc('rate-'+hash(owner.uid+':'+Math.floor(Date.now()/60000)));
            const allowed=await db().runTransaction(async(tx:any)=>{const n=(await tx.get(minute)).data()?.count || 0;if(n>=5)return false;tx.set(minute,{count:n+1,at:Date.now()});return true;});
            if(!allowed){await respond('Veuillez patienter une minute avant une nouvelle question.');}
            else {
              const source=knowledge.flatMap(unit=>unit.lessons).filter(lesson=>message.text.toLocaleLowerCase('fr').split(/\W+/).filter(word=>word.length>4).some(word=>(lesson.title+' '+lesson.content).toLocaleLowerCase('fr').includes(word))).slice(0,2).map(lesson=>lesson.content).join('\n').slice(0,11000);
              const text=quickTutorReply(message.text) || await (deps.generate || generateQwenTutor)(`Tu es la tutrice de la formation Academia ARMP en RDC. Réponds uniquement aux questions de formation en commande publique et d’utilisation d’Academia, avec le jargon ARMP et des phrases simples. Ne fournis aucune donnée personnelle ou administrative. Ne prétends pas modifier un compte, attribuer une note ou débloquer un niveau. Ne donne pas de conseil hors du domaine de formation. Si une référence manque, dis qu’elle doit être vérifiée. Réponse courte, 180 mots maximum. Documents pédagogiques : ${source || 'Aucun extrait pertinent : ne pas inventer de référence.'}\nQuestion de l’apprenant : ${message.text}`,{stage:'Initiation'});
              await respond(text);
            }
          }
        }
      }
      await event.update({state:'completed',completedAt:Date.now()});
    } catch {await event.update({state:sending?'delivery_unknown':'failed',failedAt:Date.now()}).catch(()=>{});}
  }
  router.get('/webhook',(req,res)=>{
    const config=whatsappConfig(env());if(!config)return void res.sendStatus(503);
    if(req.query['hub.mode']==='subscribe' && typeof req.query['hub.verify_token']==='string' && sameSecret(req.query['hub.verify_token'],config.verifyToken) && typeof req.query['hub.challenge']==='string' && /^\d{1,40}$/.test(req.query['hub.challenge']))res.type('text/plain').send(req.query['hub.challenge']);else res.sendStatus(403);
  });
  router.post('/webhook',express.raw({type:'application/json',limit:'256kb'}),wrap(async(req,res)=>{
    const config=whatsappConfig(env());if(!config)return res.sendStatus(503);
    if(!Buffer.isBuffer(req.body) || !verifyWhatsAppSignature(req.body,req.get('x-hub-signature-256'),config.secret))return res.sendStatus(403);
    let payload;try{payload=JSON.parse(req.body.toString('utf8'));}catch{return res.sendStatus(400);}
    const messages=whatsappMessages(payload,config).filter(message=>Date.now()-message.at<24*3600000 && message.at<Date.now()+300000);
    for(const message of messages){const ref=db().collection('whatsappEvents').doc(hash(message.id));await db().runTransaction(async(tx:any)=>{if(!(await tx.get(ref)).exists)tx.set(ref,{...message,state:'queued',receivedAt:Date.now()});});}
    background((async()=>{for(const message of messages)await answer(message);})());res.sendStatus(200);
  }));
  router.use(express.json({limit:'12kb'}),deps.authenticate || authenticate,(_req,res,next)=>{res.set('Cache-Control','no-store');next();});
  router.get('/status',wrap(async(req,res)=>{const link=(await db().collection('whatsappLinks').doc(req.identity.uid).get()).data();res.json({configured:!!whatsappConfig(env()),linked:!!link?.waId,number:link?.waId?`+${link.waId}`:null,notifications:link?.notifications===true,notificationReady:!!whatsappConfig(env()) && !!env().WHATSAPP_NOTIFICATION_TEMPLATE});}));
  router.post('/link',wrap(async(req,res)=>{
    const config=whatsappConfig(env());if(!config)throw fail(503,'La connexion WhatsApp doit être configurée par l’administrateur.');
    const token=randomBytes(16).toString('hex'),expiresAt=Date.now()+10*60000;
    await db().collection('whatsappCodes').doc(hash(token)).set({uid:req.identity.uid,expiresAt});
    res.json({url:`https://wa.me/${config.number}?text=${encodeURIComponent('LIER '+token)}`,expiresAt});
  }));
  router.post('/preferences',wrap(async(req,res)=>{if(typeof req.body.notifications!=='boolean')throw fail(400,'Préférence invalide.');const ref=db().collection('whatsappLinks').doc(req.identity.uid);if(!(await ref.get()).data()?.waId)throw fail(409,'Liez votre WhatsApp avant d’activer les notifications.');await ref.update({notifications:req.body.notifications,consentAt:Date.now()});res.json({ok:true});}));
  router.post('/unlink',wrap(async(req,res)=>{await db().runTransaction(async(tx:any)=>{const ref=db().collection('whatsappLinks').doc(req.identity.uid),link=(await tx.get(ref)).data();if(link?.waId)tx.delete(db().collection('whatsappLinks').doc('phone-'+hash(link.waId)));tx.delete(ref);});res.json({ok:true});}));
  router.post('/notify',wrap(async(req,res)=>{
    if(!['super_admin','dfat_admin'].includes(req.identity.role))throw fail(403,'Action réservée aux administrateurs.');
    if(typeof req.body.uid!=='string' || req.body.uid.length>128 || typeof req.body.message!=='string' || !req.body.message.trim() || req.body.message.length>600)throw fail(400,'Destinataire et message requis.');
    const link=(await db().collection('whatsappLinks').doc(req.body.uid).get()).data();if(!link?.waId || link.notifications!==true)throw fail(409,'Ce compte n’a pas lié WhatsApp ou accepté les notifications.');
    const template=env().WHATSAPP_NOTIFICATION_TEMPLATE;if(!template || !/^[a-z0-9_]{1,512}$/.test(template))throw fail(503,'Le modèle de notification Meta n’est pas configuré.');
    const requestId=req.body.requestId;if(typeof requestId!=='string'||!/^[-a-zA-Z0-9]{16,64}$/.test(requestId))throw fail(400,'Identifiant de notification requis.');
    const ref=db().collection('whatsappEvents').doc('notification-'+hash(req.identity.uid+requestId));
    const claimed=await db().runTransaction(async(tx:any)=>{if((await tx.get(ref)).exists)return false;tx.set(ref,{state:'sending',uid:req.body.uid,createdAt:Date.now()});return true;});
    if(!claimed)throw fail(409,'Cette notification a déjà été demandée.');
    try{const id=await sendWhatsApp(link.waId,{type:'template',template:{name:template,language:{code:env().WHATSAPP_TEMPLATE_LANGUAGE || 'fr'},components:[{type:'body',parameters:[{type:'text',text:req.body.message.trim()}]}]}},env(),deps.fetcher);await ref.update({state:'sent',messageId:id});res.json({ok:true,messageId:id});}
    catch{await ref.update({state:'delivery_unknown'});throw fail(502,'L’envoi n’a pas été confirmé. Vérifiez Meta avant de réessayer.');}
  }));
  router.use((error:any,_req:any,res:any,_next:any)=>{console.error('[WhatsApp]',error.status || 'unavailable');res.status(error.status || 503).json({error:error.status?error.message:'WhatsApp est temporairement indisponible.'});});
  return router;
}
