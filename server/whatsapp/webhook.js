const crypto = require('node:crypto');
const { Router } = require('express');
const { processInput } = require('./conversation');
const { sendText } = require('./cloud-api');
const { query } = require('../db/query');

const router = Router();

function signatureValid(rawBody, signature, secret) {
  if (!Buffer.isBuffer(rawBody) || !signature || !secret) return false;
  const expected = `sha256=${crypto.createHmac('sha256', secret).update(rawBody).digest('hex')}`;
  const left = Buffer.from(expected);
  const right = Buffer.from(signature);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

router.get('/webhook', (req, res) => {
  const verifyToken = process.env.WHATSAPP_VERIFY_TOKEN;
  if (!verifyToken || req.query['hub.mode'] !== 'subscribe' || req.query['hub.verify_token'] !== verifyToken) {
    return res.status(403).send('Webhook verification failed.');
  }
  return res.status(200).send(req.query['hub.challenge']);
});

async function deliverReply(messageId, result, phone) {
  let outbound;
  if (!result.duplicate && result.reply) {
    const inserted = await query(
      `INSERT INTO messages(conversation_id,user_id,direction,message_type,body,delivery_status,metadata)
       VALUES($1,$2,'outbound','text',$3,'queued',$4::jsonb) RETURNING id`,
      [result.conversationId || null,result.userId || null,result.reply,JSON.stringify({ in_reply_to: messageId })]
    );
    outbound = { id: inserted.rows[0].id, body: result.reply };
  } else {
    const existing = await query(
      `SELECT id,body,delivery_status FROM messages
       WHERE direction='outbound' AND metadata->>'in_reply_to'=$1 ORDER BY created_at DESC LIMIT 1`, [messageId]
    );
    outbound = existing.rows[0];
    if (!outbound || !['queued','failed'].includes(outbound.delivery_status)) return;
  }
  try {
    const sent = await sendText(phone, outbound.body);
    await query(`UPDATE messages SET whatsapp_message_id=$2,delivery_status='sent',metadata=metadata || $3::jsonb WHERE id=$1`,
      [outbound.id,sent.messages?.[0]?.id || null,JSON.stringify({ sent_at: new Date().toISOString() })]);
  } catch (error) {
    await query(`UPDATE messages SET delivery_status='failed',metadata=metadata || $2::jsonb WHERE id=$1`,
      [outbound.id,JSON.stringify({ last_error: error.message.slice(0, 500) })]);
    throw error;
  }
}

router.post('/webhook', async (req, res) => {
  if (!signatureValid(req.rawBody, req.get('x-hub-signature-256'), process.env.WHATSAPP_APP_SECRET)) {
    return res.status(401).json({ error: 'Invalid webhook signature.' });
  }
  try {
    for (const entry of req.body.entry || []) {
      for (const change of entry.changes || []) {
        const value = change.value || {};
        for (const message of value.messages || []) {
          if (message.type !== 'text' || !message.from || !message.id) continue;
          const profile = (value.contacts || []).find((contact) => contact.wa_id === message.from)?.profile?.name;
          const result = await processInput(message.from, profile, message.id, message.text?.body || '');
          await deliverReply(message.id, result, message.from);
        }
        for (const status of value.statuses || []) {
          if (!status.id) continue;
          const deliveryStatus = status.status === 'failed' ? 'failed' : 'sent';
          const metadata = JSON.stringify({ timestamp: status.timestamp, recipient_id: status.recipient_id, errors: status.errors || [] });
          await query(`UPDATE messages SET delivery_status=$2,metadata=metadata || $3::jsonb WHERE whatsapp_message_id=$1`,
            [status.id,status.status || 'unknown',metadata]);
          await query(`UPDATE document_deliveries SET status=$2,last_error=$3,delivered_at=CASE WHEN $2='sent' THEN now() ELSE delivered_at END,updated_at=now() WHERE whatsapp_message_id=$1`,
            [status.id,deliveryStatus,status.status === 'failed' ? JSON.stringify(status.errors || []).slice(0, 500) : null]);
        }
      }
    }
    return res.status(200).json({ received: true });
  } catch (error) {
    console.error(JSON.stringify({ level: 'error', event: 'whatsapp_webhook_processing_failed', message: error.message }));
    return res.status(503).json({ error: 'Webhook processing failed; the event may be retried.' });
  }
});

module.exports = { router, signatureValid };
