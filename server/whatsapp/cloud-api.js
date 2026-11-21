const fs = require('node:fs/promises');
const path = require('node:path');

function credentials() {
  const { WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID } = process.env;
  if (!WHATSAPP_ACCESS_TOKEN || !WHATSAPP_PHONE_NUMBER_ID) throw new Error('WhatsApp Cloud API credentials are not configured.');
  const version = process.env.WHATSAPP_API_VERSION;
  if (!/^v\d+\.\d+$/.test(version || '')) throw new Error('Set WHATSAPP_API_VERSION to a currently supported Graph API version.');
  return { token: WHATSAPP_ACCESS_TOKEN, phoneId: WHATSAPP_PHONE_NUMBER_ID, graphBase: `https://graph.facebook.com/${version}` };
}

async function graphRequest(url, init) {
  const response = await fetch(url, init);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error?.message || `WhatsApp API request failed (${response.status}).`);
  return data;
}

async function sendText(to, text) {
  const { token, phoneId, graphBase } = credentials();
  return graphRequest(`${graphBase}/${phoneId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'text', text: { preview_url: false, body: String(text).slice(0, 4096) } })
  });
}

async function sendDocument(to, storageKey, fileName, caption = '') {
  const { token, phoneId, graphBase } = credentials();
  const root = path.resolve(process.env.UPLOAD_DIR || './storage/uploads');
  const file = path.resolve(root, storageKey);
  if (!file.startsWith(`${root}${path.sep}`)) throw new Error('Invalid resource storage key.');
  const buffer = await fs.readFile(file);
  const form = new FormData();
  form.set('messaging_product', 'whatsapp');
  form.set('type', 'application/pdf');
  form.set('file', new Blob([buffer], { type: 'application/pdf' }), path.basename(fileName || 'learning-resource.pdf'));
  const upload = await graphRequest(`${graphBase}/${phoneId}/media`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
  return graphRequest(`${graphBase}/${phoneId}/messages`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'document', document: { id: upload.id, filename: path.basename(fileName || 'learning-resource.pdf'), caption: String(caption).slice(0, 1024) } })
  });
}

module.exports = { sendText, sendDocument };
