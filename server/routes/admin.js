const {Router}=require('express');
const {query}=require('../db/query');
const {requireAuth}=require('./auth');
const router=Router();
router.get('/overview',requireAuth,async(req,res,next)=>{try{
 const [users,resources,requests,openRequests,deliveries,failedDeliveries,activeChats]=await Promise.all([
  query('SELECT count(*)::int AS count FROM users'),query(`SELECT count(*)::int AS count FROM educational_resources WHERE approval_status='approved'`),
  query('SELECT count(*)::int AS count FROM resource_requests'),query(`SELECT count(*)::int AS count FROM resource_requests WHERE status IN ('open','in_review')`),
  query('SELECT count(*)::int AS count FROM document_deliveries'),query(`SELECT count(*)::int AS count FROM document_deliveries WHERE status='failed'`),
  query(`SELECT count(*)::int AS count FROM conversations WHERE status='active' AND expires_at>now()`)
 ]);
 res.json({stats:{users:users.rows[0].count,resources:resources.rows[0].count,requests:requests.rows[0].count,openRequests:openRequests.rows[0].count,deliveries:deliveries.rows[0].count,failedDeliveries:failedDeliveries.rows[0].count,activeChats:activeChats.rows[0].count}});
}catch(e){next(e);}});
router.get('/users',requireAuth,async(req,res,next)=>{try{const {rows}=await query(`SELECT u.id,u.phone_e164,u.display_name,u.first_seen_at,u.last_seen_at,count(DISTINCT c.id)::int AS conversation_count FROM users u LEFT JOIN conversations c ON c.user_id=u.id GROUP BY u.id ORDER BY u.last_seen_at DESC LIMIT 300`);res.json({users:rows});}catch(e){next(e);}});
router.get('/conversations',requireAuth,async(req,res,next)=>{try{const {rows}=await query(`SELECT c.id,c.status,c.state,c.started_at,c.last_message_at,c.expires_at,u.phone_e164,u.display_name,count(m.id)::int AS message_count FROM conversations c JOIN users u ON u.id=c.user_id LEFT JOIN messages m ON m.conversation_id=c.id GROUP BY c.id,u.id ORDER BY c.last_message_at DESC LIMIT 200`);res.json({conversations:rows});}catch(e){next(e);}});
router.get('/conversations/:id/messages',requireAuth,async(req,res,next)=>{try{const {rows}=await query(`SELECT id,direction,message_type,body,delivery_status,created_at FROM messages WHERE conversation_id=$1 ORDER BY created_at ASC LIMIT 500`,[req.params.id]);res.json({messages:rows});}catch(e){next(e);}});
router.get('/audit',requireAuth,async(req,res,next)=>{try{const {rows}=await query(`SELECT a.id,a.action,a.entity_type,a.entity_id,a.metadata,a.ip_address,a.created_at,ad.email AS administrator_email FROM audit_logs a LEFT JOIN administrators ad ON ad.id=a.administrator_id ORDER BY a.created_at DESC LIMIT 300`);res.json({events:rows});}catch(e){next(e);}});
module.exports={router};
