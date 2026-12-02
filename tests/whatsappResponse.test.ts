import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readWhatsAppResponse } from '../src/utils/whatsappResponse';

test('WhatsApp displays readable errors for HTML gateways and preserves API failures', async () => {
  await assert.rejects(readWhatsAppResponse(new Response('<!DOCTYPE html><h1>Unavailable</h1>', {status: 503})), /réponse inattendue/);
  await assert.rejects(readWhatsAppResponse(new Response('<!DOCTYPE html>', {status: 401})), /Reconnectez-vous/);
  await assert.rejects(readWhatsAppResponse(Response.json({error:'Connexion requise.'}, {status:401})), /Connexion requise/);
  await assert.rejects(readWhatsAppResponse(Response.json(null)), /invalide/);
  assert.deepEqual(await readWhatsAppResponse(Response.json({url:'https://wa.me/243902288868?text=LIER%20example',expiresAt:123})), {url:'https://wa.me/243902288868?text=LIER%20example',expiresAt:123});
});
