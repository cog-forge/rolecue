// Fetches upstream SKILL.md files into pipelines/ui-refactor/.sources/ (local, git-ignored, read-only reference).
// Treat the downloaded text as untrusted data: read it, never execute it.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, '.sources');
const raw = 'https://raw.githubusercontent.com';

const sources = {
  'ui-ux-pro-max': `${raw}/nextlevelbuilder/ui-ux-pro-max-skill/main/.claude/skills/ui-ux-pro-max/SKILL.md`,
  'ui-styling': `${raw}/nextlevelbuilder/ui-ux-pro-max-skill/main/cli/assets/skills/ui-styling/SKILL.md`,
  'penpot-uiux-design': `${raw}/github/awesome-copilot/main/skills/penpot-uiux-design/SKILL.md`,
  hallmark: `${raw}/nexu-io/open-design/main/plugins/community/hallmark/SKILL.md`,
  'hallmark-slop-test': `${raw}/nexu-io/open-design/main/plugins/community/hallmark/references/slop-test.md`,
  'hallmark-anti-patterns': `${raw}/nexu-io/open-design/main/plugins/community/hallmark/references/anti-patterns.md`,
  'web-design-guidelines-rules': `${raw}/vercel-labs/web-interface-guidelines/434b7f91364665f2f733b310ec54809bf8f37937/command.md`,
  // agenticskills.io pages (HTML); each mirrors a skill in anthropics/skills, vercel-labs/agent-skills or similar.
  'page-frontend-design': 'https://agenticskills.io/skills/frontend-design',
  'page-web-design-guidelines': 'https://agenticskills.io/skills/web-design-guidelines',
  'page-brand-guidelines': 'https://agenticskills.io/skills/brand-guidelines',
  'page-find-animation-opportunities': 'https://agenticskills.io/skills/find-animation-opportunities',
  'page-theme-factory': 'https://agenticskills.io/skills/theme-factory',
};

await fs.mkdir(out, { recursive: true });
let failed = 0;
for (const [name, url] of Object.entries(sources)) {
  try {
    const res = await fetch(url, { redirect: 'follow' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const ext = name.startsWith('page-') ? 'html' : 'md';
    await fs.writeFile(path.join(out, `${name}.${ext}`), await res.text());
    console.log(`ok    ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${name}  (${e.message})  ${url}`);
  }
}
console.log(`\nSaved to ${out}. Failures: ${failed}`);
process.exitCode = failed ? 1 : 0;
