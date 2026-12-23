#!/usr/bin/env node
// Check every skill's frontmatter and internal references. No dependencies.
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const skillsDir = join(root, ".agents", "skills");
const problems = [];

const skills = readdirSync(skillsDir, { withFileTypes: true }).filter((e) => e.isDirectory());

// Where the code examples of each skill may live, so they cannot drift from its layout.
// `conventions` covers conventions*.md, `references` the other files.
const CONFIG = /^(\.[\w./-]+|[\w-]+(\.config)?\.(json|yaml|toml|conf|mjs|mts|ts))$/;
const LAYOUTS = {
  flutter: { references: /^(lib\/(main\.dart$|(app|core|l10n)\/|features\/\w+\/(data|domain|presentation)\/)|(test|integration_test|pigeons|android|ios)\/)/ },
  mongodb: { references: /^(src\/(config|models|repositories|schemas)\/|tests\/)/ },
  nodejs: { references: /^(src\/(config|utils)\/|tests\/)/ },
  "nodejs-express": {
    references: /^(src\/((app|server)\.ts$|(config|controllers|middlewares|routes|schemas|services|utils)\/)|tests\/)/,
    conventions: /^(src\/((app|server)\.ts$|(config|controllers|methods|middlewares|models|routes|schemas|utils)\/)|tests\/)/,
  },
  "nodejs-nestjs": {
    references: /^(src\/((main|app\.module)\.ts$|common\/|config\/|[\w-]+\/((dto|entities)\/|[\w-]+\.(module|controller|service)(\.spec)?\.ts$))|test\/)/,
    conventions: /^(src\/(configure-app\.ts$|common\/|config\/|[\w-]+\/(dto\/|[\w-]+\.(module|controller|methods|model)(\.spec)?\.ts$))|test\/)/,
  },
  postgresql: { references: /^(src\/(db|repositories)\/|tests\/)/, conventions: /^src\/db\// },
  "python-fastapi": {
    references: /^(app\/(main\.py$|core\/|[a-z_]+\/(router|service|schemas|models)\.py$)|tests\/)/,
    conventions: /^(app\/(main\.py$|(routes|controllers|methods|models|utils)\/)|tests\/)/,
  },
  react: {
    references: /^src\/(components\/(ui|common)\/|features\/[\w-]+\/((components|hooks)\/|(api|schema)\.ts$)|(hooks|lib|stores|i18n|test|types|pages)\/)/,
    conventions: /^src\/(main\.tsx$|services\/(http|[\w-]+\.(service|schema))(\.test)?\.ts$|features\/[\w-]+\/((components|hooks)\/[a-z0-9-]+\.tsx?$|schema\.ts$))/,
  },
  "react-nextjs": { references: /^(src\/(app\/|proxy\.ts$|components\/(ui|common)\/|features\/[\w-]+\/|(i18n|lib|test)\/)|public\/sw\.js$)/ },
  "react-vite": { references: /^src\/((main|router)\.tsx$|vite-env\.d\.ts$|(layouts|pages|lib|i18n)\/)/ },
};

// Dependencies are added by command, so no example may list them in a manifest.
const MANIFEST = /^\s*"(dev|peer)?[dD]ependencies"\s*:|^(dev_)?dependencies\s*:|^(dependencies\s*=\s*\[|\[dependency-groups\])/m;

function checkManifests(dir, report) {
  for (const file of readdirSync(dir, { recursive: true }).filter((f) => f.endsWith(".md"))) {
    for (const [, body] of readFileSync(join(dir, file), "utf8").matchAll(/^```\w*\n([\s\S]*?)^```/gm)) {
      if (MANIFEST.test(body)) report(`${file}: lists dependencies in a manifest; show the install command instead`);
    }
  }
}

function checkLayout(name, dir, report) {
  if (!LAYOUTS[name]) return;
  for (const file of readdirSync(dir, { recursive: true }).filter((f) => f.endsWith(".md"))) {
    const kind = file.startsWith("conventions") ? "conventions" : "references";
    const text = readFileSync(join(dir, file), "utf8");
    for (const [, path] of text.matchAll(/^```\w+\n(?:\/\/|#) ([\w./[\]-]+\.\w+)/gm)) {
      if (!CONFIG.test(path) && !LAYOUTS[name][kind]?.test(path)) {
        report(`${file}: example ${path} is outside the ${kind} layout`);
      }
    }
  }
}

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
  checkLayout(name, dir, report);
  checkManifests(dir, report);
  const conventions = join(dir, "conventions.md");
  if (existsSync(join(dir, "conventions-examples.md")) && existsSync(conventions)) {
    if (!readFileSync(conventions, "utf8").includes("conventions-examples.md")) {
      report("conventions.md does not point to conventions-examples.md");
    }
  }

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

// The Claude Code plugin listing is optional. When present, its paths must exist.
const marketplace = join(root, ".claude-plugin", "marketplace.json");
if (existsSync(marketplace)) {
  try {
    for (const plugin of JSON.parse(readFileSync(marketplace, "utf8")).plugins) {
      for (const path of plugin.skills) {
        if (!existsSync(join(root, plugin.source, path))) problems.push(`marketplace.json: ${path} does not exist`);
      }
    }
  } catch (error) {
    problems.push(`marketplace.json: ${error.message}`);
  }
}

if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`${skills.length} skills OK`);
