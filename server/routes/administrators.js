const {Router}=require('express');
const bcrypt=require('bcryptjs');
const {z}=require('zod');
const {query}=require('../db/query');
const {requireRole}=require('./auth');
const {audit}=require('../services/audit');
const router=Router();
router.get('/',requireRole('superadmin','admin'),async(req,res,next)=>{try{const {rows}=await query('SELECT id,name,email,role,active,created_at FROM administrators ORDER BY created_at');res.json({administrators:rows});}catch(e){next(e);}});
router.post('/',requireRole('superadmin'),async(req,res,next)=>{try{
 const parsed=z.object({name:z.string().trim().min(2).max(120),email:z.string().email().max(254),password:z.string().min(12).max(256),role:z.enum(['admin','editor','viewer'])}).safeParse(req.body);
 if(!parsed.success)return res.status(400).json({error:'Invalid administrator data.'});
 const hash=await bcrypt.hash(parsed.data.password,12);const {rows}=await query('INSERT INTO administrators(name,email,password_hash,role) VALUES($1,$2,$3,$4) RETURNING id,name,email,role,active,created_at',[parsed.data.name,parsed.data.email.toLowerCase(),hash,parsed.data.role]);
 await audit(req.session.admin.id,'administrator.create','administrator',rows[0].id,{email:rows[0].email,role:rows[0].role},req.ip);res.status(201).json({administrator:rows[0]});
}catch(e){if(e.code==='23505')return res.status(409).json({error:'An administrator with that email already exists.'});next(e);}});
router.patch('/:id',requireRole('superadmin'),async(req,res,next)=>{try{
 const parsed=z.object({role:z.enum(['superadmin','admin','editor','viewer']).optional(),active:z.boolean().optional()}).strict().safeParse(req.body);
 if(!parsed.success||!Object.keys(parsed.data||{}).length)return res.status(400).json({error:'Provide a role and/or active status.'});
 if(req.params.id===req.session.admin.id && parsed.data.active===false)return res.status(400).json({error:'You cannot disable your own account.'});
 const fields=Object.keys(parsed.data);const values=fields.map(k=>parsed.data[k]);values.push(req.params.id);
 const {rows}=await query(`UPDATE administrators SET ${fields.map((k,i)=>`${k}=$${i+1}`).join(',')},updated_at=now() WHERE id=$${values.length} RETURNING id,name,email,role,active`,values);
 if(!rows[0])return res.status(404).json({error:'Administrator not found.'});
 await audit(req.session.admin.id,'administrator.update','administrator',rows[0].id,{role:rows[0].role,active:rows[0].active},req.ip);res.json({administrator:rows[0]});
}catch(e){next(e);}});
module.exports={router};
