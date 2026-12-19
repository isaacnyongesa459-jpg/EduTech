const { query, transaction } = require('../db/query');
const { LEVELS, LEVEL_WELCOME, CONTROL_HELP, INVALID_CHOICE, numbered, normalize, choose } = require('./menus');
const { findResources, summarizeContext } = require('../services/resource-search');

const RESOURCE_ALIASES = {
  solved_examples: ['solved examples', 'examples'],
  practice_exercises: ['practice exercises', 'practical exercises', 'exercises'],
  learning_notes: ['learning notes', 'notes'],
  lecture_notes: ['lecture notes', 'notes'],
  revision_materials: ['revision materials', 'revision'],
  assessment_papers: ['assessment papers', 'assessment'],
  kcse_past_papers: ['kcse past papers', 'past papers', 'past paper'],
  unit_past_papers: ['unit past papers', 'past papers', 'past paper'],
  course_completion_resources: ['course completion resources', 'completion'],
  step_by_step_tutorials: ['step by step tutorials', 'tutorials']
};

function withControls(text) { return `${text}${CONTROL_HELP}`; }
function options(title, items) { return `${title}\n\n${numbered(items)}${CONTROL_HELP}`; }
function snapshot(state) {
  const { history, ...rest } = state;
  return rest;
}
function advance(state, next) {
  return { ...next, history: [...(state.history || []).slice(-7), snapshot(state)] };
}
function levelOption(value) {
  const input = normalize(value);
  if (/^\d+$/.test(input)) return LEVELS[Number(input) - 1] || null;
  return LEVELS.find((item) => item.aliases.some((alias) => normalize(alias) === input)) || null;
}
function control(value) {
  const text = normalize(value);
  if (['menu', 'main menu', 'home', 'start over'].includes(text)) return 'menu';
  if (['back', 'previous', 'go back'].includes(text)) return 'back';
  if (['cancel', 'stop', 'quit', 'end'].includes(text)) return 'cancel';
  if (['restart', 'reset'].includes(text)) return 'restart';
  return null;
}

async function levelMenu() {
  return { step: 'level', history: [] };
}

async function listGrades(state) {
  const result = await query(
    `SELECT id, code, label FROM grades WHERE education_level_id = $1 AND curriculum_id = $2 AND active = true AND ($3::text IS NULL OR section = $3) ORDER BY sort_order`,
    [state.levelId, state.curriculumId, state.section || null]
  );
  return result.rows;
}

async function listSubjects(gradeId) {
  const result = await query(
    `SELECT s.id, s.code, s.name AS label FROM grade_subjects gs JOIN subjects s ON s.id=gs.subject_id WHERE gs.grade_id=$1 AND s.active=true ORDER BY s.name`,
    [gradeId]
  );
  return result.rows;
}

async function getResourceTypes(levelCode, section) {
  const key = levelCode === 'primary' && section === 'Junior School' ? 'junior' : levelCode;
  return (await query(
    `SELECT code, name AS label FROM resource_categories
     WHERE active=true AND $1 = ANY(menu_levels) ORDER BY name`, [key]
  )).rows;
}

function contextLabel(state) {
  return [state.gradeLabel, state.subjectName, state.unitCode && state.unitTitle && state.unitCode !== state.unitTitle ? `${state.unitCode} · ${state.unitTitle}` : state.unitTitle || state.unitCode, state.courseTitle, state.section]
    .filter(Boolean).join(' · ');
}
function typeMenuMessage(state) {
  const context = contextLabel(state);
  const title = context
    ? `Great choice — *${context}*.\n\nWhat type of resource would you like?`
    : 'What type of resource would you like?';
  return options(title, state.resourceTypes.map((item) => [item.code, item.label]));
}
async function invalidReply(state) {
  return `${INVALID_CHOICE}${await promptForState(state)}`;
}

async function listCourseCategories() {
  return (await query('SELECT id, code, name AS label FROM course_categories WHERE active=true ORDER BY sort_order')).rows;
}
async function listCourses(categoryId) {
  return (await query('SELECT id, code, title AS label FROM online_courses WHERE category_id=$1 AND active=true ORDER BY title', [categoryId])).rows;
}

async function resourceList(state) {
  const types = state.resourceTypes;
  const selected = choose(state.input, types, (item) => [item.label, item.code, ...(RESOURCE_ALIASES[item.code] || [])]);
  if (!selected) return { state, reply: `${INVALID_CHOICE}${typeMenuMessage(state)}` };
  const next = { ...state, resourceType: selected.code };
  const resources = await findResources(next, selected.code);
  if (!resources.length) {
    const ctx = summarizeContext(next);
    await query(
      `INSERT INTO resource_requests(user_id,conversation_id,education_level_id,curriculum_id,grade_id,subject_id,university_name,unit_code,unit_title,course_title,requested_type,details)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [next.userId,next.conversationId,ctx.education_level_id,ctx.curriculum_id,ctx.grade_id,ctx.subject_id,ctx.university_name,ctx.unit_code,ctx.unit_title,next.courseTitle,ctx.requested_type,'No approved exact-match resource was available in the catalog.']
    );
    return { state: { ...next, step: 'resource_type' }, reply: withControls('🔍 I could not find an approved resource matching that exact class, subject or unit yet — I never substitute a different one.\n\n✅ I have sent a resource request to the EduTech team for review. Meanwhile, you can choose another resource type below, or reply *menu* to explore a different pathway.') };
  }
  if (resources.length === 1) return { state: { ...next, step: 'resource_type' }, pendingResource: resources[0] };
  const choiceState = advance(next, { ...next, step: 'resource_choice', resources: resources.map(({ id, title }) => ({ id, title })) });
  return { state: choiceState, reply: options('📄 I found these matching resources. Reply with a number to choose one:', choiceState.resources.map((item) => [item.id, item.title])) };
}

async function sendDocument(to, resource, context) {
  const { sendText, sendDocument } = require('./cloud-api');
  const label = [context.subjectName, context.gradeLabel, context.unitTitle, context.courseTitle].filter(Boolean).join(' ');
  const intro = `Your ${label || 'learning'} ${resource.resource_name.toLowerCase()} is ready.\n\nPlease find your document attached. Happy learning!`;
  if (resource.file_storage_key) {
    return await sendDocument(to, resource.file_storage_key, resource.file_name, intro);
  } else if (resource.external_url) {
    return await sendText(to, `${intro}\n${resource.external_url}`);
  }
}

async function deliverResource(state, resource) {
  const { rows } = await query(`INSERT INTO document_deliveries(user_id,conversation_id,resource_id,status,attempt_count) VALUES($1,$2,$3,'queued',0) RETURNING id`, [state.userId,state.conversationId,resource.id]);
  const deliveryId = rows[0].id;
  try {
    const sent = await sendDocument(state.phone, resource, state);
    await query(`UPDATE document_deliveries SET status='sent',attempt_count=attempt_count+1,whatsapp_message_id=$2,delivered_at=now(),updated_at=now() WHERE id=$1`, [deliveryId,sent?.messages?.[0]?.id || null]);
    return { state: { ...state, step: 'resource_type', resources: undefined }, reply: withControls('✅ Your document has been sent. Happy learning!\n\nWant another resource? Choose a type below, or reply *menu* to change pathway.') };
  } catch (error) {
    await query(`UPDATE document_deliveries SET status='failed',attempt_count=attempt_count+1,last_error=$2,updated_at=now() WHERE id=$1`, [deliveryId,error.message.slice(0,500)]);
    return { state: { ...state, step: 'resource_type', resources: undefined }, reply: withControls('⚠️ I found your resource, but could not deliver it just now. The delivery was recorded so the team can retry it. Please try again shortly, or choose another resource type below.') };
  }
}

async function processInput(phone, name, messageId, input) {
  const clean = String(input || '').trim();
  const ctl = control(clean);
  const result = await transaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [phone]);
    const user = await client.query(
      `INSERT INTO users(phone_e164,display_name) VALUES($1,$2)
       ON CONFLICT(phone_e164) DO UPDATE SET display_name=COALESCE(EXCLUDED.display_name,users.display_name),last_seen_at=now()
       RETURNING id`, [phone,name || null]
    );
    const userId = user.rows[0].id;
    await client.query(`UPDATE conversations SET status='expired' WHERE user_id=$1 AND status='active' AND expires_at < now()`, [userId]);
    let found = await client.query(`SELECT * FROM conversations WHERE user_id=$1 AND status='active' FOR UPDATE`, [userId]);
    let convo;
    if (!found.rowCount) {
      const created = await client.query(`INSERT INTO conversations(user_id,state) VALUES($1,'{"step":"level","history":[]}'::jsonb) RETURNING *`, [userId]);
      convo = created.rows[0];
    } else convo = found.rows[0];
    const insertMessage = await client.query(
      `INSERT INTO messages(conversation_id,user_id,whatsapp_message_id,direction,message_type,body)
       VALUES($1,$2,$3,'inbound','text',$4) ON CONFLICT(whatsapp_message_id) DO NOTHING RETURNING id`,
      [convo.id,userId,messageId,clean]
    );
    if (!insertMessage.rowCount) return { duplicate: true };
    let state = { ...convo.state, userId, conversationId: convo.id, phone };
    let reply;
    let pendingResource;
    if (!clean || /^(hi|hello|hey|help|start)$/i.test(clean)) {
      state = await levelMenu();
      reply = LEVEL_WELCOME + CONTROL_HELP;
    } else if (ctl === 'cancel') {
      await client.query(`UPDATE conversations SET status='closed',last_message_at=now() WHERE id=$1`, [convo.id]);
      return { reply: '👋 Your EduTech session is closed. Send *Hello* whenever you would like to begin again. Happy learning!' };
    } else if (ctl === 'restart' || ctl === 'menu') {
      state = await levelMenu();
      reply = LEVEL_WELCOME + CONTROL_HELP;
    } else {
      if (ctl === 'back') {
        const history = state.history || [];
        if (history.length) state = { ...history[history.length - 1], history: history.slice(0, -1), userId, conversationId: convo.id, phone };
        else state = await levelMenu();
        reply = await promptForState(state);
      } else {
        state.input = clean;
        const result = await advanceState(state);
        state = result.state;
        reply = result.reply;
        pendingResource = result.pendingResource;
      }
    }
    await client.query(`UPDATE conversations SET state=$2,last_message_at=now(),expires_at=now()+interval '30 minutes' WHERE id=$1`, [convo.id,JSON.stringify(state)]);
    return { userId, conversationId: convo.id, reply, state, pendingResource };
  });
  if (result?.pendingResource) {
    const delivery = await deliverResource(result.state, result.pendingResource);
    return { ...result, state: delivery.state, reply: delivery.reply, pendingResource: undefined };
  }
  return result;
}

async function promptForState(state) {
  if (state.step === 'level') return LEVEL_WELCOME + CONTROL_HELP;
  if (state.step === 'primary_section') return options('Which section are you studying? Reply with a number:', ['Primary School (Grades 1–6)','Junior School (Grades 7–9)']);
  if (state.step === 'curriculum') return options('Which high-school curriculum pathway are you following?', ['Competency-Based Curriculum (CBC)','Legacy 8-4-4 Curriculum (KCSE)']);
  if (state.step === 'grade') return options('Which class or grade are you in?', (await listGrades(state)).map((item) => [item.code,item.label]));
  if (state.step === 'subject') return options(state.gradeLabel ? `Which subject in *${state.gradeLabel}*?` : 'Please select a subject:', (await listSubjects(state.gradeId)).map((item) => [item.code,item.label]));
  if (state.step === 'resource_type') return typeMenuMessage(state);
  if (state.step === 'university') return withControls('🎓 Welcome to the University Learning Section.\n\nPlease type the name of your university.\n\nExample: *University of Embu*');
  if (state.step === 'unit') return withControls('Please type the unit code or unit title you are looking for.\n\nFor example: *EDU 401* or *Introduction to Programming*\n\nTip: copy the code exactly as it appears on your timetable so we match the right unit.');
  if (state.step === 'course_category') return options('Choose a professional-skills category to explore:', (await listCourseCategories()).map((item) => [item.code,item.label]));
  if (state.step === 'course') return options(state.courseCategoryName ? `Choose a course or topic in *${state.courseCategoryName}*:` : 'Choose a course or topic:', (await listCourses(state.courseCategoryId)).map((item) => [item.code,item.label]));
  return withControls('Please select an option from the menu.');
}

async function advanceState(state) {
  const value = state.input;
  const base = { ...state };
  delete base.input;
  if (state.step === 'level') {
    const selected = levelOption(value);
    if (!selected) return { state, reply: INVALID_CHOICE + LEVEL_WELCOME + CONTROL_HELP };
    const level = (await query('SELECT id,code,name FROM education_levels WHERE code=$1 AND active=true',[selected.code])).rows[0];
    if (!level) return { state, reply: LEVEL_WELCOME + CONTROL_HELP };
    const next = advance(base,{ step: selected.code === 'primary' ? 'primary_section' : selected.code === 'high_school' ? 'curriculum' : selected.code === 'university' ? 'university' : 'course_category', levelId: level.id, levelCode: level.code, history: base.history || [] });
    return { state: next, reply: await promptForState(next) };
  }
  if (state.step === 'primary_section') {
    const selected = choose(value,[{code:'primary',label:'Primary School (Grades 1–6)'},{code:'junior',label:'Junior School (Grades 7–9)'}],(x)=>[x.label,x.code,...(x.code==='primary'?['primary']:['junior'])]);
    if (!selected) return { state, reply: await invalidReply(state) };
    const curriculum = (await query(`SELECT id FROM curricula WHERE education_level_id=$1 AND code='general_primary'`,[state.levelId])).rows[0];
    const section = selected.code === 'primary' ? 'Primary School' : 'Junior School';
    const next = advance(base,{...base,step:'grade',section,curriculumId:curriculum?.id});
    return { state: next, reply: await promptForState(next) };
  }
  if (state.step === 'curriculum') {
    const selected = choose(value,[{code:'cbc',label:'Competency-Based Curriculum (CBC)'},{code:'kcse',label:'Legacy 8-4-4 Curriculum (KCSE)'}],(x)=>[x.label,x.code,...(x.code==='cbc'?['cbc','competency based curriculum','competency based','grade 10']:['kcse','legacy','8 4 4','form 1'])]);
    if (!selected) return { state, reply: await invalidReply(state) };
    const curriculum = (await query('SELECT id FROM curricula WHERE education_level_id=$1 AND code=$2',[state.levelId,selected.code])).rows[0];
    const next = advance(base,{...base,step:'grade',curriculumId:curriculum?.id,curriculumCode:selected.code});
    return { state: next, reply: await promptForState(next) };
  }
  if (state.step === 'grade') {
    const grades = await listGrades(state);
    const selected = choose(value,grades,(x)=>[x.label,x.code]);
    if (!selected) return { state, reply: await invalidReply(state) };
    const grade = grades.find((item)=>item.id===selected.id);
    const next = advance(base,{...base,step:'subject',gradeId:grade.id,gradeLabel:grade.label});
    return { state: next, reply: await promptForState(next) };
  }
  if (state.step === 'subject') {
    const subjects = await listSubjects(state.gradeId);
    const selected = choose(value,subjects,(x)=>[x.label,x.code]);
    if (!selected) return { state, reply: await invalidReply(state) };
    const next = advance(base,{...base,step:'resource_type',subjectId:selected.id,subjectName:selected.label,resourceTypes:await getResourceTypes(state.levelCode,state.section)});
    return { state: next, reply: typeMenuMessage(next) };
  }
  if (state.step === 'resource_type') return resourceList({...state,input:value});
  if (state.step === 'university') {
    const universityName = value.slice(0,200);
    const match = await query('SELECT id,name FROM universities WHERE active=true AND lower(name)=lower($1)',[universityName]);
    const next = advance(base,{...base,step:'unit',universityName,universityId:match.rows[0]?.id || null});
    return { state: next, reply: await promptForState(next) };
  }
  if (state.step === 'unit') {
    const unitInput=value.slice(0,200);
    let match=null;
    if(state.universityId){
      const result=await query(`SELECT id,unit_code,title,academic_level FROM university_units WHERE university_id=$1 AND active=true AND (lower(coalesce(unit_code,''))=lower($2) OR lower(title)=lower($2)) LIMIT 2`,[state.universityId,unitInput]);
      if(result.rowCount===1) match=result.rows[0];
    }
    const next=advance(base,{...base,step:'resource_type',unitCode:match?.unit_code || unitInput,unitTitle:match?.title || unitInput,unitId:match?.id || null,academicLevel:match?.academic_level,resourceTypes:await getResourceTypes('university')});
    return {state:next,reply:typeMenuMessage(next)};
  }
  if (state.step === 'course_category') {
    const categories=await listCourseCategories();
    const selected=choose(value,categories,(x)=>[x.label,x.code]);
    if(!selected)return {state,reply:await invalidReply(state)};
    const next=advance(base,{...base,step:'course',courseCategoryId:selected.id,courseCategoryName:selected.label});
    return {state:next,reply:await promptForState(next)};
  }
  if (state.step === 'course') {
    const courses=await listCourses(state.courseCategoryId);
    const selected=choose(value,courses,(x)=>[x.label,x.code]);
    if(!selected)return {state,reply:await invalidReply(state)};
    const next=advance(base,{...base,step:'resource_type',courseId:selected.id,courseTitle:selected.label,resourceTypes:await getResourceTypes('online')});
    return {state:next,reply:typeMenuMessage(next)};
  }
  if (state.step === 'resource_choice') {
    const selected=choose(value,state.resources,(x)=>[x.title]);
    if(!selected)return {state,reply:INVALID_CHOICE+options('Choose a matching resource:',state.resources.map((x)=>[x.id,x.title]))};
    const { RESOURCE_SELECT } = require('../services/resource-search');
    const {rows}=await query(`${RESOURCE_SELECT} WHERE r.id=$1 AND r.approval_status='approved'`,[selected.id]);
    if(!rows[0])return {state:{...base,step:'resource_type'},reply:withControls('That resource is no longer available. Please select another type.')};
    return { state: { ...base, step: 'resource_type' }, pendingResource: rows[0] };
  }
  return {state:await levelMenu(),reply:LEVEL_WELCOME+CONTROL_HELP};
}

module.exports = { processInput, promptForState, advanceState, levelOption, control, contextLabel, typeMenuMessage, invalidReply };
