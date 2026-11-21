const { query } = require('../db/query');

const RESOURCE_SELECT = `
  SELECT r.id, r.title, r.description, r.file_storage_key, r.file_name, r.mime_type,
         r.file_size_bytes, r.external_url, rc.code AS resource_code, rc.name AS resource_name,
         g.label AS grade_label, s.name AS subject_name, u.name AS university_name,
         uu.unit_code, uu.title AS unit_title, oc.title AS course_title,
         cc.name AS course_category
  FROM educational_resources r
  JOIN resource_categories rc ON rc.id = r.resource_category_id
  LEFT JOIN grades g ON g.id = r.grade_id
  LEFT JOIN subjects s ON s.id = r.subject_id
  LEFT JOIN universities u ON u.id = r.university_id
  LEFT JOIN university_units uu ON uu.id = r.university_unit_id
  LEFT JOIN online_courses oc ON oc.id = r.online_course_id
  LEFT JOIN course_categories cc ON cc.id = r.course_category_id
`;

async function findSchoolResources(state, resourceCode) {
  const values = [state.gradeId, state.subjectId, resourceCode, state.levelId];
  let curriculumFilter = '';
  if (state.curriculumId) {
    values.push(state.curriculumId);
    curriculumFilter = `AND r.curriculum_id = $${values.length}`;
  }
  const result = await query(
    `${RESOURCE_SELECT}
     WHERE r.grade_id = $1 AND r.subject_id = $2 AND rc.code = $3
       AND r.education_level_id = $4 AND r.approval_status = 'approved' ${curriculumFilter}
     ORDER BY r.title LIMIT 25`, values
  );
  return result.rows;
}

async function findUniversityResources(state, resourceCode) {
  if (!state.universityId || !state.unitId) return [];
  const result = await query(
    `${RESOURCE_SELECT}
     WHERE r.university_id = $1 AND r.university_unit_id = $2 AND rc.code = $3
       AND r.education_level_id = $4 AND r.approval_status = 'approved'
     ORDER BY r.title LIMIT 25`, [state.universityId, state.unitId, resourceCode, state.levelId]
  );
  return result.rows;
}

async function findOnlineResources(state, resourceCode) {
  if (!state.courseCategoryId || !state.courseId) return [];
  const result = await query(
    `${RESOURCE_SELECT}
     WHERE r.course_category_id = $1 AND r.online_course_id = $2 AND rc.code = $3
       AND r.education_level_id = $4 AND r.approval_status = 'approved'
     ORDER BY r.title LIMIT 25`, [state.courseCategoryId, state.courseId, resourceCode, state.levelId]
  );
  return result.rows;
}

async function findResources(state, resourceCode) {
  if (state.levelCode === 'university') return findUniversityResources(state, resourceCode);
  if (state.levelCode === 'online') return findOnlineResources(state, resourceCode);
  return findSchoolResources(state, resourceCode);
}

function summarizeContext(state) {
  return {
    education_level_id: state.levelId || null,
    curriculum_id: state.curriculumId || null,
    grade_id: state.gradeId || null,
    subject_id: state.subjectId || null,
    university_name: state.universityName || null,
    unit_code: state.unitCode || null,
    unit_title: state.unitTitle || null,
    course_title: state.courseTitle || null,
    requested_type: state.resourceType || null
  };
}

module.exports = { RESOURCE_SELECT, findResources, findSchoolResources, findUniversityResources, findOnlineResources, summarizeContext };
