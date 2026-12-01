// Extract Master Resume — converts the Google Docs API document into plain text.
// The master resume is the single source of truth the AI is allowed to use.

const doc = $input.first().json;
if (!doc || !doc.body || !Array.isArray(doc.body.content)) {
  throw new Error('Google Docs API returned an unexpected document. Check MASTER_RESUME_DOC_ID and the Google Docs credential.');
}

const SECTION_WORDS = /^(summary|profile|professional summary|objective|about me|experience|work experience|professional experience|employment|work history|education|skills|technical skills|core skills|projects|key projects|certifications|certificates|achievements|awards|publications|languages|interests|volunteering)\s*:?$/i;

const lines = [];
const headingLines = new Set();

function readParagraph(paragraph) {
  const text = (paragraph.elements || [])
    .map((el) => (el.textRun ? el.textRun.content : ''))
    .join('')
    .replace(/\u000b/g, '\n') // soft line breaks
    .replace(/\s+$/g, '');
  const style = paragraph.paragraphStyle?.namedStyleType || 'NORMAL_TEXT';
  const isBullet = !!paragraph.bullet;
  for (const part of text.split('\n')) {
    const line = part.trim();
    if (!line) continue;
    if (/^HEADING_|^TITLE|^SUBTITLE/.test(style)) headingLines.add(lines.length);
    lines.push(isBullet ? `- ${line}` : line);
  }
}

function walk(content) {
  for (const el of content || []) {
    if (el.paragraph) readParagraph(el.paragraph);
    else if (el.table) {
      for (const row of el.table.tableRows || []) {
        for (const cell of row.tableCells || []) walk(cell.content);
      }
    } else if (el.tableOfContents) walk(el.tableOfContents.content);
  }
}
walk(doc.body.content);

const text = lines.join('\n');
if (text.length < 300) {
  throw new Error(`The master resume document "${doc.title || ''}" has only ${text.length} characters of text. Add your full resume to it before running the pipeline.`);
}

// Header = lines before the first section heading (name + contact details), kept verbatim.
let firstSection = lines.findIndex((line, i) => i > 0 && (SECTION_WORDS.test(line.replace(/^- /, '')) || (headingLines.has(i) && i > 0 && SECTION_WORDS.test(line))));
if (firstSection === -1) firstSection = Math.min(3, lines.length);
const header = lines.slice(0, Math.min(firstSection, 4)).map((l) => l.replace(/^- /, ''));

return [{ json: { text, header, charCount: text.length, lineCount: lines.length, docTitle: doc.title || '' } }];
