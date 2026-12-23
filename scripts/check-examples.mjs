#!/usr/bin/env node
// Scaffold each stack with the commands and code blocks in the skills, then run the checks
// the skills ask for. A `*-conventions` target builds the layout a conventions.md switches to. Needs network access. Never starts or connects to a database.
import { execSync, spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const skills = join(root, ".agents", "skills");
const md = (path) => readFileSync(join(skills, path), "utf8");

// ---------- reading the skills ----------

const blocks = (path) =>
  [...md(path).matchAll(/^```(\w*)\n([\s\S]*?)^```/gm)].map(([, lang, body]) => ({ lang, body }));

/** Write every block that starts with a `// file` or `# file` comment. */
function extract(cwd, paths, skip = [], only) {
  for (const path of paths) {
    if (/conventions(-examples)?\.md$/.test(path) && !existsSync(join(skills, path))) continue;
    for (const { body } of blocks(path)) {
      const file = /^(?:\/\/|#) ([\w./[\]-]+\.(?:ts|tsx|js|mts|mjs|py|dart|json|arb|yaml|conf))\b/.exec(body)?.[1];
      if (!file || skip.includes(file) || (only && !only.includes(file))) continue;
      mkdirSync(dirname(join(cwd, file)), { recursive: true });
      // Data files cannot hold the leading comment.
      writeFileSync(join(cwd, file), /\.(json|arb)$/.test(file) ? body.slice(body.indexOf("\n") + 1) : body);
    }
  }
}

/** The one block of a file that matches. */
function block(path, pattern) {
  const found = blocks(path).find(({ body }) => pattern.test(body));
  if (!found) throw new Error(`${path}: no block matching ${pattern}`);
  return found.body;
}

/** Install and setup commands from the bash blocks, optionally under one heading. */
function commands(path, heading) {
  let text = md(path);
  if (heading) text = text.split(`\n## ${heading}\n`)[1]?.split("\n## ")[0] ?? "";
  return [...text.matchAll(/^```bash\n([\s\S]*?)^```/gm)]
    .flatMap(([, body]) => body.split("\n"))
    .filter((line) => /^(npm (install|uninstall|pkg)|npx shadcn@latest add|echo 24|uv add|flutter pub add)/.test(line))
    .map((line) => line.split(/\s+(?:&&\s+npx playwright|#\s)/)[0]);
}

/** The `run:` steps of the CI template in the devops skill, so the template is tested too. */
function ciSteps(heading) {
  const text = md("devops/references/ci-cd.md").split(`\n## ${heading}\n`)[1].split("\n## ")[0];
  return [...text.matchAll(/^\s+- run: (.+)$/gm)].map(([, step]) => step);
}

// ---------- running ----------

let env = { ...process.env, CI: "true", NEXT_TELEMETRY_DISABLED: "1" };

function run(cwd, command) {
  console.log(`  $ ${command}`);
  try {
    return execSync(command, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64e6 });
  } catch (error) {
    throw new Error(`${command}\n${`${error.stdout}${error.stderr}`.split("\n").slice(-60).join("\n")}`);
  }
}

const runAll = (cwd, list) => list.forEach((command) => run(cwd, command));
const write = (cwd, file, text) => {
  mkdirSync(dirname(join(cwd, file)), { recursive: true });
  writeFileSync(join(cwd, file), text);
};

/** Replace text the skills describe in prose. Fails if the anchor is gone. */
function edit(cwd, file, anchor, replacement) {
  const text = readFileSync(join(cwd, file), "utf8");
  if (!text.includes(anchor)) throw new Error(`${file}: expected to find ${anchor}`);
  writeFileSync(join(cwd, file), text.replace(anchor, replacement));
}

/** A wrong import must be rejected, so a boundary rule that silently stops matching is noticed. */
function mustFail(cwd, file, content, command, expected) {
  const path = join(cwd, file);
  const before = existsSync(path) ? readFileSync(path, "utf8") : undefined;
  write(cwd, file, content);
  let message = "";
  try {
    run(cwd, command);
  } catch (error) {
    message = error.message;
  }
  if (before === undefined) rmSync(path);
  else writeFileSync(path, before);
  if (!message.includes(expected)) throw new Error(`${file}: expected ${command} to report ${expected}\n${message}`);
}

/** Merge the overrides of an "Import boundaries" section into .oxlintrc.json. */
function addOxlintOverrides(cwd, path) {
  const config = JSON.parse(readFileSync(join(cwd, ".oxlintrc.json"), "utf8"));
  const { overrides } = JSON.parse(block(path, /no-restricted-imports/));
  write(cwd, ".oxlintrc.json", JSON.stringify({ ...config, overrides: [...(config.overrides ?? []), ...overrides] }, null, 2));
}

const hookCommands = () => commands("typescript/references/git-hooks.md", "Setup");

/** The PWA section's setup: a logo, then the icons made from it. */
function pwaIcons(app) {
  // The create-vite template has one of these names, the shadcn template the other.
  const icon = ["favicon.svg", "vite.svg"].find((name) => existsSync(join(app, "public", name)));
  run(app, `cp public/${icon} public/logo.svg`);
  const generate = /^npx pwa-assets-generator .+$/m.exec(md("react-vite/references/project-structure.md"))?.[0];
  if (!generate) throw new Error("react-vite: no command to generate the icons");
  run(app, generate);
}

/** The build must produce what makes the app installable, with every icon the manifest names. */
function checkPwa(app) {
  const manifest = JSON.parse(readFileSync(join(app, "dist/manifest.webmanifest"), "utf8"));
  const files = ["sw.js", "apple-touch-icon-180x180.png", "favicon.ico", ...manifest.icons.map((icon) => icon.src)];
  for (const file of files) {
    if (!existsSync(join(app, "dist", file))) throw new Error(`PWA: dist/${file} is missing`);
  }
  if (!readFileSync(join(app, "dist/index.html"), "utf8").includes("manifest.webmanifest")) throw new Error("PWA: no manifest link");
}

/** Format once, as the setup steps say, then run the CI template. */
function nodeChecks(cwd) {
  write(cwd, ".prettierignore", block("typescript/references/git-hooks.md", /^# \.prettierignore/));
  run(cwd, "npx prettier --write --log-level warn .");
  runAll(cwd, ciSteps("Node.js"));
}

const docker = (() => {
  try {
    execSync("docker info", { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

function dockerBuild(cwd, dockerfile, name, inImage) {
  if (!docker) return console.log(`  (Docker is not running, ${name} image not built)`);
  write(cwd, "Dockerfile", dockerfile);
  write(cwd, ".dockerignore", block("devops/references/docker.md", /^node_modules\n/));
  run(cwd, `docker build -q -t skills-check-${name} .`);
  if (inImage) run(cwd, `docker run --rm skills-check-${name} ${inImage}`);
  run(cwd, `docker image rm skills-check-${name}`);
}

/** Run the built app and ask for what a browser needs to install it, and for the security headers. */
function checkNextPwa(app) {
  const port = 3999;
  const get = (path) => `curl -fsS --retry 30 --retry-connrefused --retry-delay 1 http://127.0.0.1:${port}${path}`;
  const server = spawn("npx", ["next", "start", "--port", String(port)], { cwd: app, env, stdio: "ignore", detached: true });
  try {
    const manifest = JSON.parse(run(app, get("/manifest.webmanifest")));
    for (const path of ["/sw.js", "/en/offline", "/favicon.ico", ...manifest.icons.map((icon) => icon.src)]) {
      run(app, `${get(path)} -o /dev/null`);
    }
    const headers = run(app, `${get("/en/offline")} -o /dev/null -D -`);
    if (!/^content-security-policy:/im.test(headers)) throw new Error("react-nextjs: expected the security headers");
  } finally {
    process.kill(-server.pid);
  }
}

// ---------- setup shared by two targets ----------

/** "auth.methods.ts (class AuthMethods) in place of auth.service.ts", as the NestJS conventions say. */
function authToMethods(app) {
  const file = (name) => join(app, "src/auth", name);
  for (const name of ["auth.service.ts", "auth.controller.ts", "auth.module.ts"]) {
    const text = readFileSync(file(name), "utf8").replaceAll("AuthService", "AuthMethods").replaceAll("auth.service.js", "auth.methods.js");
    writeFileSync(file(name.replace("service", "methods")), text);
  }
  rmSync(file("auth.service.ts"));
}

/** The changes react/conventions-examples.md lists for the sign-in code. */
function moveSessionToServices(app) {
  const src = join(app, "src");
  for (const name of ["session.ts", "session.test.ts"]) {
    write(app, `src/services/${name}`, readFileSync(join(src, "lib", name), "utf8").replaceAll('from "./api"', 'from "./http"'));
    rmSync(join(src, "lib", name));
  }
  const imports = [['"@/lib/session"', '"@/services/session"'], ['"./lib/session"', '"./services/session"'], ['"@/lib/api"', '"@/services/http"'], ['"../api"', '"@/services/auth.service"']];
  for (const file of ["router.tsx", "features/auth/components/LoginForm.tsx", "features/auth/components/SignOutButton.tsx"]) {
    const text = readFileSync(join(src, file), "utf8");
    writeFileSync(join(src, file), imports.reduce((result, [from, to]) => result.replaceAll(from, to), text));
  }
}

/** A project with the Express setup commands run, before any code is written. */
function expressProject(work) {
  const app = join(work, "app");
  mkdirSync(app);
  runAll(app, ["git init -q", "npm init -y"]);
  runAll(app, commands("nodejs/references/project-structure.md"));
  runAll(app, commands("nodejs/references/best-practices.md"));
  runAll(app, commands("nodejs-express/references/project-structure.md"));
  runAll(app, commands("nodejs-express/references/auth.md"));
  runAll(app, hookCommands());
  write(app, ".gitignore", "node_modules\ndist\ncoverage\n.env\n");
  return app;
}

/** A uv project with the FastAPI setup commands run, before any code is written. */
function fastapiProject(work) {
  run(work, "uv init --no-package --python 3.13 app");
  const app = join(work, "app");
  rmSync(join(app, "main.py"));
  runAll(app, commands("python-fastapi/references/project-structure.md"));
  runAll(app, commands("python-fastapi/references/testing.md"));
  runAll(app, commands("python-fastapi/references/auth.md"));
  return app;
}

function addInitFiles(app) {
  for (const dir of readdirSync(join(app, "app"), { recursive: true, withFileTypes: true }).filter((e) => e.isDirectory())) {
    appendFileSync(join(dir.parentPath, dir.name, "__init__.py"), "");
  }
  appendFileSync(join(app, "app/__init__.py"), "");
}

/** Format, lock, then run the CI template and the import contract. */
function pythonChecks(app) {
  // Placeholder values. Nothing connects.
  env = { ...env, MONGODB_URI: "mongodb://unused.invalid", MONGODB_DB_NAME: "unused_test", JWT_SECRET: "test-secret-that-is-at-least-32-bytes" };
  runAll(app, ["uv run ruff check --fix .", "uv run ruff format .", "uv lock"]);
  runAll(app, ciSteps("Python"));
  run(app, "uv run lint-imports");
}

// ---------- targets ----------

const targets = {
  express: {
    needs: ["typescript", "nodejs", "nodejs-express", "devops"],
    check(work) {
      const app = expressProject(work);
      extract(app, [
        "typescript/references/tooling.md",
        ...["project-structure", "best-practices", "runtime", "testing"].map((n) => `nodejs/references/${n}.md`),
        ...["project-structure", "best-practices", "testing", "auth"].map((n) => `nodejs-express/references/${n}.md`),
      ]);
      // "Add JWT_SECRET" in project-structure.md, then "Wiring" in auth.md.
      edit(app, "src/config/env.ts", "const schema = z.object({", "const schema = z.object({\n  JWT_SECRET: z.string().min(32),");
      edit(app, "vitest.config.ts", 'LOG_LEVEL: "silent"', 'LOG_LEVEL: "silent", JWT_SECRET: "test-secret-that-is-at-least-32-bytes"');
      edit(app, "src/routes/index.ts", 'import { ordersRouter } from "./orders.js";', [
        'import { createAuthService, createMemoryAuthStore } from "../services/auth.js";',
        'import { createAuthRouter } from "./auth.js";',
        'import { ordersRouter } from "./orders.js";',
      ].join("\n"));
      appendFileSync(join(app, "src/routes/index.ts"), block("nodejs-express/references/auth.md", /^apiRouter\.use\("\/auth"/));
      // "Add ...authPaths" in auth.md.
      edit(app, "src/schemas/openapi.ts", "  paths: {\n", "  paths: {\n    ...authPaths,\n");
      edit(app, "src/schemas/openapi.ts", 'import { createOrderSchema', 'import { authPaths } from "./auth-docs.js";\nimport { createOrderSchema');
      nodeChecks(app);
      mustFail(app, "src/services/probe.ts", 'export * from "../controllers/orders.js";\n', "npx eslint src/services/probe.ts", "no-restricted-imports");
      dockerBuild(app, block("devops/references/docker.md", /dist\/server\.js/), "node");
    },
  },

  "express-conventions": {
    needs: ["typescript", "nodejs", "nodejs-express", "nodejs-express/conventions-examples.md"],
    check(work) {
      const app = expressProject(work);
      runAll(app, commands("nodejs-express/conventions-examples.md"));
      extract(app, ["typescript/references/tooling.md", ...["project-structure", "best-practices", "runtime", "testing"].map((n) => `nodejs/references/${n}.md`)]);
      // The files conventions-examples.md says to take from the references unchanged.
      extract(app, ["project-structure", "best-practices", "auth", "testing"].map((n) => `nodejs-express/references/${n}.md`), [], [
        "src/app.ts",
        "src/server.ts",
        "src/middlewares/validate.ts",
        "src/middlewares/authenticate.ts",
        "src/middlewares/error-handler.ts",
        "src/utils/response.ts",
        "src/utils/request-id.ts",
        "src/utils/refresh-cookie.ts",
        "src/utils/readiness.ts",
        "src/routes/docs.ts",
        "src/schemas/api-docs.ts",
        "src/schemas/auth-docs.ts",
        "tests/integration/openapi.test.ts",
        "tests/integration/ready.test.ts",
        "src/schemas/id.ts",
        "src/schemas/pagination.ts",
        "src/schemas/auth.ts",
      ]);
      extract(app, ["nodejs-express/conventions-examples.md"]);
      nodeChecks(app);
      if (existsSync(join(app, "src/services"))) throw new Error("The conventions layout has no src/services");
      for (const layer of ["methods", "models"]) {
        mustFail(app, `src/${layer}/probe.ts`, 'export * from "../controllers/user.js";\n', `npx eslint src/${layer}/probe.ts`, "no-restricted-imports");
      }
    },
  },

  nestjs: {
    needs: ["typescript", "nodejs", "nodejs-nestjs", "devops"],
    check(work) {
      run(work, "npx -y @nestjs/cli@latest new app --package-manager npm --skip-git");
      const app = join(work, "app");
      run(app, "git init -q");
      runAll(app, commands("nodejs-nestjs/references/project-structure.md"));
      runAll(app, commands("nodejs-nestjs/references/best-practices.md"));
      runAll(app, commands("nodejs-nestjs/references/auth.md"));
      runAll(app, hookCommands());
      run(app, "npx nest g resource orders --no-spec --type rest --no-crud");
      extract(app, ["project-structure", "best-practices", "testing", "auth"].map((n) => `nodejs-nestjs/references/${n}.md`), ["src/app.module.ts"]);
      // Merge into the generated module, as the skill says, and drop the starter's "Hello World".
      for (const file of ["src/app.controller.ts", "src/app.service.ts", "src/app.controller.spec.ts", "test/app.e2e-spec.ts"]) {
        rmSync(join(app, file), { force: true });
      }
      const module = join(app, "src/app.module.ts");
      writeFileSync(module, readFileSync(module, "utf8")
        .replace(/^import \{ App(Controller|Service) \}.*\n/gm, "")
        .replace(/\s*controllers: \[AppController\],/, "")
        .replace(/providers: \[AppService\]/, "providers: []"));
      edit(app, "src/app.module.ts", "@Module({", [
        "import { ConfigModule, ConfigService } from '@nestjs/config';",
        "import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';",
        "import { JwtAuthGuard, jwtSecretProvider } from './common/jwt-auth.guard.js';",
        "import { ApiExceptionFilter } from './common/api-exception.filter.js';",
        "import { EnvelopeInterceptor } from './common/envelope.interceptor.js';",
        "import { validationPipe } from './common/validation.pipe.js';",
        "import { envSchema } from './config/env.js';",
        "import { HealthController } from './health/health.controller.js';",
        "import { AuthModule } from './auth/auth.module.js';",
        "import { TerminusModule } from '@nestjs/terminus';",
        "",
        "@Module({",
      ].join("\n"));
      edit(app, "src/app.module.ts", "imports: [", "imports: [ConfigModule.forRoot({ isGlobal: true, validate: (raw) => envSchema.parse(raw) }), TerminusModule, AuthModule, ");
      edit(app, "src/app.module.ts", "providers: [", "controllers: [HealthController], providers: [jwtSecretProvider, { provide: APP_GUARD, useClass: JwtAuthGuard }, { provide: APP_PIPE, useValue: validationPipe }, { provide: APP_INTERCEPTOR, useClass: EnvelopeInterceptor }, { provide: APP_FILTER, useClass: ApiExceptionFilter }, ");
      edit(app, "src/app.module.ts", "import { ConfigModule, ConfigService }", "import { ConfigModule }");
      // "In the generated main.ts" in project-structure.md.
      edit(app, "src/main.ts", "await app.listen(", `${block("nodejs-nestjs/references/project-structure.md", /^\/\/ in main\.ts/).replace("// in main.ts\n", "")}  await app.listen(`);
      edit(app, "src/main.ts", "async function bootstrap", "import { configureApp } from './common/configure-app.js';\n\nasync function bootstrap");

      // The guard and filter, registered in a probe module.
      write(app, "test/guard.e2e-spec.ts", `
import { Controller, Get, type INestApplication } from "@nestjs/common";
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";
import { Test } from "@nestjs/testing";
import { SignJWT } from "jose";
import request from "supertest";
import { afterAll, beforeAll, expect, it } from "vitest";
import { ApiExceptionFilter } from "../src/common/api-exception.filter.js";
import { EnvelopeInterceptor } from "../src/common/envelope.interceptor.js";
import { JWT_SECRET, JwtAuthGuard } from "../src/common/jwt-auth.guard.js";
import { Public } from "../src/common/public.decorator.js";
const secret = new TextEncoder().encode("test-secret-that-is-at-least-32-bytes");

@Controller()
class ProbeController {
  @Public() @Get("open") open() { return { ok: true }; }
  @Get("closed") closed() { return { ok: true }; }
}

let app: INestApplication;
beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({
    controllers: [ProbeController],
    providers: [
      { provide: JWT_SECRET, useValue: secret },
      { provide: APP_GUARD, useClass: JwtAuthGuard },
      { provide: APP_FILTER, useClass: ApiExceptionFilter },
      { provide: APP_INTERCEPTOR, useClass: EnvelopeInterceptor },
    ],
  }).compile();
  app = moduleRef.createNestApplication();
  await app.init();
});
afterAll(() => app.close());

it("lets public routes through and guards the rest", async () => {
  const open = await request(app.getHttpServer()).get("/open").expect(200);
  const closed = await request(app.getHttpServer()).get("/closed").expect(401);
  expect(closed.body).toMatchObject({ success: false, error: { code: "UNAUTHORIZED", requestId: expect.any(String) } });
  expect(open.body).toEqual({ success: true, data: { ok: true }, meta: {} });
  const token = await new SignJWT().setProtectedHeader({ alg: "HS256" }).setSubject("u1").sign(secret);
  await request(app.getHttpServer()).get("/closed").auth(token, { type: "bearer" }).expect(200);
});
`);
      addOxlintOverrides(app, "nodejs-nestjs/references/project-structure.md");
      nodeChecks(app);
      run(app, "npm run test:e2e");
      mustFail(app, "src/orders/probe.service.ts", 'export * from "./orders.controller.js";\n', "npx oxlint src/orders/probe.service.ts", "no-restricted-imports");

      if (existsSync(join(skills, "nodejs-nestjs/conventions.md"))) {
        // Methods replace the service in the conventions layout.
        rmSync(join(app, "src/orders/orders.service.ts"));
        rmSync(join(app, "src/orders/orders.controller.spec.ts"), { force: true });
        extract(app, ["nodejs-nestjs/conventions.md", "nodejs-nestjs/conventions-examples.md"]);
        authToMethods(app);
        nodeChecks(app);
        run(app, "npm run test:e2e");
        mustFail(app, "src/orders/probe.methods.ts", 'export * from "./orders.controller.js";\n', "npx oxlint src/orders/probe.methods.ts", "no-restricted-imports");
      }
      dockerBuild(app, block("devops/references/docker.md", /dist\/server\.js/).replace("dist/server.js", "dist/main.js"), "nest");
    },
  },

  vite: {
    needs: ["typescript", "react", "react-vite", "devops"],
    check(work) {
      run(work, "npm create vite@latest app -- --template react-ts --no-interactive");
      const app = join(work, "app");
      runAll(app, ["git init -q", "npm install"]);
      runAll(app, commands("react-vite/references/project-structure.md"));
      runAll(app, commands("react/references/i18n.md", "Setup"));
      runAll(app, commands("react/references/best-practices.md", "Data fetching"));
      runAll(app, commands("react/references/best-practices.md", "Forms"));
      runAll(app, commands("react/references/testing.md"));
      runAll(app, commands("react/references/i18n.md", "Catch hardcoded strings"));
      runAll(app, commands("react-vite/references/testing.md"));
      runAll(app, hookCommands());
      for (const file of ["tsconfig.json", "tsconfig.app.json"]) {
        const anchor = file === "tsconfig.json" ? "{" : '"compilerOptions": {';
        const paths = '"paths": { "@/*": ["./src/*"] },';
        edit(app, file, anchor, file === "tsconfig.json" ? `{\n  "compilerOptions": { ${paths.slice(0, -1)} },` : `${anchor}\n    ${paths}`);
      }
      pwaIcons(app);
      rmSync(join(app, "src/App.tsx"));
      rmSync(join(app, "src/App.css"), { force: true });
      extract(app, [
        ...["project-structure", "best-practices", "testing", "auth"].map((n) => `react-vite/references/${n}.md`),
        ...["coding-style", "best-practices", "i18n", "testing", "auth"].map((n) => `react/references/${n}.md`),
      ]);
      write(app, "src/layouts/AppLayout.tsx", "export function AppLayout() {\n  return null;\n}\n");
      write(app, "src/pages/HomePage.tsx", "export function HomePage() {\n  return null;\n}\n");
      // The hardcoded string rule from i18n.md must load and fire.
      const lintConfig = JSON.parse(readFileSync(join(app, ".oxlintrc.json"), "utf8"));
      const extra = JSON.parse(block("react/references/i18n.md", /jsPlugins/));
      write(app, ".oxlintrc.json", JSON.stringify({ ...lintConfig, ...extra, rules: { ...lintConfig.rules, ...extra.rules } }, null, 2));
      addOxlintOverrides(app, "react-vite/references/project-structure.md");
      nodeChecks(app);
      checkPwa(app);
      mustFail(app, "src/lib/probe.ts", 'export * from "../features/orders/api";\n', "npx oxlint src/lib/probe.ts", "no-restricted-imports");
      write(app, "src/Hardcoded.tsx", "export function Hardcoded() {\n  return <p>Hello world</p>;\n}\n");
      let caught = false;
      try {
        run(app, "npx oxlint src/Hardcoded.tsx");
      } catch (error) {
        caught = error.message.includes("no-literal-string");
      }
      if (!caught) throw new Error("A hardcoded string was not reported");
      rmSync(join(app, "src/Hardcoded.tsx"));
      mustFail(app, "src/Hardcoded.tsx", 'export function Hardcoded() {\n  return <input placeholder="Search" />;\n}\n', "npx oxlint src/Hardcoded.tsx", "no-literal-string");
      mustFail(app, "src/services/probe.ts", 'export * from "../features/orders/api";\n', "npx oxlint src/services/probe.ts", "no-restricted-imports");
      write(app, "nginx.conf", block("devops/references/docker.md", /^# nginx\.conf/));
      // A build does not read the nginx config, so ask nginx to.
      dockerBuild(app, block("devops/references/docker.md", /nginx-unprivileged/), "vite", "nginx -t");
    },
  },

  // The shadcn template that react/conventions.md scaffolds with.
  "vite-conventions": {
    needs: ["typescript", "react", "react-vite", "react/conventions.md", "react/conventions-examples.md"],
    check(work) {
      const scaffold = /npx shadcn@latest init -t vite [^#\n]+/.exec(md("react/conventions.md"))?.[0];
      if (!scaffold) throw new Error("react/conventions.md: no command to scaffold with");
      run(work, scaffold.trim());
      const app = join(work, "my-app");
      // conventions.md says init leaves its own repository: one commit, or none when git has no identity.
      const commits = run(app, "git rev-list --all --count").trim();
      if (commits !== "0" && commits !== "1") throw new Error(`Expected at most the scaffold commit, found ${commits}`);
      rmSync(join(app, ".git"), { recursive: true });
      run(app, "git init -q");

      runAll(app, commands("react/conventions.md", "Vite: after scaffolding"));
      runAll(app, ["npx shadcn@latest add dialog"]);
      runAll(app, commands("react-vite/references/project-structure.md"));
      runAll(app, commands("react/references/i18n.md", "Setup"));
      runAll(app, commands("react/references/best-practices.md", "Data fetching"));
      runAll(app, commands("react/references/best-practices.md", "Forms"));
      runAll(app, commands("react/references/testing.md"));
      runAll(app, commands("react/references/i18n.md", "Catch hardcoded strings"));
      runAll(app, commands("react-vite/references/testing.md"));
      runAll(app, hookCommands());

      rmSync(join(app, "src/App.tsx"));
      // "Keep the generated vite.config.ts" and add the proxy.
      extract(app, ["project-structure", "best-practices", "testing", "auth"].map((n) => `react-vite/references/${n}.md`), ["vite.config.ts"]);
      const pwa = /^ {4}VitePWA\(\{[\s\S]*?^ {4}\}\),/m.exec(md("react-vite/references/project-structure.md"))?.[0];
      if (!pwa) throw new Error("react-vite: no VitePWA plugin in vite.config.ts");
      edit(app, "vite.config.ts", "plugins: [react(), tailwindcss()],", `plugins: [\n    react(),\n    tailwindcss(),\n${pwa}\n  ],\n  server: { proxy: { "/api": "http://localhost:3000" } },`);
      edit(app, "vite.config.ts", 'import { defineConfig } from "vite"', 'import { defineConfig } from "vite"\nimport { VitePWA } from "vite-plugin-pwa"');
      pwaIcons(app);
      extract(app, ["coding-style", "best-practices", "i18n", "testing", "auth"].map((n) => `react/references/${n}.md`));
      extract(app, ["react/conventions-examples.md"]);
      moveSessionToServices(app);
      // The files conventions-examples.md replaces.
      for (const file of ["lib/api.ts", "lib/api.test.ts", "features/auth/api.ts", "features/orders/api.ts", "features/orders/hooks/useOrders.ts", "features/orders/components/OrderList.tsx"]) {
        rmSync(join(app, "src", file));
      }
      edit(app, "src/components/ui/sonner.tsx", 'from "next-themes"', 'from "@/components/theme-provider"');
      write(app, "src/layouts/AppLayout.tsx", 'import { Outlet } from "react-router";\nimport { Toaster } from "@/components/ui/sonner";\n\nexport function AppLayout() {\n  return (\n    <>\n      <Outlet />\n      <Toaster />\n    </>\n  );\n}\n');
      // Ordinary shadcn usage, which the hardcoded string rule must accept.
      write(app, "src/pages/HomePage.tsx", 'import { useTranslation } from "react-i18next";\nimport { Button } from "@/components/ui/button";\n\nexport function HomePage() {\n  const { t } = useTranslation();\n  return (\n    <Button type="button" variant="outline" size="sm">\n      {t("save")}\n    </Button>\n  );\n}\n');

      const strip = (path, pattern) => block(path, pattern).replace("// inside defineConfig([...])\n", "");
      const literals = strip("react/references/i18n.md", /^import i18next/);
      const at = literals.indexOf("{\n  files:");
      edit(app, "eslint.config.js", "export default defineConfig([", `${literals.slice(0, at)}import prettier from "eslint-config-prettier/flat";\n\nexport default defineConfig([`);
      edit(app, "eslint.config.js", "\n])", `\n${literals.slice(at)}${strip("react-vite/references/project-structure.md", /^\/\/ inside defineConfig/)}  prettier,\n])`);

      // Built-in English text must be reported, then translated.
      const dialog = "src/components/ui/dialog.tsx";
      const english = readFileSync(join(app, dialog), "utf8");
      mustFail(app, dialog, english, `npx eslint ${dialog}`, "no-literal-string");
      write(app, dialog, `import i18n from "@/i18n"\n${english.replace(/>(\s*)Close(\s*)</g, '>$1{i18n.t("close")}$2<')}`);
      edit(app, "src/i18n/locales/en.json", "{", '{\n  "close": "Close",');

      nodeChecks(app);
      checkPwa(app);
      for (const dir of ["lib", "services"]) {
        mustFail(app, `src/${dir}/probe.ts`, 'export * from "../features/orders/schema";\n', `npx eslint src/${dir}/probe.ts`, "no-restricted-imports");
      }
      mustFail(app, "src/probe.tsx", 'export function Probe() {\n  return <input placeholder="Search" />;\n}\n', "npx eslint src/probe.tsx", "no-literal-string");
      mustFail(app, "src/probe.ts", 'export const count: number = "one";\n', "npm run typecheck", "error TS2322");

      // The commit hook, with ESLint in place of Oxlint.
      const { "lint-staged": staged } = JSON.parse(block("react-vite/references/project-structure.md", /"lint-staged"/));
      for (const [glob, steps] of Object.entries(staged)) {
        if (Array.isArray(steps)) staged[glob] = steps.map((step) => step.replace("oxlint --fix", "eslint --fix --no-warn-ignored"));
      }
      const manifest = JSON.parse(readFileSync(join(app, "package.json"), "utf8"));
      write(app, "package.json", `${JSON.stringify({ ...manifest, "lint-staged": staged }, null, 2)}\n`);
      write(app, ".husky/pre-commit", block("typescript/references/git-hooks.md", /^# \.husky\/pre-commit/));
      run(app, "git add -A");
      run(app, "git -c user.name=check -c user.email=check@example.invalid commit -q -m check");
    },
  },

  nextjs: {
    needs: ["typescript", "react", "react-nextjs", "devops"],
    check(work) {
      run(work, "npx -y create-next-app@latest app --ts --app --src-dir --tailwind --eslint --use-npm --yes");
      const app = join(work, "app");
      runAll(app, commands("react-nextjs/references/project-structure.md"));
      runAll(app, commands("react-nextjs/references/i18n.md"));
      runAll(app, commands("react-nextjs/references/testing.md"));
      runAll(app, commands("react-nextjs/references/best-practices.md", "Calling APIs"));
      runAll(app, commands("react-nextjs/references/pwa.md"));
      runAll(app, commands("react-nextjs/references/auth.md"));
      runAll(app, hookCommands());
      // "Icons" in pwa.md: one of the template's SVGs stands in for the logo.
      run(app, `cp public/${readdirSync(join(app, "public")).find((name) => name.endsWith(".svg"))} public/logo.svg`);
      const icons = [...md("react-nextjs/references/pwa.md").matchAll(/^(?:npx pwa-assets-generator|mv) .+$/gm)];
      if (icons.length !== 3) throw new Error("react-nextjs: expected the commands that generate and place the icons");
      runAll(app, icons.map(([command]) => command));
      rmSync(join(app, "src/app/layout.tsx"));
      rmSync(join(app, "src/app/page.tsx"));
      // auth.md comes after i18n.md, whose proxy.ts it replaces.
      extract(app, ["project-structure", "i18n", "auth", "best-practices", "testing", "pwa"].map((n) => `react-nextjs/references/${n}.md`));
      // A placeholder for what the skill leaves to the project.
      write(app, "src/app/[locale]/page.tsx", 'import { useTranslations } from "next-intl";\n\nexport default function Home() {\n  const t = useTranslations();\n  return <h1>{t("app_name")}</h1>;\n}\n');
      edit(app, "eslint.config.mjs", "const eslintConfig", [
        'import prettier from "eslint-config-prettier/flat";',
        block("react-nextjs/references/i18n.md", /^import i18next/).replace("// inside defineConfig([...])\n", ""),
        block("react-nextjs/references/project-structure.md", /const boundaries/).replace("// inside defineConfig([...])\n", ""),
        "const eslintConfig",
      ].join("\n"));
      edit(app, "eslint.config.mjs", "]);", "  noLiteralStrings,\n  ...boundaries,\n  prettier,\n]);");
      edit(app, "next.config.ts", "cacheComponents: true,", 'cacheComponents: true, output: "standalone",');
      // "add to next.config.ts" in best-practices.md, under Security.
      edit(app, "next.config.ts", "const nextConfig", 'import { securityHeaders } from "./src/lib/security-headers";\n\nconst nextConfig');
      edit(app, "next.config.ts", "cacheComponents: true,", 'cacheComponents: true, headers: async () => [{ source: "/:path*", headers: securityHeaders }],');
      // "Render <ServiceWorker />" in pwa.md.
      const layout = "src/app/[locale]/layout.tsx";
      edit(app, layout, "<NextIntlClientProvider>{children}</NextIntlClientProvider>", "<NextIntlClientProvider>\n          <ServiceWorker />\n          {children}\n        </NextIntlClientProvider>");
      edit(app, layout, 'import "../globals.css";', 'import { ServiceWorker } from "@/components/common/ServiceWorker";\nimport "../globals.css";');
      nodeChecks(app);
      checkNextPwa(app);
      mustFail(app, "src/lib/probe.ts", 'export * from "../features/orders/data";\n', "npx eslint src/lib/probe.ts", "no-restricted-imports");
      mustFail(app, "src/components/probe.tsx", 'export function Probe() {\n  return <input placeholder="Search" />;\n}\n', "npx eslint src/components/probe.tsx", "no-literal-string");
      mustFail(app, "src/features/orders/probe.ts", 'export * from "@/app/[locale]/page";\n', "npx eslint src/features/orders/probe.ts", "no-restricted-imports");
      dockerBuild(app, block("devops/references/docker.md", /\.next\/standalone/), "next");
    },
  },

  fastapi: {
    needs: ["python", "python-fastapi", "devops"],
    check(work) {
      const app = fastapiProject(work);
      runAll(app, commands("python-fastapi/references/database.md"));
      appendFileSync(join(app, "pyproject.toml"), `\n${block("python-fastapi/references/project-structure.md", /^\[tool\.ruff\]/)}`);
      extract(app, ["project-structure", "database", "best-practices", "testing", "auth"].map((n) => `python-fastapi/references/${n}.md`));
      addInitFiles(app);
      // database.md adds the connection to Settings.
      const connection = block("python-fastapi/references/database.md", /^# add to class Settings/);
      edit(app, "app/core/config.py", "    jwt_secret: str", `${connection.slice(connection.indexOf("\n") + 1)}    jwt_secret: str`);
      // "Wiring" in auth.md
      edit(app, "app/main.py", "    yield\n", "    app.state.auth_service = AuthService(MemoryAuthStore(), get_settings().jwt_secret)\n    yield\n");
      edit(app, "app/main.py", '    app.include_router(orders_router, prefix="/api/v1")\n', '    app.include_router(orders_router, prefix="/api/v1")\n    app.include_router(auth_router, prefix="/api/v1")\n');
      edit(app, "app/main.py", "from app.core.errors", "from app.auth.router import router as auth_router\nfrom app.auth.service import AuthService, MemoryAuthStore\nfrom app.core.config import get_settings\nfrom app.core.errors");
      edit(app, "pyproject.toml", 'containers = ["app.products", "app.orders"]', 'containers = ["app.products", "app.orders", "app.auth"]');
      pythonChecks(app);
      mustFail(app, "app/orders/models.py", `${readFileSync(join(app, "app/orders/models.py"), "utf8")}\nfrom app.orders import router  # noqa\n`, "uv run lint-imports", "BROKEN");
      run(app, 'uv run python -c "import app.core.mongo, app.core.database"');
      dockerBuild(app, block("devops/references/docker.md", /app\.main:app/), "python");
    },
  },

  "fastapi-conventions": {
    needs: ["python", "python-fastapi", "python-fastapi/conventions.md", "python-fastapi/conventions-examples.md"],
    check(work) {
      const app = fastapiProject(work);
      runAll(app, commands("python-fastapi/conventions-examples.md"));
      // The tool settings of the references, with the import contract of this layout.
      const settings = block("python-fastapi/references/project-structure.md", /^\[tool\.ruff\]/).split("[tool.importlinter]")[0];
      appendFileSync(join(app, "pyproject.toml"), `\n${settings}${block("python-fastapi/conventions-examples.md", /^\[tool\.importlinter\]/)}`);
      extract(app, ["python-fastapi/conventions.md", "python-fastapi/conventions-examples.md"]);
      addInitFiles(app);
      pythonChecks(app);
      mustFail(app, "app/methods/probe.py", "from app.controllers import user  # noqa\n", "uv run lint-imports", "BROKEN");
      for (const script of ["check-soft-delete", "check-auth-flow"]) {
        const module = script.replaceAll("-", "_");
        write(app, `${module}.py`, readFileSync(join(root, `scripts/${script}.py`), "utf8"));
        run(app, `uv run python -m ${module}`);
      }
    },
  },

  postgresql: {
    needs: ["postgresql"],
    check(app) {
      runAll(app, ["npm init -y", "npm pkg set type=module", "npm install -D typescript@~6.0 @types/node@24"]);
      runAll(app, commands("postgresql/references/project-structure.md"));
      extract(app, ["postgresql/references/project-structure.md", "postgresql/references/testing.md", "postgresql/conventions.md"]);
      write(app, "tsconfig.json", JSON.stringify({ compilerOptions: { strict: true, module: "nodenext", target: "es2024", noEmit: true, skipLibCheck: true, types: ["node"] }, include: ["src", "tests"] }));
      runAll(app, ["npx tsc", "npx drizzle-kit generate --name init"]);
    },
  },

  mongodb: {
    needs: ["mongodb"],
    check(app) {
      runAll(app, ["npm init -y", "npm pkg set type=module", "npm install mongoose mongoose-delete zod", "npm install -D typescript@~6.0 @types/node@24 vitest"]);
      extract(app, ["mongodb/references/project-structure.md", "mongodb/references/testing.md"]);
      write(app, "tsconfig.json", JSON.stringify({ compilerOptions: { strict: true, module: "nodenext", target: "es2024", noEmit: true, skipLibCheck: true, types: ["node"] }, include: ["src", "tests"] }));
      run(app, "npx tsc");
      run(app, "npx vitest run tests/unit");
      // Soft delete must survive the recommended global settings. The query is cast, never sent.
      const settings = md("mongodb/references/project-structure.md").match(/mongoose\.set\(.+\);/g) ?? [];
      write(app, "soft-delete.mjs", `
import mongoose from "mongoose";
import mongooseDelete from "mongoose-delete";
${settings.join("\n")}
const schema = new mongoose.Schema({ email: String });
schema.plugin(mongooseDelete, { deletedAt: true, deletedBy: true, overrideMethods: "all" });
const query = mongoose.model("User", schema).find({ email: "a@example.com" });
query._castConditions();
if (query.error()) throw query.error();
`);
      run(app, "node soft-delete.mjs");
    },
  },

  flutter: {
    needs: ["flutter"],
    check(work) {
      run(work, "flutter create --org com.example --platforms android,ios my_app");
      const app = join(work, "my_app");
      run(app, "git init -q");
      runAll(app, commands("flutter/references/project-structure.md"));
      rmSync(join(app, "lib/main.dart"));
      rmSync(join(app, "test/widget_test.dart"));
      // The pubspec.yaml block is a fragment, applied below.
      // auth.md comes last: it replaces files of the other two.
      extract(app, ["project-structure", "i18n", "testing", "auth"].map((n) => `flutter/references/${n}.md`), ["pubspec.yaml"]);
      write(app, "l10n.yaml", block("flutter/references/i18n.md", /^# l10n\.yaml/));
      // i18n.md: needed on 3.50.0 and 3.50.1 only.
      if (/Flutter 3\.50\.[01] /.test(run(app, "flutter --version"))) {
        appendFileSync(join(app, "l10n.yaml"), "header: '// ignore_for_file: deprecated_member_use'\n");
      }
      if (!readFileSync(join(app, "pubspec.yaml"), "utf8").includes("generate: true")) {
        edit(app, "pubspec.yaml", "\nflutter:\n", "\nflutter:\n  generate: true\n");
      }
      appendFileSync(join(app, ".gitignore"), "untranslated.json\n");
      runAll(app, ["flutter gen-l10n", "dart format .", "flutter analyze", "flutter test"]);
      const architecture = "flutter test test/architecture_test.dart";
      mustFail(app, "lib/core/probe.dart", "export '../features/orders/domain/order.dart';\n", architecture, "core must not depend on features");
      mustFail(app, "lib/features/orders/data/probe.dart", "import 'package:my_app/features/orders/presentation/orders_screen.dart';\n", architecture, "data must not depend on presentation");
      write(app, ".githooks/pre-commit", block("flutter/references/git-hooks.md", /^#!\/bin\/sh/));
      runAll(app, ["chmod +x .githooks/pre-commit", "git config core.hooksPath .githooks", "git add -A"]);
      run(app, "git -c user.name=check -c user.email=check@example.invalid commit -q -m check");
    },
  },
};

// ---------- main ----------

const requested = process.argv.slice(2);
const unknown = requested.filter((name) => !targets[name]);
if (unknown.length) {
  console.error(`Unknown target(s): ${unknown.join(", ")}\nTargets: ${Object.keys(targets).join(", ")}`);
  process.exit(1);
}

const failed = [];
for (const name of requested.length ? requested : Object.keys(targets)) {
  const { needs, check } = targets[name];
  // A project that pruned skills only checks what it kept.
  if (!needs.every((skill) => existsSync(join(skills, skill)))) {
    console.log(`SKIP ${name}`);
    continue;
  }
  console.log(`\n== ${name}`);
  const work = mkdtempSync(join(tmpdir(), `skills-${name}-`));
  try {
    check(work);
    console.log(`PASS ${name}`);
    rmSync(work, { recursive: true, force: true });
  } catch (error) {
    failed.push(name);
    console.error(`FAIL ${name} (left in ${work})\n${error.message}`);
  }
}

if (failed.length) {
  console.error(`\nFailed: ${failed.join(", ")}`);
  process.exit(1);
}
