const { Router } = require('express');
const { z } = require('zod');
const { query } = require('../db/query');
const { requireAuth, requireRole } = require('./auth');
const { audit } = require('../services/audit');

const router=Router();
const resources={
 levels:{table:'education_levels',order:'sort_order,name',fields:['code','name','sort_order','active'],required:['code','name'],types:{code:'text',name:'text',sort_order:'integer',active:'boolean'}},
 curricula:{table:'curricula',order:'name',fields:['education_level_id','code','name'],required:['education_level_id','code','name'],types:{education_level_id:'uuid',code:'text',name:'text'}},
 grades:{table:'grades',order:'sort_order,label',fields:['education_level_id','curriculum_id','code','label','section','sort_order','active'],required:['education_level_id','code','label'],types:{education_level_id:'uuid',curriculum_id:'uuid',code:'text',label:'text',section:'text',sort_order:'integer',active:'boolean'}},
 subjects:{table:'subjects',order:'name',fields:['code','name','education_level_id','active'],required:['code','name'],types:{code:'text',name:'text',education_level_id:'uuid',active:'boolean'}},
 universities:{table:'universities',order:'name',fields:['name','country_code','active'],required:['name'],types:{name:'text',country_code:'text',active:'boolean'}},
 units:{table:'university_units',order:'title',fields:['university_id','unit_code','title','academic_level','active'],required:['university_id','title'],types:{university_id:'uuid',unit_code:'text',title:'text',academic_level:'text',active:'boolean'}},
 categories:{table:'course_categories',order:'sort_order,name',fields:['code','name','sort_order','active'],required:['code','name'],types:{code:'text',name:'text',sort_order:'integer',active:'boolean'}},
 courses:{table:'online_courses',order:'title',fields:['category_id','code','title','level','active'],required:['category_id','code','title'],types:{category_id:'uuid',code:'text',title:'text',level:'text',active:'boolean'}},
 resourceTypes:{table:'resource_categories',order:'name',fields:['code','name','active','menu_levels'],required:['code','name'],types:{code:'text',name:'text',active:'boolean',menu_levels:'text_array'}},
 sources:{table:'approved_sources',order:'name',fields:['name','base_url','terms_url','license_name','enabled'],required:['name','base_url'],types:{name:'text',base_url:'text',terms_url:'text',license_name:'text',enabled:'boolean'}}
};
const uuidSchema=z.string().uuid();
function coerceValue(type,value){
 if(value==='' || value===undefined)return null;
 if(type==='boolean')return value===true || value==='true';
 if(type==='integer'){const n=Number(value);if(!Number.isInteger(n))throw new Error('Expected a whole number.');return n;}
 if(type==='uuid'){if(!uuidSchema.safeParse(value).success)throw new Error('Invalid identifier.');return value;}
 if(type==='text_array'){return Array.isArray(value)?value.map(String):String(value).split(',').map(x=>x.trim()).filter(Boolean);}
 return String(value).trim();
}
router.get('/grade-subjects/list',requireAuth,async(req,res,next)=>{try{const {rows}=await query(`SELECT gs.grade_id,gs.subject_id,g.label AS grade,s.name AS subject FROM grade_subjects gs JOIN grades g ON g.id=gs.grade_id JOIN subjects s ON s.id=gs.subject_id ORDER BY g.sort_order,s.name`);res.json({items:rows});}catch(e){next(e);}});
router.get('/:kind',requireAuth,async(req,res,next)=>{try{
 const spec=resources[req.params.kind];if(!spec)return res.status(404).json({error:'Unknown catalog type.'});
 const {rows}=await query(`SELECT * FROM ${spec.table} ORDER BY ${spec.order} LIMIT 500`);res.json({items:rows});
}catch(e){next(e);}});
router.post('/:kind',requireRole('superadmin','admin','editor'),async(req,res,next)=>{try{
 const spec=resources[req.params.kind];if(!spec)return res.status(404).json({error:'Unknown catalog type.'});
 const body=req.body||{};if(spec.required.some(k=>body[k]===undefined || body[k]===null || body[k]===''))return res.status(400).json({error:`Required fields: ${spec.required.join(', ')}.`});
 const fields=Object.keys(body).filter(k=>spec.fields.includes(k));if(!fields.length)return res.status(400).json({error:'No recognized catalog fields provided.'});
 const values=fields.map(k=>coerceValue(spec.types[k],body[k]));
 const sql=`INSERT INTO ${spec.table}(${fields.join(',')}) VALUES(${fields.map((_,i)=>`$${i+1}`).join(',')}) RETURNING *`;
 const result=await query(sql,values);await audit(req.session.admin.id,'catalog.create',req.params.kind,result.rows[0].id,{fields},req.ip);res.status(201).json({item:result.rows[0]});
}catch(e){if(e.code==='23505')return res.status(409).json({error:'That catalog code or name already exists.'});next(e);}});
router.patch('/:kind/:id',requireRole('superadmin','admin','editor'),async(req,res,next)=>{try{
 const spec=resources[req.params.kind];if(!spec)return res.status(404).json({error:'Unknown catalog type.'});
 const fields=Object.keys(req.body||{}).filter(k=>spec.fields.includes(k));if(!fields.length)return res.status(400).json({error:'No recognized fields to update.'});
 const values=fields.map(k=>coerceValue(spec.types[k],req.body[k]));values.push(req.params.id);
 const result=await query(`UPDATE ${spec.table} SET ${fields.map((k,i)=>`${k}=$${i+1}`).join(',')} WHERE id=$${values.length} RETURNING *`,values);
 if(!result.rowCount)return res.status(404).json({error:'Catalog entry not found.'});
 await audit(req.session.admin.id,'catalog.update',req.params.kind,req.params.id,{fields},req.ip);res.json({item:result.rows[0]});
}catch(e){if(e.code==='23505')return res.status(409).json({error:'That catalog code or name already exists.'});next(e);}});
router.delete('/:kind/:id',requireRole('superadmin','admin'),async(req,res,next)=>{try{
 const spec=resources[req.params.kind];if(!spec)return res.status(404).json({error:'Unknown catalog type.'});
 if(!spec.fields.includes('active') && !spec.fields.includes('enabled'))return res.status(400).json({error:'This catalog type cannot be disabled.'});
 const activeField=spec.fields.includes('active')?'active':'enabled';
 const result=await query(`UPDATE ${spec.table} SET ${activeField}=false WHERE id=$1 RETURNING id`,[req.params.id]);
 if(!result.rowCount)return res.status(404).json({error:'Catalog entry not found.'});
 await audit(req.session.admin.id,'catalog.disable',req.params.kind,req.params.id,{},req.ip);res.json({ok:true});
}catch(e){next(e);}});
router.put('/grade-subjects/:gradeId/:subjectId',requireRole('superadmin','admin','editor'),async(req,res,next)=>{try{
 const {gradeId,subjectId}=req.params;if(!uuidSchema.safeParse(gradeId).success||!uuidSchema.safeParse(subjectId).success)return res.status(400).json({error:'Invalid grade or subject.'});
 if(req.body.enabled===false)await query('DELETE FROM grade_subjects WHERE grade_id=$1 AND subject_id=$2',[gradeId,subjectId]);
 else await query('INSERT INTO grade_subjects(grade_id,subject_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[gradeId,subjectId]);
 await audit(req.session.admin.id,'catalog.grade_subject_link','grade_subject',null,{gradeId,subjectId,enabled:req.body.enabled!==false},req.ip);res.json({ok:true});
}catch(e){next(e);}});
module.exports={router};
