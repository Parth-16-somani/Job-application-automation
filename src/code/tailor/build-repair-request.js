// Build Repair Request — sends the validator's findings back to the model so it can
// fix only those problems (self-correction loop).
const tailor = $('Build Tailoring Request').first().json;
const { issues, previous } = $input.first().json;

const user = [
  tailor.user,
  '',
  '----',
  'Your previous answer failed automated checks:',
  ...issues.map((i) => `- ${i}`),
  '',
  'Previous answer:',
  JSON.stringify(previous),
  '',
  'Return a corrected version of the full answer. Fix every listed problem; when a claim cannot be supported by the master resume, remove it instead of rewording it. Keep everything that was correct.',
].join('\n');

return [{ json: { ...tailor, task: 'resume_repair', user } }];
