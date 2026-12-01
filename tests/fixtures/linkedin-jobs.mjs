/**
 * TEST FIXTURE — dataset items in the output format of the Apify actor
 * curious_coder/linkedin-jobs-scraper (fields: id, link, title, companyName,
 * location, postedAt, descriptionText, seniorityLevel, employmentType, ...).
 * Companies are fictional. Dates are generated relative to "now" so recency
 * scoring stays stable over time.
 */
const daysAgo = (d) => new Date(Date.now() - d * 86400000).toISOString().slice(0, 10);
const link = (slug, id) => `https://in.linkedin.com/jobs/view/${slug}-${id}?refId=abc&trackingId=xyz`;

export function linkedinJobs() {
  return [
    {
      id: '4087412201',
      link: link('ai-automation-engineer-n8n-llm-workflows-at-northwind-analytics', '4087412201'),
      title: 'AI Automation Engineer (n8n & LLM Workflows)',
      companyName: 'Northwind Analytics',
      companyLinkedinUrl: 'https://www.linkedin.com/company/northwind-analytics',
      location: 'Bengaluru, Karnataka, India',
      salaryInfo: ['₹8,00,000/yr', '₹14,00,000/yr'],
      postedAt: daysAgo(1),
      benefits: ['Actively Hiring'],
      applicantsCount: '37',
      descriptionText: `About the role
Northwind Analytics is hiring an AI Automation Engineer to build workflow automations that connect our data sources, LLMs and internal tools.

What you will do
- Design and maintain n8n workflows with scheduling, error handling and retries
- Integrate LLM APIs (OpenAI and Gemini) with prompt engineering for structured outputs
- Build scrapers and data pipelines using Apify and REST APIs
- Sync results to Google Sheets API and Google Docs API for business teams
- Write JavaScript / Node.js code nodes and small services

Requirements
- 0-2 years of experience in software development or automation
- Strong JavaScript and Node.js skills
- Hands-on experience with n8n, Zapier or Make
- Familiarity with LLM APIs and prompt engineering
- Bonus: React for internal dashboards, Docker`,
      seniorityLevel: 'Entry level',
      employmentType: 'Full-time',
      jobFunction: 'Engineering and Information Technology',
      industries: 'Software Development',
      workplaceTypes: ['Hybrid'],
      applyUrl: 'https://careers.northwind-analytics.example/jobs/ai-automation-engineer',
    },
    {
      id: '4087412202',
      link: link('full-stack-developer-react-node-js-at-brightpath-labs', '4087412202'),
      title: 'Full Stack Developer (React / Node.js)',
      companyName: 'Brightpath Labs',
      location: 'Jaipur, Rajasthan, India',
      salaryInfo: [],
      postedAt: daysAgo(2),
      applicantsCount: '112',
      descriptionText: `Brightpath Labs builds SaaS tools for logistics companies. We are looking for a Full Stack Developer to join our product team in Jaipur.

Responsibilities
- Build features end to end with React on the frontend and Node.js/Express on the backend
- Design REST APIs and work with PostgreSQL and SQLite databases
- Write tests, review pull requests and use Git daily
- Collaborate with designers on responsive UI

Qualifications
- 1+ years of experience building web applications with JavaScript
- Experience with React and Node.js
- Understanding of SQL databases and REST APIs
- Nice to have: TypeScript, Docker, experience integrating LLM APIs`,
      seniorityLevel: 'Entry level',
      employmentType: 'Full-time',
      workplaceTypes: ['On-site'],
    },
    {
      id: '4087412203',
      link: link('generative-ai-engineer-at-kavya-health-tech', '4087412203'),
      title: 'Generative AI Engineer',
      companyName: 'Kavya Health Tech',
      location: 'India',
      postedAt: daysAgo(4),
      applicantsCount: '200',
      descriptionText: `Kavya Health Tech is building AI assistants for clinics. As a Generative AI Engineer you will prototype and ship LLM features.

You will
- Build LLM-powered features using OpenAI and Gemini APIs
- Apply prompt engineering and evaluation to improve answer quality
- Build retrieval-augmented generation (RAG) pipelines with Python and LangChain
- Expose features through REST APIs consumed by our React app

You have
- 1+ years of experience with Python or JavaScript
- Practical experience with LLM APIs and prompt engineering
- Familiarity with vector databases is a plus`,
      seniorityLevel: 'Associate',
      employmentType: 'Full-time',
      workRemoteAllowed: true,
      workplaceTypes: ['Remote'],
    },
    {
      id: '4087412204',
      link: link('senior-staff-machine-learning-engineer-at-orbital-systems', '4087412204'),
      title: 'Senior Staff Machine Learning Engineer',
      companyName: 'Orbital Systems',
      location: 'Hyderabad, Telangana, India',
      postedAt: daysAgo(3),
      applicantsCount: '64',
      descriptionText: `Lead the ML platform team. You will own model training infrastructure, mentor engineers and set technical direction.
Requirements: 8+ years of experience in machine learning engineering, deep expertise in Python, PyTorch, Kubernetes and distributed training. Experience with LLM fine-tuning.`,
      seniorityLevel: 'Mid-Senior level',
      employmentType: 'Full-time',
      workplaceTypes: ['Hybrid'],
    },
    {
      id: '4087412205',
      link: link('data-entry-operator-at-quickserve-bpo', '4087412205'),
      title: 'Data Entry Operator',
      companyName: 'QuickServe BPO',
      location: 'Jaipur, Rajasthan, India',
      postedAt: daysAgo(6),
      applicantsCount: '200',
      descriptionText: `We need a Data Entry Operator for our back-office team. Responsibilities include entering customer records into our CRM, verifying documents and maintaining Excel sheets. Typing speed of 35 WPM required. Freshers can apply.`,
      seniorityLevel: 'Entry level',
      employmentType: 'Full-time',
      workplaceTypes: ['On-site'],
    },
    {
      id: '4087412206',
      link: link('software-engineer-automation-at-acme-staffing-solutions', '4087412206'),
      title: 'Software Engineer - Automation',
      companyName: 'Acme Staffing Solutions',
      location: 'Pune, Maharashtra, India',
      postedAt: daysAgo(1),
      applicantsCount: '15',
      descriptionText: `Our client is hiring a Software Engineer for automation projects using JavaScript, Node.js, n8n and REST APIs. 1+ years of experience. Immediate joiners preferred.`,
      seniorityLevel: 'Entry level',
      employmentType: 'Contract',
      workplaceTypes: ['Remote'],
    },
    {
      id: '4087412207',
      link: link('backend-developer-node-js-at-tealeaf-software', '4087412207'),
      title: 'Backend Developer (Node.js)',
      companyName: 'Tealeaf Software',
      location: 'Remote, India',
      postedAt: daysAgo(2),
      applicantsCount: '88',
      descriptionText: `Build backend services in Node.js and Express with PostgreSQL. Design REST APIs, write tests and deploy with Docker. 1+ years of experience with JavaScript required.`,
      seniorityLevel: 'Entry level',
      employmentType: 'Full-time',
      workplaceTypes: ['Remote'],
    },
    {
      id: '4087412208',
      link: link('frontend-intern-at-pixelcraft', '4087412208'),
      title: 'Frontend Intern',
      companyName: 'Pixelcraft',
      location: 'Jaipur, India',
      postedAt: daysAgo(1),
      descriptionText: 'Apply now.',
      seniorityLevel: 'Internship',
      employmentType: 'Internship',
    },
    {
      id: '4087412201',
      link: link('ai-automation-engineer-n8n-llm-workflows-at-northwind-analytics', '4087412201'),
      title: 'AI Automation Engineer (n8n & LLM Workflows)',
      companyName: 'Northwind Analytics',
      location: 'Bengaluru, Karnataka, India',
      postedAt: daysAgo(1),
      descriptionText: 'Duplicate listing returned by a second search URL. n8n, LLM APIs, JavaScript, Node.js, Google Sheets API, prompt engineering, Apify, REST APIs.',
      seniorityLevel: 'Entry level',
      employmentType: 'Full-time',
    },
    {
      id: '4087412210',
      link: link('junior-python-developer-at-meridian-fintech', '4087412210'),
      title: 'Junior Python Developer',
      companyName: 'Meridian Fintech',
      location: 'Gurugram, Haryana, India',
      postedAt: daysAgo(5),
      applicantsCount: '140',
      descriptionText: `Join our payments team as a Junior Python Developer. You will write Python services, REST APIs and SQL queries.
Requirements: 5+ years of professional experience with Python and Django; experience with JavaScript and React is a plus.`,
      seniorityLevel: 'Entry level',
      employmentType: 'Full-time',
      workplaceTypes: ['On-site'],
    },
  ];
}
