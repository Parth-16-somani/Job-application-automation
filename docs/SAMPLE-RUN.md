# Sample run (simulated)

> Output of `01 · Job Pipeline` executed by the test simulator (`tests/sim/`) with the fictional fixtures in `tests/fixtures/` and the deterministic test LLM. It shows the exact shape of what a real run writes; a real run uses live LinkedIn data, your master resume and a real model.

## Jobs tab (new rows)

| Job ID | Title | Company | Match Score | Status | ATS Score | Matched Skills | Missing Skills |
|---|---|---|---|---|---|---|---|
| 4087412201 | AI Automation Engineer (n8n & LLM Workflows) | Northwind Analytics | 97 | Resume Ready | 87 | JavaScript, Node.js, React, n8n, LLM, REST API, Google Sheets API, Apify, OpenAI, Gemini, Prompt Engineering, LLM APIs, Google Docs API, Docker | Zapier, Make |
| 4087412202 | Full Stack Developer (React / Node.js) | Brightpath Labs | 90 | Resume Ready | 100 | JavaScript, Node.js, React, LLM, REST API, Express, SQLite, TypeScript, SQL, LLM APIs, PostgreSQL, Docker, Git |  |
| 4087412203 | Generative AI Engineer | Kavya Health Tech | 85 | Shortlisted |  | JavaScript, React, LLM, REST API, OpenAI, Gemini, Prompt Engineering |  |

## Runs tab

| Run ID | Duration (s) | Result | Jobs Scraped | Already Tracked | Ineligible | Below Threshold | Qualified | Resumes Created | Resume Failures | Shortlisted |
|---|---|---|---|---|---|---|---|---|---|---|
| run-20261201T092621-1001 | 0 | Success | 8 | 1 | 3 | 1 | 3 | 2 | 0 | 1 |

## Generated Google Doc: “Parth Somani — AI Automation Engineer (n8n & LLM Workflows) — Northwind Analytics (2026-12-01)”

Plain-text view (the real document has Title/Heading styles, bold labels and bullet lists):

```text
Parth Somani
Jaipur, India | parth.somani@example.com | linkedin.com/in/parth-somani-example | github.com/parth-somani-example
SUMMARY
Software developer with hands-on experience in JavaScript, React, Node.js, n8n, applying it to build reliable automation and web applications. Strong fit for the AI Automation Engineer (n8n & LLM Workflows) role at Northwind Analytics, with shipped projects covering workflow automation, LLM integration and full-stack development.
SKILLS
AI & Automation: n8n, LLM APIs, OpenAI, Gemini, Prompt Engineering, Apify, Ollama
Data & Tools: Google Sheets API, Google Docs API, REST APIs, Docker, SQLite, PostgreSQL, Git
Frameworks: React, Node.js, Express
Languages: JavaScript, TypeScript, Python, SQL
EXPERIENCE
Software Developer Intern — Example Labs
Jaipur, India | Jun 2025 – Aug 2025
Built internal REST APIs with Node.js and Express used by 3 product teams.
Automated weekly reporting with n8n and the Google Sheets API, cutting manual reporting time by 30%.
Wrote React components for an admin dashboard and fixed 25 production bugs.
PROJECTS
AI-Powered Job Application Automation System | n8n, Apify API, LLM APIs, Google Docs/Sheets API
Built a distributed automation pipeline to scrape LinkedIn listings via Apify and process them through scalable n8n workflows.
Integrated Google Docs/Sheets APIs for automated resume generation and job tracking.
Developed a GenAI-powered ATS optimizer with prompt engineering and AI agents, with retry logic and production monitoring, reducing manual effort by 80%.
AI-Powered Document Editor | React, Node.js, Express, SQLite, Ollama (LLM)
Built a fully local, full-stack AI document editor with a React frontend and Node.js/Express backend, supporting DOCX import/export and SQLite-backed storage.
Integrated a locally hosted LLM (Ollama) for AI-assisted editing with zero third-party API dependency.
EDUCATION
B.Tech in Computer Science and Engineering — Example Institute of Technology | 2022 – 2026
```

