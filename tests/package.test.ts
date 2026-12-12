import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("Git package does not declare scripts that trigger Git preparation", async () => {
  const { readFile } = await import("node:fs/promises");
  const manifest = JSON.parse(await readFile("package.json", "utf8")) as {
    scripts?: Record<string, string>;
  };
  for (const script of [
    "prepare",
    "preinstall",
    "install",
    "postinstall",
    "prepack",
    "build",
  ]) {
    assert.ok(
      !(script in (manifest.scripts ?? {})),
      `${script} triggers Git preparation`,
    );
  }
});

test(
  "installed package loads with native Node and registers packaged assets",
  { timeout: 120_000 },
  async () => {
    const root = await mkdtemp(join(tmpdir(), "cadre-package-"));
    const consumer = join(root, "consumer");
    await mkdir(consumer);
    const output = execFileSync(
      "npm",
      ["pack", "--ignore-scripts", "--json", "--pack-destination", root],
      { encoding: "utf8" },
    );
    const [pack] = JSON.parse(output) as [
      { filename: string; files: { path: string }[] },
    ];
    for (const path of [
      "src/index.js",
      "src/definitions.js",
      "agents/architect.md",
      "agents/developer.md",
      "agents/docwriter.md",
      "agents/gitmanager.md",
      "agents/orchestrator.md",
      "agents/researcher.md",
      "agents/reviewer.md",
      "agents/verifier.md",
      "skills/issue-workflow/SKILL.md",
      "skills/issue-workflow/scripts/normalize-index-modes.py",
    ]) {
      assert.ok(
        pack.files.some((file) => file.path === path),
        `missing ${path}`,
      );
    }
    execFileSync(
      "npm",
      [
        "install",
        "--ignore-scripts",
        "--omit=dev",
        "--no-audit",
        "--no-fund",
        join(root, pack.filename),
      ],
      { cwd: consumer, stdio: "pipe" },
    );
    const script = `
    import plugin from '@lengors-labs/cadre';
    import assert from 'node:assert/strict';
    const skills = [];
    let transform;
    await plugin.setup({
      options: { tiers: { review: 'example/model#high' } },
      agent: { transform: async callback => { transform = callback; } },
      skill: { transform: async callback => callback({ get: () => undefined, add: skill => skills.push(skill) }) },
    });
    for (let i = 0; i < 2; i++) {
      const agents = {};
      transform({ get: () => undefined, update: (id, apply) => { agents[id] = { request: {} }; apply(agents[id]); } });
      assert.deepEqual(Object.keys(agents), ['architect', 'developer', 'docwriter', 'gitmanager', 'orchestrator', 'researcher', 'reviewer', 'verifier']);
      assert.deepEqual(agents.reviewer.model, { providerID: 'example', id: 'model', variant: 'high' });
      assert.equal(agents.architect.model, undefined);
      assert.equal(agents.researcher.model, undefined);
      for (const agent of Object.values(agents)) assert.equal('tier' in agent, false);
    }
    const warnings = [];
    console.warn = message => warnings.push(message);
    await plugin.setup({
      agent: { transform: async callback => { transform = callback; } },
      skill: { transform: async () => {} },
    });
    assert.equal(warnings.length, 8);
    assert.ok(warnings.some(message => /reviewer.*review.*inheriting/.test(message)));
    for (let i = 0; i < 2; i++) {
      const agents = [];
      transform({ get: () => undefined, update: (_id, apply) => { const agent = { request: {} }; apply(agent); agents.push(agent); } });
      assert.equal(agents.length, 8);
      for (const agent of agents) assert.equal(agent.model, undefined);
    }
    assert.equal(warnings.length, 8);
    assert.equal(plugin.id, 'cadre');
    assert.deepEqual(skills.map(s => s.id), ['draft-issue', 'issue-workflow']);
    assert.ok(skills[0].path.includes('node_modules'));
  `;
    execFileSync(process.execPath, ["--input-type=module", "-e", script], {
      cwd: consumer,
      stdio: "pipe",
      env: {
        ...process.env,
        CADRE_TIERS: "",
        XDG_CONFIG_HOME: join(root, "no-xdg"),
      },
    });
  },
);
