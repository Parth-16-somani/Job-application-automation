/**
 * TEST FIXTURE ONLY — a master resume used by the automated tests.
 * The real pipeline reads Parth Somani's actual master resume from the Google Doc
 * set in MASTER_RESUME_DOC_ID. Employer, institution and contact details below
 * are placeholders for testing and are not real.
 */
export const MASTER = {
  header: ['Parth Somani', 'Jaipur, India | parth.somani@example.com | linkedin.com/in/parth-somani-example | github.com/parth-somani-example'],
  summary:
    'Software developer focused on AI automation and full-stack web applications. Builds production workflows with n8n and LLM APIs and full-stack apps with React and Node.js.',
  skills: [
    { category: 'Languages', items: ['JavaScript', 'TypeScript', 'Python', 'SQL'] },
    { category: 'Frameworks', items: ['React', 'Node.js', 'Express'] },
    { category: 'AI & Automation', items: ['n8n', 'LLM APIs', 'OpenAI', 'Gemini', 'Ollama', 'Prompt Engineering', 'Apify'] },
    { category: 'Data & Tools', items: ['SQLite', 'PostgreSQL', 'Google Sheets API', 'Google Docs API', 'REST APIs', 'Docker', 'Git'] },
  ],
  experience: [
    {
      title: 'Software Developer Intern',
      company: 'Example Labs',
      location: 'Jaipur, India',
      dates: 'Jun 2025 – Aug 2025',
      bullets: [
        'Built internal REST APIs with Node.js and Express used by 3 product teams.',
        'Automated weekly reporting with n8n and the Google Sheets API, cutting manual reporting time by 30%.',
        'Wrote React components for an admin dashboard and fixed 25 production bugs.',
      ],
    },
  ],
  projects: [
    {
      name: 'AI-Powered Job Application Automation System',
      technologies: 'n8n, Apify API, LLM APIs, Google Docs/Sheets API',
      bullets: [
        'Built a distributed automation pipeline to scrape LinkedIn listings via Apify and process them through scalable n8n workflows.',
        'Integrated Google Docs/Sheets APIs for automated resume generation and job tracking.',
        'Developed a GenAI-powered ATS optimizer with prompt engineering and AI agents, with retry logic and production monitoring, reducing manual effort by 80%.',
      ],
    },
    {
      name: 'AI-Powered Document Editor',
      technologies: 'React, Node.js, Express, SQLite, Ollama (LLM)',
      bullets: [
        'Built a fully local, full-stack AI document editor with a React frontend and Node.js/Express backend, supporting DOCX import/export and SQLite-backed storage.',
        'Integrated a locally hosted LLM (Ollama) for AI-assisted editing with zero third-party API dependency.',
      ],
    },
  ],
  education: [
    { degree: 'B.Tech in Computer Science and Engineering', institution: 'Example Institute of Technology', dates: '2022 – 2026', details: '' },
  ],
};

/** Render the fixture as Google Docs API document JSON (what documents.get returns). */
export function masterResumeDoc(documentId) {
  const paragraphs = [];
  const p = (text, style = 'NORMAL_TEXT', bullet = false) => paragraphs.push({ text, style, bullet });
  p(MASTER.header[0], 'TITLE');
  p(MASTER.header[1]);
  p('Summary', 'HEADING_2');
  p(MASTER.summary);
  p('Skills', 'HEADING_2');
  for (const s of MASTER.skills) p(`${s.category}: ${s.items.join(', ')}`);
  p('Experience', 'HEADING_2');
  for (const e of MASTER.experience) {
    p(`${e.title} — ${e.company}`);
    p(`${e.location} | ${e.dates}`);
    for (const b of e.bullets) p(b, 'NORMAL_TEXT', true);
  }
  p('Projects', 'HEADING_2');
  for (const pr of MASTER.projects) {
    p(`${pr.name} | ${pr.technologies}`);
    for (const b of pr.bullets) p(b, 'NORMAL_TEXT', true);
  }
  p('Education', 'HEADING_2');
  for (const ed of MASTER.education) p(`${ed.degree} — ${ed.institution} | ${ed.dates}`);

  let index = 1;
  const content = [{ endIndex: 1, sectionBreak: {} }];
  for (const para of paragraphs) {
    const text = `${para.text}\n`;
    content.push({
      startIndex: index,
      endIndex: index + text.length,
      paragraph: {
        elements: [{ startIndex: index, endIndex: index + text.length, textRun: { content: text, textStyle: {} } }],
        paragraphStyle: { namedStyleType: para.style },
        ...(para.bullet ? { bullet: { listId: 'kix.list1' } } : {}),
      },
    });
    index += text.length;
  }
  return { documentId, title: 'Parth Somani — Master Resume', body: { content }, revisionId: 'rev-1' };
}
