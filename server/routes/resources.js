const { Router } = require('express');
const multer = require('multer');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { z } = require('zod');
const { query } = require('../db/query');
const { requireAuth, requireRole } = require('./auth');
const { audit } = require('../services/audit');

const router = Router();
const root = path.resolve(process.env.UPLOAD_DIR || './storage/uploads');
const maxBytes = Math.max(1, Number(process.env.MAX_UPLOAD_MB || 20)) * 1024 * 1024;
const storage = multer.diskStorage({
  destination: async (req, file, callback) => {
    try { await fs.mkdir(root, { recursive: true }); callback(null, root); }
    catch (error) { callback(error); }
  },
  filename: (req, file, callback) => callback(null, `${crypto.randomUUID()}.pdf`)
});
const upload = multer({
  storage,
  limits: { fileSize: maxBytes, files: 1 },
  fileFilter: (req, file, callback) => {
    const valid = file.mimetype === 'application/pdf' && path.extname(file.originalname).toLowerCase() === '.pdf';
    callback(valid ? null : new Error('Only PDF documents are accepted.'), valid);
  }
});
const optionalUuid = z.preprocess((value) => value === '' ? null : value, z.string().uuid().nullable().optional());
const resourceSchema = z.object({
  title: z.string().trim().min(2).max(240),
  description: z.string().trim().max(2000).optional().default(''),
  educationLevelId: optionalUuid,
  curriculumId: optionalUuid,
  gradeId: optionalUuid,
  subjectId: optionalUuid,
  universityId: optionalUuid,
  universityUnitId: optionalUuid,
  courseCategoryId: optionalUuid,
  onlineCourseId: optionalUuid,
  resourceCategoryId: z.string().uuid(),
  licenseName: z.string().trim().max(160).optional().default(''),
  externalUrl: z.union([z.string().url().max(2000), z.literal('')]).optional().default('')
});
const listResources = `
  SELECT r.id,r.title,r.description,r.education_level_id,r.curriculum_id,r.grade_id,r.subject_id,
    r.university_id,r.university_unit_id,r.course_category_id,r.online_course_id,r.resource_category_id,
    r.file_name,r.mime_type,r.file_size_bytes,r.external_url,r.license_name,r.approval_status,r.created_at,
    el.name AS level_name,el.code AS level_code,g.label AS grade_label,g.section,s.name AS subject_name,
    rc.name AS resource_type,rc.code AS resource_code,u.name AS university_name,uu.unit_code,
    uu.title AS unit_title,oc.title AS course_title
  FROM educational_resources r
  LEFT JOIN education_levels el ON el.id=r.education_level_id
  LEFT JOIN grades g ON g.id=r.grade_id
  LEFT JOIN subjects s ON s.id=r.subject_id
  JOIN resource_categories rc ON rc.id=r.resource_category_id
  LEFT JOIN universities u ON u.id=r.university_id
  LEFT JOIN university_units uu ON uu.id=r.university_unit_id
  LEFT JOIN online_courses oc ON oc.id=r.online_course_id`;

async function validateContext(resource) {
  if (!resource.educationLevelId) return 'Choose an education level for this resource.';
  const levelResult = await query('SELECT code FROM education_levels WHERE id=$1 AND active=true', [resource.educationLevelId]);
  const levelCode = levelResult.rows[0]?.code;
  if (!levelCode) return 'The selected education level is not active.';
  let moduleCode = levelCode;
  if (['primary', 'high_school'].includes(levelCode)) {
    if (!resource.gradeId || !resource.subjectId) return 'School resources require both a grade/class and a subject.';
    const gradeResult = await query('SELECT education_level_id,curriculum_id,section FROM grades WHERE id=$1 AND active=true', [resource.gradeId]);
    const grade = gradeResult.rows[0];
    if (!grade || grade.education_level_id !== resource.educationLevelId) return 'The selected class does not belong to this education level.';
    if (resource.curriculumId && grade.curriculum_id !== resource.curriculumId) return 'The selected class does not belong to that curriculum.';
    const subjectResult = await query('SELECT 1 FROM grade_subjects WHERE grade_id=$1 AND subject_id=$2', [resource.gradeId, resource.subjectId]);
    if (!subjectResult.rowCount) return 'The selected subject is not applicable to this grade.';
    if (levelCode === 'primary' && grade.section === 'Junior School') moduleCode = 'junior';
  } else if (levelCode === 'university') {
    if (!resource.universityId || !resource.universityUnitId) return 'University resources require a university and an exact unit.';
    const unit = await query('SELECT 1 FROM university_units WHERE id=$1 AND university_id=$2 AND active=true', [resource.universityUnitId, resource.universityId]);
    if (!unit.rowCount) return 'The selected unit does not belong to that university.';
  } else if (levelCode === 'online') {
    if (!resource.courseCategoryId || !resource.onlineCourseId) return 'Online learning resources require a category and course/topic.';
    const course = await query('SELECT 1 FROM online_courses WHERE id=$1 AND category_id=$2 AND active=true', [resource.onlineCourseId, resource.courseCategoryId]);
    if (!course.rowCount) return 'The selected course does not belong to that skills category.';
  }
  const type = await query('SELECT menu_levels FROM resource_categories WHERE id=$1 AND active=true', [resource.resourceCategoryId]);
  if (!type.rowCount) return 'The selected resource type is not active.';
  if (!type.rows[0].menu_levels.includes(moduleCode)) return 'This resource type is not enabled for the selected learning pathway.';
  return null;
}

async function approvedSourceFor(urlText) {
  if (!urlText) return null;
  const url = new URL(urlText);
  if (url.protocol !== 'https:') throw Object.assign(new Error('External resources must use HTTPS.'), { status: 400 });
  const sources = await query('SELECT id,base_url FROM approved_sources WHERE enabled=true');
  const source = sources.rows.find((row) => {
    try { return new URL(row.base_url).host === url.host; } catch { return false; }
  });
  if (!source) throw Object.assign(new Error('This URL is not hosted by an administrator-approved source.'), { status: 400 });
  return source.id;
}

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
    const { rows } = await query(`${listResources} ORDER BY r.created_at DESC LIMIT $1`, [limit]);
    res.json({ resources: rows });
  } catch (error) { next(error); }
});

router.post('/', requireRole('superadmin', 'admin', 'editor'), upload.single('file'), async (req, res, next) => {
  const fileKey = req.file?.filename;
  try {
    const parsed = resourceSchema.safeParse(req.body);
    if (!parsed.success) {
      if (fileKey) await fs.unlink(path.join(root, fileKey)).catch(() => {});
      return res.status(400).json({ error: 'Invalid resource data.', details: parsed.error.flatten() });
    }
    const data = parsed.data;
    if (!req.file && !data.externalUrl) return res.status(400).json({ error: 'Upload a PDF or provide an approved HTTPS resource link.' });
    if (req.file) {
      const handle = await fs.open(path.join(root, fileKey), 'r');
      const header = Buffer.alloc(5);
      await handle.read(header, 0, 5, 0);
      await handle.close();
      if (header.toString() !== '%PDF-') {
        await fs.unlink(path.join(root, fileKey)).catch(() => {});
        return res.status(400).json({ error: 'The uploaded file is not a valid PDF.' });
      }
    }
    const contextError = await validateContext(data);
    if (contextError) {
      if (fileKey) await fs.unlink(path.join(root, fileKey)).catch(() => {});
      return res.status(400).json({ error: contextError });
    }
    if (data.externalUrl && !data.licenseName) {
      if (fileKey) await fs.unlink(path.join(root, fileKey)).catch(() => {});
      return res.status(400).json({ error: 'Record the source license or authorization before adding an external resource.' });
    }
    const sourceId = await approvedSourceFor(data.externalUrl);
    const approvalStatus = fileKey ? 'pending' : 'approved';
    const result = await query(
      `INSERT INTO educational_resources(title,description,education_level_id,curriculum_id,grade_id,subject_id,
       university_id,university_unit_id,course_category_id,online_course_id,resource_category_id,file_storage_key,
       file_name,mime_type,file_size_bytes,external_url,source_id,license_name,approval_status,created_by)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) RETURNING id,title,approval_status`,
      [data.title,data.description,data.educationLevelId,data.curriculumId,data.gradeId,data.subjectId,
       data.universityId,data.universityUnitId,data.courseCategoryId,data.onlineCourseId,data.resourceCategoryId,
       fileKey || null,req.file?.originalname || null,req.file?.mimetype || null,req.file?.size || null,
       data.externalUrl || null,sourceId,data.licenseName || null,approvalStatus,req.session.admin.id]
    );
    await audit(req.session.admin.id, 'resource.create', 'educational_resource', result.rows[0].id, { title: data.title }, req.ip);
    res.status(201).json({ resource: result.rows[0] });
  } catch (error) {
    if (fileKey) await fs.unlink(path.join(root, fileKey)).catch(() => {});
    next(error);
  }
});

router.patch('/:id', requireRole('superadmin', 'admin', 'editor'), async (req, res, next) => {
  try {
    const existingResult = await query('SELECT * FROM educational_resources WHERE id=$1', [req.params.id]);
    const existing = existingResult.rows[0];
    if (!existing) return res.status(404).json({ error: 'Resource not found.' });
    const allowed = {
      title: 'title', description: 'description', educationLevelId: 'education_level_id', curriculumId: 'curriculum_id',
      gradeId: 'grade_id', subjectId: 'subject_id', universityId: 'university_id', universityUnitId: 'university_unit_id',
      courseCategoryId: 'course_category_id', onlineCourseId: 'online_course_id', resourceCategoryId: 'resource_category_id',
      externalUrl: 'external_url', licenseName: 'license_name'
    };
    const fields = Object.keys(req.body || {}).filter((key) => Object.hasOwn(allowed, key));
    if (!fields.length) return res.status(400).json({ error: 'Provide resource fields to update.' });
    const merged = {
      title: existing.title, description: existing.description,
      educationLevelId: existing.education_level_id, curriculumId: existing.curriculum_id, gradeId: existing.grade_id,
      subjectId: existing.subject_id, universityId: existing.university_id, universityUnitId: existing.university_unit_id,
      courseCategoryId: existing.course_category_id, onlineCourseId: existing.online_course_id,
      resourceCategoryId: existing.resource_category_id, externalUrl: existing.external_url || '', licenseName: existing.license_name || ''
    };
    for (const key of fields) merged[key] = req.body[key] === '' && key !== 'externalUrl' ? null : req.body[key];
    const parsed = resourceSchema.safeParse(merged);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid resource data.', details: parsed.error.flatten() });
    const data = parsed.data;
    const contextError = await validateContext(data);
    if (contextError) return res.status(400).json({ error: contextError });
    if (data.externalUrl && !data.licenseName) return res.status(400).json({ error: 'Record the source license or authorization before adding an external resource.' });
    const sourceId = await approvedSourceFor(data.externalUrl);
    const updateFields = [...fields];
    if (fields.includes('externalUrl')) updateFields.push('sourceId');
    const columnNames = { ...allowed, sourceId: 'source_id' };
    const values = updateFields.map((key) => key === 'sourceId' ? sourceId : data[key]);
    values.push(req.params.id);
    const result = await query(
      `UPDATE educational_resources SET ${updateFields.map((key,index)=>`${columnNames[key]}=$${index+1}`).join(',')},updated_at=now() WHERE id=$${values.length} RETURNING id,title,updated_at`,
      values
    );
    await audit(req.session.admin.id, 'resource.update', 'educational_resource', result.rows[0].id, { fields: updateFields }, req.ip);
    res.json({ resource: result.rows[0] });
  } catch (error) { next(error); }
});

router.patch('/:id/status', requireRole('superadmin', 'admin', 'editor'), async (req, res, next) => {
  try {
    const status = z.enum(['approved', 'pending', 'rejected']).safeParse(req.body.status);
    if (!status.success) return res.status(400).json({ error: 'Invalid status.' });
    const result = await query('UPDATE educational_resources SET approval_status=$1,updated_at=now() WHERE id=$2 RETURNING id,title,approval_status', [status.data, req.params.id]);
    if (!result.rowCount) return res.status(404).json({ error: 'Resource not found.' });
    await audit(req.session.admin.id, 'resource.status_change', 'educational_resource', req.params.id, { status: status.data }, req.ip);
    res.json({ resource: result.rows[0] });
  } catch (error) { next(error); }
});

router.delete('/:id', requireRole('superadmin', 'admin'), async (req, res, next) => {
  try {
    const result = await query(`UPDATE educational_resources SET approval_status='rejected',updated_at=now() WHERE id=$1 RETURNING id,title`, [req.params.id]);
    if (!result.rowCount) return res.status(404).json({ error: 'Resource not found.' });
    await audit(req.session.admin.id, 'resource.archive', 'educational_resource', req.params.id, {}, req.ip);
    res.json({ ok: true });
  } catch (error) { next(error); }
});

router.get('/requests', requireAuth, async (req, res, next) => {
  try {
    const { rows } = await query(`SELECT rr.*,u.phone_e164,el.name AS level_name,g.label AS grade_label,s.name AS subject_name FROM resource_requests rr JOIN users u ON u.id=rr.user_id LEFT JOIN education_levels el ON el.id=rr.education_level_id LEFT JOIN grades g ON g.id=rr.grade_id LEFT JOIN subjects s ON s.id=rr.subject_id ORDER BY rr.created_at DESC LIMIT 200`);
    res.json({ requests: rows });
  } catch (error) { next(error); }
});
router.patch('/requests/:id', requireRole('superadmin', 'admin', 'editor'), async (req, res, next) => {
  try {
    const parsed = z.object({ status: z.enum(['open','in_review','fulfilled','closed']), administratorNote: z.string().max(2000).optional() }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid request update.' });
    const result = await query(`UPDATE resource_requests SET status=$1,administrator_note=$2,updated_at=now() WHERE id=$3 RETURNING id,status,administrator_note`, [parsed.data.status,parsed.data.administratorNote||null,req.params.id]);
    if (!result.rowCount) return res.status(404).json({ error: 'Resource request not found.' });
    await audit(req.session.admin.id, 'resource_request.update', 'resource_request', req.params.id, { status: parsed.data.status }, req.ip);
    res.json({ request: result.rows[0] });
  } catch (error) { next(error); }
});

router.get('/deliveries', requireAuth, async (req, res, next) => {
  try {
    const { rows } = await query(`SELECT d.*,u.phone_e164,r.title AS resource_title FROM document_deliveries d JOIN users u ON u.id=d.user_id LEFT JOIN educational_resources r ON r.id=d.resource_id ORDER BY d.created_at DESC LIMIT 200`);
    res.json({ deliveries: rows });
  } catch (error) { next(error); }
});
router.post('/deliveries/:id/retry', requireRole('superadmin', 'admin', 'editor'), async (req, res, next) => {
  try {
    const { rows } = await query(`SELECT d.id,d.user_id,u.phone_e164,r.file_storage_key,r.file_name,r.external_url,r.title,r.id AS resource_id,rc.name AS resource_name FROM document_deliveries d JOIN users u ON u.id=d.user_id JOIN educational_resources r ON r.id=d.resource_id JOIN resource_categories rc ON rc.id=r.resource_category_id WHERE d.id=$1 AND d.status='failed'`, [req.params.id]);
    const item = rows[0];
    if (!item) return res.status(404).json({ error: 'Failed delivery not found.' });
    const { sendDocument, sendText } = require('../whatsapp/cloud-api');
    try {
      let sent;
      if (item.file_storage_key) sent = await sendDocument(item.phone_e164,item.file_storage_key,item.file_name,`Your ${item.title} is ready. Happy learning!`);
      else if (item.external_url) sent = await sendText(item.phone_e164,`Your ${item.title} is ready. Happy learning!\n${item.external_url}`);
      else throw new Error('The resource file is no longer available.');
      await query(`UPDATE document_deliveries SET status='sent',attempt_count=attempt_count+1,last_error=NULL,whatsapp_message_id=$2,delivered_at=now(),updated_at=now() WHERE id=$1`, [item.id,sent?.messages?.[0]?.id || null]);
      res.json({ ok: true });
    } catch (error) {
      await query(`UPDATE document_deliveries SET attempt_count=attempt_count+1,last_error=$2,updated_at=now() WHERE id=$1`, [item.id,error.message.slice(0,500)]);
      res.status(502).json({ error: 'Delivery retry failed.' });
    }
  } catch (error) { next(error); }
});

module.exports = { router };
