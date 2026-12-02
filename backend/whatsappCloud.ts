import { createHmac, timingSafeEqual } from 'node:crypto';
export function whatsappConfig(env: NodeJS.ProcessEnv = process.env) {
  const { WHATSAPP_ACCESS_TOKEN: token, WHATSAPP_APP_SECRET: secret, WHATSAPP_VERIFY_TOKEN: verifyToken, WHATSAPP_PHONE_NUMBER_ID: phoneId, WHATSAPP_ACCOUNT_ID: accountId, WHATSAPP_BUSINESS_NUMBER: number } = env;
  const version = env.WHATSAPP_API_VERSION || 'v25.0';
  if (env.WHATSAPP_ENABLED !== 'true' || !token || !secret || !verifyToken || !/^\d{5,25}$/.test(phoneId || '') || !/^\d{5,25}$/.test(accountId || '') || !/^\d{8,15}$/.test(number || '') || !/^v\d+\.\d+$/.test(version)) return null;
  return { token, secret, verifyToken, phoneId: phoneId!, accountId: accountId!, number: number!, version };
}
export function verifyWhatsAppSignature(body: Buffer, signature: string | undefined, secret: string) {
  if (!secret || !/^sha256=[a-f0-9]{64}$/.test(signature || '')) return false;
  return timingSafeEqual(Buffer.from(signature!.slice(7), 'hex'), createHmac('sha256', secret).update(body).digest());
}
export function sameSecret(a: string, b: string) { const x=Buffer.from(a),y=Buffer.from(b); return x.length===y.length && timingSafeEqual(x,y); }
export async function sendWhatsApp(to: string, payload: object, env = process.env, fetcher: typeof fetch = fetch) {
  const config=whatsappConfig(env);
  if (!config || !/^\d{8,15}$/.test(to)) throw new Error('WHATSAPP_NOT_CONFIGURED');
  const response=await fetcher(`https://graph.facebook.com/${config.version}/${config.phoneId}/messages`, { method:'POST', headers:{Authorization:`Bearer ${config.token}`,'Content-Type':'application/json'}, body:JSON.stringify({messaging_product:'whatsapp',recipient_type:'individual',to,...payload}),signal:AbortSignal.timeout(15000),redirect:'error' });
  const data=await response.json().catch(()=>({}));
  if (!response.ok || typeof data.messages?.[0]?.id !== 'string') throw new Error(`WHATSAPP_DELIVERY_${response.status}`);
  return data.messages[0].id as string;
}
export function sendWhatsAppText(to:string, text:string, inboundAt:number, env=process.env, fetcher:typeof fetch=fetch) {
  if (!Number.isFinite(inboundAt) || Date.now()-inboundAt>24*3600000 || inboundAt>Date.now()+300000 || !text.trim() || text.length>4000) throw new Error('WHATSAPP_REPLY_WINDOW');
  return sendWhatsApp(to,{type:'text',text:{preview_url:false,body:text}},env,fetcher);
}
export type WhatsAppText={id:string;from:string;text:string;at:number};
export function whatsappMessages(payload:any, config:NonNullable<ReturnType<typeof whatsappConfig>>):WhatsAppText[] {
  if (payload?.object!=='whatsapp_business_account' || !Array.isArray(payload.entry)) return [];
  const messages:WhatsAppText[]=[];
  for(const entry of payload.entry.slice(0,10)) {
    if(String(entry.id)!==config.accountId || !Array.isArray(entry.changes)) continue;
    for(const change of entry.changes.slice(0,10)) {
      if(change.field!=='messages' || String(change.value?.metadata?.phone_number_id)!==config.phoneId) continue;
      for(const message of (Array.isArray(change.value?.messages)?change.value.messages:[]).slice(0,10)) {
        if(message.type==='text' && typeof message.id==='string' && message.id.length<=512 && /^\d{8,15}$/.test(message.from) && typeof message.text?.body==='string' && message.text.body.length<=4000 && /^\d{1,13}$/.test(String(message.timestamp))) messages.push({id:message.id,from:message.from,text:message.text.body.trim(),at:Number(message.timestamp)*1000});
      }
    }
  }
  return messages;
}
