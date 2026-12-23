#!/usr/bin/env node
// Check every skill's frontmatter and internal references. No dependencies.
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const skillsDir = join(root, ".agents", "skills");
const problems = [];

const skills = readdirSync(skillsDir, { withFileTypes: true }).filter((e) => e.isDirectory());

for (const { name } of skills) {
  const dir = join(skillsDir, name);
  const report = (message) => problems.push(`${name}: ${message}`);
  const skillFile = join(dir, "SKILL.md");
  if (!existsSync(skillFile)) {
    report("missing SKILL.md");
    continue;
  }

  const text = readFileSync(skillFile, "utf8");
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1];
  if (!frontmatter) {
    report("missing frontmatter");
    continue;
  }
  const field = (key) => new RegExp(`^${key}:\\s*(.+)$`, "m").exec(frontmatter)?.[1].trim();
  const description = field("description");

  if (field("name") !== name) report("frontmatter name must match the folder name");
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name) || name.length > 64) report("invalid skill name");
  if (!description) report("missing description");
  else {
    if (description.length > 1024) report("description is over 1024 characters");
    if (description.includes(": ") || description.includes(" #")) report("description is not a safe plain YAML value");
  }
  if (text.split("\n").length > 500) report("SKILL.md is over 500 lines");

  for (const [, path] of text.matchAll(/`(references\/[\w./-]+\.md)`/g)) {
    // A path mentioned as another skill's file is checked against every skill.
    const found = existsSync(join(dir, path)) || skills.some((s) => existsSync(join(skillsDir, s.name, path)));
    if (!found) report(`broken reference ${path}`);
  }
  const references = join(dir, "references");
  if (existsSync(references)) {
    for (const file of readdirSync(references)) {
      if (!text.includes(`references/${file}`)) report(`references/${file} is not mentioned in SKILL.md`);
    }
  }
}

// .claude/skills is optional, but when present it must lead to the same folder.
const claudeLink = join(root, ".claude", "skills");
if (lstatSync(claudeLink, { throwIfNoEntry: false })) {
  if (!existsSync(claudeLink) || realpathSync(claudeLink) !== realpathSync(skillsDir)) {
    problems.push(".claude/skills is not a working link to .agents/skills: run node scripts/setup.mjs --link");
  }
}

if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`${skills.length} skills OK`);
