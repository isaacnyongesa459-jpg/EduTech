const LEVELS = [
  { code: 'primary', label: 'Primary School', aliases: ['primary', 'primary school', 'elementary'] },
  { code: 'high_school', label: 'High School', aliases: ['high school', 'secondary', 'secondary school', 'kcse', 'cbc'] },
  { code: 'university', label: 'University', aliases: ['university', 'college', 'campus'] },
  { code: 'online', label: 'Online Courses and Professional Skills', aliases: ['online', 'online courses', 'professional skills', 'skills', 'course'] }
];

const SCHOOL_TYPES = {
  primary: [
    ['learning_notes', 'Learning Notes'], ['revision_materials', 'Revision Materials'],
    ['assessment_papers', 'Assessment Papers'], ['practice_questions', 'Practice Questions'],
    ['past_assessment_papers', 'Past Assessment Papers'], ['marking_schemes', 'Marking Schemes'],
    ['solved_exercises', 'Solved Exercises']
  ],
  junior: [
    ['notes', 'Notes'], ['assessment_papers', 'Assessment Papers'], ['revision_questions', 'Revision Questions'],
    ['practice_exercises', 'Practice Exercises'], ['marking_schemes', 'Marking Schemes'], ['solved_questions', 'Solved Questions']
  ],
  high_school: [
    ['class_notes', 'Class Notes'], ['kcse_past_papers', 'KCSE Past Papers'], ['revision_papers', 'Revision Papers'],
    ['topical_questions', 'Topical Questions'], ['mock_examinations', 'Mock Examinations'],
    ['marking_schemes', 'Marking Schemes'], ['solved_questions', 'Solved Questions'], ['practical_exercises', 'Practical Exercises']
  ],
  university: [
    ['lecture_notes', 'Lecture Notes'], ['unit_past_papers', 'Unit Past Papers'], ['revision_materials', 'Revision Materials'],
    ['cat_questions', 'CAT Questions'], ['examination_papers', 'Examination Papers'], ['marking_schemes', 'Marking Schemes'],
    ['solved_questions', 'Solved Questions'], ['assignment_guidance', 'Assignment Guidance'], ['recommended_reading', 'Recommended Reading Materials']
  ],
  online: [
    ['course_notes', 'Course Notes'], ['learning_pdfs', 'Learning PDFs'], ['step_by_step_tutorials', 'Step-by-Step Tutorials'],
    ['practice_exercises', 'Practical Exercises'], ['solved_examples', 'Solved Examples'], ['projects', 'Projects'],
    ['assessments', 'Assessments'], ['course_completion_resources', 'Course Completion Resources']
  ]
};

const LEVEL_WELCOME = `📚 *Welcome to EduTech!* Your learning companion.\n\nWhich educational level would you like to access?\n\n1. Primary School\n2. High School\n3. University\n4. Online Courses and Professional Skills\n\nReply with a number (for example *2*), or type the level name.`;

const CONTROL_HELP = '\n\n↩️ Reply *back* to go back, *menu* for the main menu, *restart* to start again, or *cancel* to end this session.';

const INVALID_CHOICE = 'Sorry, I didn\'t catch that. Please reply with one of the numbers below, or type the option name exactly.\n\n';

function numbered(items) {
  return items.map((item, index) => `${index + 1}. ${typeof item === 'string' ? item : Array.isArray(item) ? item[1] : item.label}`).join('\n');
}

function normalize(value = '') {
  return String(value).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function choose(value, items, aliases = (item) => [item.label]) {
  const normalized = normalize(value);
  if (/^\d+$/.test(normalized)) {
    const index = Number(normalized) - 1;
    return items[index] || null;
  }
  return items.find((item) => aliases(item).some((alias) => normalize(alias) === normalized)) || null;
}

module.exports = { LEVELS, SCHOOL_TYPES, LEVEL_WELCOME, CONTROL_HELP, INVALID_CHOICE, numbered, normalize, choose };
