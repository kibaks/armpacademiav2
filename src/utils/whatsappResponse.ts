export async function readWhatsAppResponse(response: Response) {
  const text = await response.text();
  let data: any;
  try { data = JSON.parse(text); } catch {
    if (response.status === 401 || response.status === 403) {
      throw new Error('Votre session doit être vérifiée. Reconnectez-vous à Academia puis réessayez.');
    }
    throw new Error('Le serveur de liaison WhatsApp a renvoyé une réponse inattendue. Actualisez Academia puis réessayez.');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('La réponse du service WhatsApp est invalide. Réessayez dans un instant.');
  }
  if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : 'WhatsApp est temporairement indisponible.');
  return data;
}
