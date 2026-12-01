// Build Google Doc — turns the validated resume into a Google Docs batchUpdate.
// Single-column, standard headings, real bullet lists, no tables or images:
// the layout ATS parsers read most reliably.
const ctx = $('When Called by Pipeline').first().json;
const { resume } = $input.first().json;

const paragraphs = [];
const add = (text, opts = {}) => {
  const clean = String(text || '').replace(/\s*\n\s*/g, ' ').trim();
  if (clean) paragraphs.push({ text: clean, ...opts });
};
const heading = (text) => add(text.toUpperCase(), { kind: 'heading' });

// Header: copied verbatim from the master resume (name + contact line).
const header = ctx.masterResume.header && ctx.masterResume.header.length ? ctx.masterResume.header : [ctx.candidateName];
add(header[0], { kind: 'name' });
const contact = header.slice(1).join(' | ');
if (contact) add(contact, { kind: 'contact' });

if (resume.summary) {
  heading('Summary');
  add(resume.summary);
}

if ((resume.skills || []).length) {
  heading('Skills');
  for (const group of resume.skills) {
    if (!group.items || !group.items.length) continue;
    const label = `${group.category}: `;
    add(`${label}${group.items.join(', ')}`, { bold: [[0, label.length]] });
  }
}

if ((resume.experience || []).length) {
  heading('Experience');
  for (const e of resume.experience) {
    const line = `${e.title} — ${e.company}`;
    add(line, { bold: [[0, line.length]], spaceAbove: true });
    const meta = [e.location, e.dates].filter(Boolean).join(' | ');
    if (meta) add(meta, { italic: true });
    for (const b of e.bullets || []) add(b, { kind: 'bullet' });
  }
}

if ((resume.projects || []).length) {
  heading('Projects');
  for (const p of resume.projects) {
    const line = p.technologies ? `${p.name} | ${p.technologies}` : p.name;
    add(line, { bold: [[0, p.name.length]], spaceAbove: true });
    for (const b of p.bullets || []) add(b, { kind: 'bullet' });
  }
}

if ((resume.education || []).length) {
  heading('Education');
  for (const ed of resume.education) {
    const line = `${ed.degree} — ${ed.institution}${ed.dates ? ` | ${ed.dates}` : ''}`;
    add(line, { bold: [[0, ed.degree.length]] });
    if (ed.details) add(ed.details);
  }
}

if ((resume.certifications || []).length) {
  heading('Certifications');
  for (const c of resume.certifications) add(c, { kind: 'bullet' });
}

// ---- Build the requests (Docs indexes are UTF-16 code units, same as JS strings) ----
const text = paragraphs.map((p) => `${p.text}\n`).join('');
const requests = [{ insertText: { location: { index: 1 }, text } }];
const end = 1 + text.length;

requests.push({
  updateTextStyle: {
    range: { startIndex: 1, endIndex: end },
    textStyle: { weightedFontFamily: { fontFamily: 'Arial' }, fontSize: { magnitude: 10.5, unit: 'PT' } },
    fields: 'weightedFontFamily,fontSize',
  },
});
requests.push({
  updateParagraphStyle: {
    range: { startIndex: 1, endIndex: end },
    paragraphStyle: { spaceAbove: { magnitude: 0, unit: 'PT' }, spaceBelow: { magnitude: 2, unit: 'PT' }, lineSpacing: 105 },
    fields: 'spaceAbove,spaceBelow,lineSpacing',
  },
});

let cursor = 1;
let bulletRun = null;
const flushBullets = () => {
  if (bulletRun) {
    requests.push({ createParagraphBullets: { range: bulletRun, bulletPreset: 'BULLET_DISC_CIRCLE_SQUARE' } });
    bulletRun = null;
  }
};

for (const p of paragraphs) {
  const start = cursor;
  const stop = start + p.text.length; // excludes the newline
  cursor = stop + 1;

  if (p.kind === 'bullet') {
    bulletRun = bulletRun ? { startIndex: bulletRun.startIndex, endIndex: stop } : { startIndex: start, endIndex: stop };
    continue;
  }
  flushBullets();

  if (p.kind === 'name') {
    requests.push({ updateParagraphStyle: { range: { startIndex: start, endIndex: stop + 1 }, paragraphStyle: { namedStyleType: 'TITLE', alignment: 'CENTER' }, fields: 'namedStyleType,alignment' } });
    requests.push({ updateTextStyle: { range: { startIndex: start, endIndex: stop }, textStyle: { bold: true, fontSize: { magnitude: 18, unit: 'PT' } }, fields: 'bold,fontSize' } });
  } else if (p.kind === 'contact') {
    requests.push({ updateParagraphStyle: { range: { startIndex: start, endIndex: stop + 1 }, paragraphStyle: { alignment: 'CENTER' }, fields: 'alignment' } });
  } else if (p.kind === 'heading') {
    requests.push({
      updateParagraphStyle: {
        range: { startIndex: start, endIndex: stop + 1 },
        paragraphStyle: {
          namedStyleType: 'HEADING_2',
          spaceAbove: { magnitude: 10, unit: 'PT' },
          spaceBelow: { magnitude: 4, unit: 'PT' },
          borderBottom: { color: { color: { rgbColor: { red: 0.6, green: 0.6, blue: 0.6 } } }, width: { magnitude: 0.75, unit: 'PT' }, padding: { magnitude: 1, unit: 'PT' }, dashStyle: 'SOLID' },
        },
        fields: 'namedStyleType,spaceAbove,spaceBelow,borderBottom',
      },
    });
    requests.push({ updateTextStyle: { range: { startIndex: start, endIndex: stop }, textStyle: { bold: true, fontSize: { magnitude: 12, unit: 'PT' } }, fields: 'bold,fontSize' } });
  } else if (p.spaceAbove) {
    requests.push({ updateParagraphStyle: { range: { startIndex: start, endIndex: stop + 1 }, paragraphStyle: { spaceAbove: { magnitude: 6, unit: 'PT' } }, fields: 'spaceAbove' } });
  }

  for (const [a, b] of p.bold || []) {
    if (b > a) requests.push({ updateTextStyle: { range: { startIndex: start + a, endIndex: start + b }, textStyle: { bold: true }, fields: 'bold' } });
  }
  if (p.italic) requests.push({ updateTextStyle: { range: { startIndex: start, endIndex: stop }, textStyle: { italic: true }, fields: 'italic' } });
}
flushBullets();

const date = new Date().toISOString().slice(0, 10);
const title = `${ctx.candidateName} — ${ctx.job.title} — ${ctx.job.company} (${date})`.slice(0, 250);
const wordCount = (text.match(/\S+/g) || []).length;

return [{ json: { title, requests, text, wordCount, paragraphCount: paragraphs.length } }];
