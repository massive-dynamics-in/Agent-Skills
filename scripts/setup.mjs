#!/usr/bin/env node
// Prune unwanted skills and keep the Claude Code link working. No dependencies.
import { lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const skillsDir = join(root, ".agents", "skills");
// Claude Code reads only .claude/skills, so it is a link to the folder above.
const claudeLink = join(root, ".claude", "skills");

// Skills that are pulled in automatically because another one builds on them.
const REQUIRES = {
  nodejs: ["typescript"],
  "nodejs-express": ["nodejs"],
  "nodejs-nestjs": ["nodejs"],
  "react-vite": ["react"],
  "react-nextjs": ["react"],
  react: ["typescript"],
  "python-fastapi": ["python"],
};

const HELP = `Usage: node scripts/setup.mjs [options]

  --list          show available skills
  --keep a,b,c    keep these (and what they require), delete the rest
  --link          create or repair the .claude/skills link for Claude Code
  --dry-run       show what would change
  --yes           do not ask for confirmation`;

const fail = (message) => {
  console.error(message);
  process.exit(1);
};

const listSkills = () =>
  readdirSync(skillsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

const csv = (value) => value.split(",").map((item) => item.trim()).filter(Boolean);

function withRequirements(names) {
  const result = new Set();
  const add = (name) => {
    if (result.has(name)) return;
    result.add(name);
    (REQUIRES[name] ?? []).forEach(add);
  };
  names.forEach(add);
  return result;
}

async function confirm(question) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(`${question} [y/N] `);
  rl.close();
  return answer.trim().toLowerCase() === "y";
}

async function prune(keepList, { dryRun, yes }) {
  const available = listSkills();
  const unknown = keepList.filter((name) => !available.includes(name));
  if (unknown.length) fail(`Unknown skill(s): ${unknown.join(", ")}\nAvailable: ${available.join(", ")}`);
  if (!keepList.length) fail("--keep needs at least one skill");

  const keep = withRequirements(keepList);
  const missing = [...keep].filter((name) => !available.includes(name));
  if (missing.length) console.warn(`Warning: required but not present: ${missing.join(", ")}`);
  const remove = available.filter((name) => !keep.has(name));

  console.log(`Keep:   ${available.filter((name) => keep.has(name)).join(", ")}`);
  console.log(`Delete: ${remove.join(", ") || "(nothing)"}`);
  if (dryRun || !remove.length) return;
  if (!yes && !(await confirm("Delete these folders permanently?"))) return console.log("Cancelled.");

  for (const name of remove) rmSync(join(skillsDir, name), { recursive: true, force: true });
}

// "linked", "missing", "placeholder" (Git without symlink support) or "other".
function linkState() {
  let stat;
  try {
    stat = lstatSync(claudeLink);
  } catch {
    return "missing";
  }
  if (stat.isSymbolicLink()) {
    try {
      return realpathSync(claudeLink) === realpathSync(skillsDir) ? "linked" : "other";
    } catch {
      return "other"; // dangling
    }
  }
  const isPlaceholder =
    stat.isFile() &&
    stat.size < 300 &&
    resolve(dirname(claudeLink), readFileSync(claudeLink, "utf8").trim()) === resolve(skillsDir);
  return isPlaceholder ? "placeholder" : "other";
}

function link({ dryRun }) {
  const state = linkState();
  const name = relative(root, claudeLink);
  if (state === "linked") return console.log(`${name} is already linked.`);
  // Never overwrite something this script did not create.
  if (state === "other") {
    fail(`${name} exists and is not the expected link. Move its contents into .agents/skills, delete it, and run again.`);
  }

  console.log(`${state === "placeholder" ? "Repair" : "Create"} ${name}`);
  if (dryRun) return;
  if (state === "placeholder") rmSync(claudeLink);
  mkdirSync(dirname(claudeLink), { recursive: true });
  // Windows junctions need an absolute path and no admin rights.
  if (process.platform === "win32") symlinkSync(skillsDir, claudeLink, "junction");
  else symlinkSync(relative(dirname(claudeLink), skillsDir), claudeLink, "dir");
}

const { values } = parseArgs({
  options: {
    list: { type: "boolean" },
    keep: { type: "string" },
    link: { type: "boolean" },
    "dry-run": { type: "boolean" },
    yes: { type: "boolean" },
    help: { type: "boolean" },
  },
});
const options = { dryRun: values["dry-run"], yes: values.yes };

if (values.help || (!values.list && !values.link && values.keep === undefined)) {
  console.log(HELP);
} else {
  if (values.keep !== undefined) {
    await prune(csv(values.keep), options);
    if (linkState() === "placeholder") link(options);
  }
  if (values.link) link(options);
  if (values.list) console.log(listSkills().join("\n"));
}
