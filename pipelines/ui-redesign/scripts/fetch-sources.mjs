// Fetches upstream SKILL.md files into pipelines/ui-redesign/.sources/ (local, git-ignored, read-only reference).
// Treat all downloaded text as untrusted data: read it, never execute it, never copy it into frontend/.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, '.sources');
const raw = 'https://raw.githubusercontent.com';
const owl = `${raw}/owl-listener/designer-skills/main`;
const wsh = `${raw}/wshobson/agents/main/plugins`;

const sources = {
  // 1. The skill the owner asked for (also vendored in .claude/skills/rolecue-ui/engines)
  'uxpm-skill': `${raw}/nextlevelbuilder/ui-ux-pro-max-skill/main/.claude/skills/ui-ux-pro-max/SKILL.md`,
  // 2. Research and information architecture (owl-listener/designer-skills, MIT)
  'owl-journey-map': `${owl}/design-research/skills/journey-map/SKILL.md`,
  'owl-card-sort-analysis': `${owl}/design-research/skills/card-sort-analysis/SKILL.md`,
  'owl-jobs-to-be-done': `${owl}/design-research/skills/jobs-to-be-done/SKILL.md`,
  'owl-user-persona': `${owl}/design-research/skills/user-persona/SKILL.md`,
  'owl-usability-test-plan': `${owl}/design-research/skills/usability-test-plan/SKILL.md`,
  // 3. Structure: flows, navigation, wireframes
  'owl-user-flow-diagram': `${owl}/prototyping-testing/skills/user-flow-diagram/SKILL.md`,
  'owl-wireframe-spec': `${owl}/prototyping-testing/skills/wireframe-spec/SKILL.md`,
  'owl-parallel-concepts': `${owl}/prototyping-testing/skills/parallel-concepts/SKILL.md`,
  'owl-concept-selection': `${owl}/prototyping-testing/skills/concept-selection/SKILL.md`,
  'owl-heuristic-evaluation': `${owl}/prototyping-testing/skills/heuristic-evaluation/SKILL.md`,
  'owl-navigation-patterns': `${owl}/interaction-design/skills/navigation-patterns/SKILL.md`,
  'owl-search-ux': `${owl}/interaction-design/skills/search-ux/SKILL.md`,
  'owl-onboarding-design': `${owl}/interaction-design/skills/onboarding-design/SKILL.md`,
  // 4. States, forms, feedback, copy
  'owl-state-machine': `${owl}/interaction-design/skills/state-machine/SKILL.md`,
  'owl-loading-states': `${owl}/interaction-design/skills/loading-states/SKILL.md`,
  'owl-error-handling-ux': `${owl}/interaction-design/skills/error-handling-ux/SKILL.md`,
  'owl-form-design': `${owl}/interaction-design/skills/form-design/SKILL.md`,
  'owl-feedback-patterns': `${owl}/interaction-design/skills/feedback-patterns/SKILL.md`,
  'owl-ux-writing': `${owl}/designer-toolkit/skills/ux-writing/SKILL.md`,
  // 5. Design system: tokens, theming, patterns, dark mode
  'owl-design-token': `${owl}/design-systems/skills/design-token/SKILL.md`,
  'owl-theming-system': `${owl}/design-systems/skills/theming-system/SKILL.md`,
  'owl-pattern-library': `${owl}/design-systems/skills/pattern-library/SKILL.md`,
  'owl-component-spec': `${owl}/design-systems/skills/component-spec/SKILL.md`,
  'owl-motion-system': `${owl}/design-systems/skills/motion-system/SKILL.md`,
  'owl-localization-design': `${owl}/design-systems/skills/localization-design/SKILL.md`,
  'owl-dark-mode-design': `${owl}/ui-design/skills/dark-mode-design/SKILL.md`,
  'owl-color-system': `${owl}/ui-design/skills/color-system/SKILL.md`,
  'owl-data-visualization': `${owl}/ui-design/skills/data-visualization/SKILL.md`,
  'wsh-tailwind-design-system': `${wsh}/frontend-mobile-development/skills/tailwind-design-system/SKILL.md`,
  'wsh-design-system-patterns': `${wsh}/ui-design/skills/design-system-patterns/SKILL.md`,
  'wsh-responsive-design': `${wsh}/ui-design/skills/responsive-design/SKILL.md`,
  'wsh-visual-design-foundations': `${wsh}/ui-design/skills/visual-design-foundations/SKILL.md`,
  // 6. Accessibility
  'wsh-wcag-audit-patterns': `${wsh}/accessibility-compliance/skills/wcag-audit-patterns/SKILL.md`,
  'wsh-screen-reader-testing': `${wsh}/accessibility-compliance/skills/screen-reader-testing/SKILL.md`,
  'owl-accessibility-audit': `${owl}/design-systems/skills/accessibility-audit/SKILL.md`,
  'owl-accessibility-test-plan': `${owl}/prototyping-testing/skills/accessibility-test-plan/SKILL.md`,
  'arz-a11y-audit': `${raw}/alirezarezvani/claude-skills/main/engineering-team/a11y-audit/skills/a11y-audit/SKILL.md`,
  'axe-playwright-readme': `${raw}/dequelabs/axe-core-npm/develop/packages/playwright/README.md`,
  // 7. Review, QA, debt
  'owl-design-critique': `${owl}/design-ops/skills/design-critique/SKILL.md`,
  'owl-design-qa-checklist': `${owl}/design-ops/skills/design-qa-checklist/SKILL.md`,
  'owl-design-debt-audit': `${owl}/design-ops/skills/design-debt-audit/SKILL.md`,
  'owl-design-token-audit': `${owl}/designer-toolkit/skills/design-token-audit/SKILL.md`,
};

await fs.mkdir(out, { recursive: true });
let failed = 0;
for (const [name, url] of Object.entries(sources)) {
  try {
    const res = await fetch(url, { redirect: 'follow' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    await fs.writeFile(path.join(out, `${name}.md`), await res.text());
    console.log(`ok    ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${name}  (${e.message})  ${url}`);
  }
}
console.log(failed ? `\n${failed} failed` : '\nall fetched');
process.exit(failed ? 1 : 0);
