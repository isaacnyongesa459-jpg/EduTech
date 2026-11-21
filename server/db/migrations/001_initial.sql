CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_e164 TEXT NOT NULL UNIQUE,
  display_name TEXT,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  consented_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS education_levels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS curricula (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  education_level_id UUID NOT NULL REFERENCES education_levels(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  UNIQUE (education_level_id, code)
);

CREATE TABLE IF NOT EXISTS grades (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  education_level_id UUID NOT NULL REFERENCES education_levels(id) ON DELETE CASCADE,
  curriculum_id UUID REFERENCES curricula(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  label TEXT NOT NULL,
  section TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (education_level_id, curriculum_id, code)
);

CREATE TABLE IF NOT EXISTS subjects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  education_level_id UUID REFERENCES education_levels(id) ON DELETE SET NULL,
  active BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS grade_subjects (
  grade_id UUID NOT NULL REFERENCES grades(id) ON DELETE CASCADE,
  subject_id UUID NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  PRIMARY KEY (grade_id, subject_id)
);

CREATE TABLE IF NOT EXISTS universities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  country_code CHAR(2),
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS university_units (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  university_id UUID NOT NULL REFERENCES universities(id) ON DELETE CASCADE,
  unit_code TEXT,
  title TEXT NOT NULL,
  academic_level TEXT,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (unit_code IS NULL OR length(unit_code) <= 80)
);
CREATE UNIQUE INDEX IF NOT EXISTS university_units_code_unique
  ON university_units (university_id, lower(unit_code)) WHERE unit_code IS NOT NULL;
CREATE INDEX IF NOT EXISTS university_units_title_idx ON university_units (university_id, lower(title));

CREATE TABLE IF NOT EXISTS course_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS online_courses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id UUID NOT NULL REFERENCES course_categories(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  title TEXT NOT NULL,
  level TEXT CHECK (level IS NULL OR level IN ('beginner', 'intermediate', 'advanced')),
  active BOOLEAN NOT NULL DEFAULT true,
  UNIQUE(category_id, code)
);

CREATE TABLE IF NOT EXISTS resource_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE,
  active BOOLEAN NOT NULL DEFAULT true,
  menu_levels TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[]
);

CREATE TABLE IF NOT EXISTS approved_sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  base_url TEXT NOT NULL,
  terms_url TEXT,
  license_name TEXT,
  approved_by UUID,
  enabled BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS educational_resources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  description TEXT,
  education_level_id UUID REFERENCES education_levels(id) ON DELETE SET NULL,
  curriculum_id UUID REFERENCES curricula(id) ON DELETE SET NULL,
  grade_id UUID REFERENCES grades(id) ON DELETE SET NULL,
  subject_id UUID REFERENCES subjects(id) ON DELETE SET NULL,
  university_id UUID REFERENCES universities(id) ON DELETE SET NULL,
  university_unit_id UUID REFERENCES university_units(id) ON DELETE SET NULL,
  course_category_id UUID REFERENCES course_categories(id) ON DELETE SET NULL,
  online_course_id UUID REFERENCES online_courses(id) ON DELETE SET NULL,
  resource_category_id UUID NOT NULL REFERENCES resource_categories(id),
  file_storage_key TEXT,
  file_name TEXT,
  mime_type TEXT,
  file_size_bytes BIGINT CHECK (file_size_bytes IS NULL OR file_size_bytes >= 0),
  external_url TEXT,
  source_id UUID REFERENCES approved_sources(id) ON DELETE SET NULL,
  license_name TEXT,
  approval_status TEXT NOT NULL DEFAULT 'approved' CHECK (approval_status IN ('pending', 'approved', 'rejected')),
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (file_storage_key IS NOT NULL OR external_url IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS educational_resources_match_idx
  ON educational_resources (education_level_id, curriculum_id, grade_id, subject_id, resource_category_id, approval_status);
CREATE INDEX IF NOT EXISTS educational_resources_unit_idx
  ON educational_resources (university_id, university_unit_id, resource_category_id, approval_status);
CREATE INDEX IF NOT EXISTS educational_resources_course_idx
  ON educational_resources (course_category_id, online_course_id, resource_category_id, approval_status);
CREATE INDEX IF NOT EXISTS educational_resources_title_idx ON educational_resources (lower(title));

CREATE TABLE IF NOT EXISTS administrators (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'admin' CHECK (role IN ('superadmin', 'admin', 'editor', 'viewer')),
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE approved_sources
  ADD CONSTRAINT approved_sources_approved_by_fk FOREIGN KEY (approved_by) REFERENCES administrators(id) ON DELETE SET NULL;
ALTER TABLE educational_resources
  ADD CONSTRAINT educational_resources_created_by_fk FOREIGN KEY (created_by) REFERENCES administrators(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'closed')),
  state JSONB NOT NULL DEFAULT '{"step":"level"}'::jsonb,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '30 minutes')
);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_conversation_per_user
  ON conversations(user_id) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS conversations_last_message_idx ON conversations(last_message_at DESC);

CREATE TABLE IF NOT EXISTS messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID REFERENCES conversations(id) ON DELETE SET NULL,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  whatsapp_message_id TEXT UNIQUE,
  direction TEXT NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  message_type TEXT NOT NULL DEFAULT 'text',
  body TEXT,
  delivery_status TEXT NOT NULL DEFAULT 'received',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS messages_conversation_created_idx ON messages(conversation_id, created_at DESC);

CREATE TABLE IF NOT EXISTS resource_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conversation_id UUID REFERENCES conversations(id) ON DELETE SET NULL,
  education_level_id UUID REFERENCES education_levels(id) ON DELETE SET NULL,
  curriculum_id UUID REFERENCES curricula(id) ON DELETE SET NULL,
  grade_id UUID REFERENCES grades(id) ON DELETE SET NULL,
  subject_id UUID REFERENCES subjects(id) ON DELETE SET NULL,
  university_name TEXT,
  unit_code TEXT,
  unit_title TEXT,
  course_title TEXT,
  requested_type TEXT,
  details TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_review', 'fulfilled', 'closed')),
  administrator_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS resource_requests_status_created_idx ON resource_requests(status, created_at DESC);

CREATE TABLE IF NOT EXISTS document_deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conversation_id UUID REFERENCES conversations(id) ON DELETE SET NULL,
  resource_id UUID REFERENCES educational_resources(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'failed')),
  attempt_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  whatsapp_message_id TEXT,
  delivered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS document_deliveries_status_idx ON document_deliveries(status, created_at DESC);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  administrator_id UUID REFERENCES administrators(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address INET,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_logs_created_idx ON audit_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS schema_migrations (
  name TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO education_levels (code, name, sort_order) VALUES
  ('primary', 'Primary School', 1),
  ('high_school', 'High School', 2),
  ('university', 'University', 3),
  ('online', 'Online Courses and Professional Skills', 4)
ON CONFLICT (code) DO NOTHING;

INSERT INTO curricula (education_level_id, code, name)
SELECT id, seed.code, seed.name FROM education_levels
CROSS JOIN (VALUES ('general_primary', 'Primary and Junior School'), ('cbc', 'Competency-Based Curriculum (CBC)'), ('kcse', 'Legacy 8-4-4 Curriculum (KCSE)')) AS seed(code, name)
WHERE (education_levels.code = 'primary' AND seed.code = 'general_primary')
   OR (education_levels.code = 'high_school' AND seed.code IN ('cbc', 'kcse'))
ON CONFLICT (education_level_id, code) DO NOTHING;

INSERT INTO grades (education_level_id, curriculum_id, code, label, section, sort_order)
SELECT level.id, curriculum.id, grade.code, grade.label, grade.section, grade.sort_order
FROM (VALUES
 ('primary','general_primary','G1','Grade 1','Primary School',1),('primary','general_primary','G2','Grade 2','Primary School',2),('primary','general_primary','G3','Grade 3','Primary School',3),('primary','general_primary','G4','Grade 4','Primary School',4),('primary','general_primary','G5','Grade 5','Primary School',5),('primary','general_primary','G6','Grade 6','Primary School',6),
 ('primary','general_primary','G7','Grade 7','Junior School',7),('primary','general_primary','G8','Grade 8','Junior School',8),('primary','general_primary','G9','Grade 9','Junior School',9),
 ('high_school','cbc','G10','Grade 10','CBC',10),('high_school','cbc','G11','Grade 11','CBC',11),('high_school','cbc','G12','Grade 12','CBC',12),
 ('high_school','kcse','F1','Form 1','KCSE',1),('high_school','kcse','F2','Form 2','KCSE',2),('high_school','kcse','F3','Form 3','KCSE',3),('high_school','kcse','F4','Form 4','KCSE',4)
) AS grade(level_code, curriculum_code, code, label, section, sort_order)
JOIN education_levels level ON level.code = grade.level_code
JOIN curricula curriculum ON curriculum.education_level_id = level.id AND curriculum.code = grade.curriculum_code
ON CONFLICT (education_level_id, curriculum_id, code) DO NOTHING;

INSERT INTO subjects (code, name, education_level_id)
SELECT seed.code, seed.name, level.id FROM (VALUES
 ('mathematics','Mathematics','primary'),('english','English','primary'),('kiswahili','Kiswahili','primary'),('science','Integrated Science','primary'),('social_studies','Social Studies','primary'),('creative_arts','Creative Arts','primary'),('religious_education','Religious Education','primary'),('agriculture','Agriculture','primary'),('pre_technical','Pre-Technical Studies','primary'),('life_skills','Life Skills Education','primary'),('health_education','Health Education','primary'),('ict','ICT','primary'),
 ('biology','Biology','high_school'),('chemistry','Chemistry','high_school'),('physics','Physics','high_school'),('geography','Geography','high_school'),('history','History and Government','high_school'),('business','Business Studies','high_school'),('computer_studies','Computer Studies','high_school'),('agriculture_hs','Agriculture','high_school'),('literature','Literature in English','high_school'),('french','French','high_school'),('cre','Christian Religious Education','high_school'),('ire','Islamic Religious Education','high_school'),('home_science','Home Science','high_school'),('music','Music','high_school'),('physical_education','Physical Education','high_school'),('art_design','Art and Design','high_school'),('aviation','Aviation','high_school'),('building_construction','Building and Construction','high_school'),('power_mechanics','Power Mechanics','high_school'),('woodwork','Woodwork','high_school'),('metalwork','Metalwork','high_school'),('electricity','Electricity','high_school'),('drawing_design','Drawing and Design','high_school')
) seed(code,name,level_code)
JOIN education_levels level ON level.code=seed.level_code
ON CONFLICT (code) DO NOTHING;

INSERT INTO grade_subjects (grade_id, subject_id)
SELECT g.id, s.id FROM grades g JOIN subjects s ON s.education_level_id=g.education_level_id
WHERE g.education_level_id=(SELECT id FROM education_levels WHERE code='primary')
  AND (s.code NOT IN ('pre_technical','life_skills','health_education','ict') OR g.code IN ('G7','G8','G9'))
ON CONFLICT DO NOTHING;
INSERT INTO grade_subjects (grade_id, subject_id)
SELECT g.id, s.id FROM grades g JOIN subjects s ON s.education_level_id=g.education_level_id
WHERE g.education_level_id=(SELECT id FROM education_levels WHERE code='high_school')
ON CONFLICT DO NOTHING;

INSERT INTO course_categories (code, name, sort_order) VALUES
 ('graphic_design','Graphic Design',1),('web_design','Web Design',2),('web_development','Web Development',3),('programming','Programming',4),('communication','Communication Skills',5),('teamwork','Teamwork and Collaboration',6),('management','Managerial Skills',7),('leadership','Leadership Skills',8),('digital_marketing','Digital Marketing',9),('entrepreneurship','Entrepreneurship',10),('computer_literacy','Computer Literacy',11),('data_analysis','Data Analysis',12),('artificial_intelligence','Artificial Intelligence',13),('other_skills','Other Professional Skills',14)
ON CONFLICT (code) DO NOTHING;

INSERT INTO online_courses (category_id, code, title)
SELECT category.id, seed.code, seed.title FROM (VALUES
 ('graphic_design','design-fundamentals','Design Fundamentals'),('graphic_design','colour-theory','Colour Theory'),('graphic_design','typography','Typography'),('graphic_design','logo-design','Logo Design'),('graphic_design','branding','Branding'),('graphic_design','photoshop','Adobe Photoshop'),('graphic_design','canva','Canva'),
 ('web_development','html','HTML'),('web_development','css','CSS'),('web_development','javascript','JavaScript'),('web_development','react','React'),('web_development','nodejs','Node.js'),('web_development','backend','Backend Development'),('web_development','database','Database Management'),
 ('web_design','design-principles','Web Design Principles'),('web_design','responsive','Responsive Layouts'),('programming','python','Python'),('programming','javascript','JavaScript'),('digital_marketing','seo','Search Engine Optimization'),('digital_marketing','content','Content Marketing'),('data_analysis','spreadsheets','Spreadsheet Analysis'),('data_analysis','sql','SQL'),('data_analysis','visualization','Data Visualization'),('artificial_intelligence','ai-fundamentals','AI Fundamentals'),('artificial_intelligence','machine-learning','Machine Learning'),('computer_literacy','computer-basics','Computer Basics'),('computer_literacy','internet-safety','Internet and Online Safety')
) seed(category_code, code, title)
JOIN course_categories category ON category.code=seed.category_code
ON CONFLICT (category_id, code) DO NOTHING;

INSERT INTO resource_categories (code, name) VALUES
 ('learning_notes','Learning Notes'),('revision_materials','Revision Materials'),('assessment_papers','Assessment Papers'),('practice_questions','Practice Questions'),('past_assessment_papers','Past Assessment Papers'),('marking_schemes','Marking Schemes'),('solved_exercises','Solved Exercises'),('notes','Notes'),('revision_questions','Revision Questions'),('practice_exercises','Practice Exercises'),('class_notes','Class Notes'),('kcse_past_papers','KCSE Past Papers'),('revision_papers','Revision Papers'),('topical_questions','Topical Questions'),('mock_examinations','Mock Examinations'),('solved_questions','Solved Questions'),('practical_exercises','Practical Exercises'),('lecture_notes','Lecture Notes'),('unit_past_papers','Unit Past Papers'),('cat_questions','CAT Questions'),('examination_papers','Examination Papers'),('assignment_guidance','Assignment Guidance'),('recommended_reading','Recommended Reading Materials'),('course_notes','Course Notes'),('learning_pdfs','Learning PDFs'),('step_by_step_tutorials','Step-by-Step Tutorials'),('solved_examples','Solved Examples'),('projects','Projects'),('assessments','Assessments'),('course_completion_resources','Course Completion Resources')
ON CONFLICT (code) DO NOTHING;

UPDATE resource_categories SET menu_levels=ARRAY['primary'] WHERE code IN ('learning_notes','practice_questions','past_assessment_papers','solved_exercises');
UPDATE resource_categories SET menu_levels=ARRAY['primary','university'] WHERE code='revision_materials';
UPDATE resource_categories SET menu_levels=ARRAY['primary','junior'] WHERE code='assessment_papers';
UPDATE resource_categories SET menu_levels=ARRAY['primary','junior','high_school','university'] WHERE code='marking_schemes';
UPDATE resource_categories SET menu_levels=ARRAY['junior'] WHERE code IN ('notes','revision_questions');
UPDATE resource_categories SET menu_levels=ARRAY['junior','online'] WHERE code='practice_exercises';
UPDATE resource_categories SET menu_levels=ARRAY['junior','high_school','university'] WHERE code='solved_questions';
UPDATE resource_categories SET menu_levels=ARRAY['high_school'] WHERE code IN ('class_notes','kcse_past_papers','revision_papers','topical_questions','mock_examinations','practical_exercises');
UPDATE resource_categories SET menu_levels=ARRAY['university'] WHERE code IN ('lecture_notes','unit_past_papers','cat_questions','examination_papers','assignment_guidance','recommended_reading');
UPDATE resource_categories SET menu_levels=ARRAY['online'] WHERE code IN ('course_notes','learning_pdfs','step_by_step_tutorials','solved_examples','projects','assessments','course_completion_resources');
