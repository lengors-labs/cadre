import assert from "node:assert/strict";
import { chmod, mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Agent } from "@opencode/plugin";
import {
  applyAgent,
  loadAgents,
  loadSkill,
  loadSkills,
  parseAgent,
  readUserTiersFile,
  registerAgents,
  resolveAgentTiers,
  validateCadreAgent,
} from "../src/definitions.js";

const worker = `---
description: Reviews code
mode: subagent
model: example/model#high
tier: review
steps: 8
request:
  headers: { X-Test: value }
  body: { temperature: 0.2 }
permissions:
  - { action: "*", resource: "*", effect: deny }
  - { action: read, resource: "*", effect: allow }
  - { action: read, resource: "*.env", effect: deny }
---
Review changes.\n`;

test("reads metadata, request, ordered permissions and explicit worker mode", () => {
  const definition = parseAgent(worker, "/agents/reviewer.md");
  assert.throws(
    () => validateCadreAgent(definition, "reviewer.md"),
    /must not specify a model/,
  );
  assert.equal(definition.mode, "subagent");
  assert.equal(definition.system, "Review changes.");
  const agent: { -readonly [K in keyof Agent.Info]: Agent.Info[K] } =
    Agent.Info.default(Agent.ID.make("reviewer"));
  applyAgent(agent, definition);
  assert.equal(agent.mode, "subagent");
  assert.deepEqual(agent.model, {
    providerID: "example",
    id: "model",
    variant: "high",
  });
  assert.deepEqual(agent.request.headers, { "X-Test": "value" });
  assert.deepEqual(agent.request.body, { temperature: 0.2 });
  assert.deepEqual(agent.permissions, definition.permissions);
  agent.permissions[0].effect = "allow";
  assert.equal(definition.permissions[0].effect, "deny");
});

test("accepts all documented modes without assigning meaning to the ID", () => {
  for (const mode of ["primary", "subagent", "all"]) {
    assert.equal(
      parseAgent(worker.replace("mode: subagent", `mode: ${mode}`), "worker.md")
        .mode,
      mode,
    );
  }
  assert.equal(parseAgent("Prompt", "anything.md").mode, "primary");
  assert.throws(
    () =>
      validateCadreAgent(
        parseAgent(worker.replace("mode: subagent\n", ""), "worker.md"),
        "worker.md",
      ),
    /explicit mode/,
  );
  assert.equal(
    parseAgent(worker.replace("mode: subagent", "disabled: true"), "worker.md")
      .disabled,
    true,
  );
});

test("separates supported OpenCode parsing from cadre deny-first validation", () => {
  const parsed = parseAgent(
    worker
      .replace("model: example/model#high\n", "")
      .replace('  - { action: "*", resource: "*", effect: deny }\n', ""),
    "reviewer.md",
  );
  assert.throws(() => validateCadreAgent(parsed, "reviewer.md"), /deny-all/);
  assert.throws(
    () =>
      parseAgent(
        worker.replace("permissions:", "tools: [shell]\npermissions:"),
        "reviewer.md",
      ),
    /unsupported/,
  );
  assert.throws(
    () =>
      parseAgent(
        worker.replace("model: example/model#high", "model: model"),
        "reviewer.md",
      ),
    /model/,
  );
  assert.throws(
    () =>
      parseAgent(
        worker.replace("effect: allow", "effect: maybe"),
        "reviewer.md",
      ),
    /invalid permission/,
  );
});

test("discovers nested agents and fails if the asset directory is missing", async () => {
  const root = await mkdtemp(join(tmpdir(), "cadre-agents-"));
  await assert.rejects(loadAgents(join(root, "absent")), { code: "ENOENT" });
  await mkdir(join(root, "agents", "team"), { recursive: true });
  await writeFile(
    join(root, "agents", "team", "reviewer.md"),
    worker.replace("model: example/model#high\n", ""),
  );
  await writeFile(join(root, "agents", "notes.txt"), "ignored");
  assert.deepEqual(
    (await loadAgents(join(root, "agents"))).map((agent) => agent.id),
    ["team/reviewer"],
  );
});

test("resolves tiers once and reports unmapped agents without choosing a model", () => {
  const source = worker.replace("model: example/model#high\n", "");
  const agent = parseAgent(source, "reviewer.md");
  validateCadreAgent(agent, "reviewer.md");
  const warnings: string[] = [];
  const resolved = resolveAgentTiers(
    [agent],
    { tiers: { review: "example/reasoner#high" } },
    (message) => warnings.push(message),
  );
  assert.deepEqual(resolved[0].model, {
    providerID: "example",
    id: "reasoner",
    variant: "high",
  });
  assert.equal(agent.model, undefined);
  assert.equal(warnings.length, 0);
  const [unmapped] = resolveAgentTiers([agent], {}, (message) =>
    warnings.push(message),
  );
  assert.equal(unmapped.model, undefined);
  assert.match(warnings[0], /reviewer.*review.*inheriting/);
  const draft: { -readonly [K in keyof Agent.Info]: Agent.Info[K] } =
    Agent.Info.default(Agent.ID.make("reviewer"));
  applyAgent(draft, unmapped);
  assert.equal(draft.model, undefined);
  assert.equal(
    resolveAgentTiers([{ ...agent, disabled: true }], undefined, () =>
      assert.fail(),
    )[0].model,
    undefined,
  );
  assert.throws(
    () =>
      resolveAgentTiers([agent], { tiers: { review: "invalid" } }, () => {}),
    /invalid model/,
  );
  assert.throws(
    () => resolveAgentTiers([agent], { tiers: [] }, () => {}),
    /options.tiers/,
  );
  assert.throws(
    () =>
      validateCadreAgent(
        parseAgent(source.replace("tier: review\n", ""), "reviewer.md"),
        "reviewer.md",
      ),
    /require a tier/,
  );
  assert.throws(
    () =>
      parseAgent(
        source.replace("tier: review", "tier: provider/model"),
        "reviewer.md",
      ),
    /invalid tier/,
  );
});

/** @param {string} tier */
const tierAgent = (tier: string) =>
  parseAgent(
    worker
      .replace("model: example/model#high\n", "")
      .replace("tier: review", `tier: ${tier}`),
    `${tier}.md`,
  );

test("applies per-tier precedence options, environment, file, then inheritance", () => {
  const agents = [
    tierAgent("review"),
    tierAgent("design"),
    tierAgent("coding"),
    tierAgent("writing"),
  ];
  const warnings: string[] = [];
  const infos: string[] = [];
  const resolved = resolveAgentTiers(
    agents,
    { tiers: { review: "example/from-options" } },
    (message) => warnings.push(message),
    {
      environment: JSON.stringify({
        review: "example/from-env",
        design: "example/from-env",
      }),
      file: JSON.stringify({
        design: "example/from-file",
        coding: "example/from-file#max",
      }),
      info: (message) => infos.push(message),
    },
  );
  assert.deepEqual(
    resolved.map((agent) => agent.model?.id),
    ["from-options", "from-env", "from-file", undefined],
  );
  assert.equal(resolved[2].model?.variant, "max");
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /agent writing has unmapped tier writing/);
  assert.deepEqual(infos, [
    "cadre: tier review -> example/from-options (options)",
    "cadre: tier design -> example/from-env (environment)",
    "cadre: tier coding -> example/from-file#max (file)",
    "cadre: tier writing -> session model (inherited)",
  ]);
});

test("treats an absent or empty CADRE_TIERS value as absent without warnings", () => {
  for (const environment of [undefined, ""]) {
    const warnings: string[] = [];
    const resolved = resolveAgentTiers(
      [tierAgent("review")],
      undefined,
      (message) => warnings.push(message),
      { environment },
    );
    assert.equal(resolved[0].model, undefined);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /inheriting the session model/);
  }
});

test("contains malformed user-level sources and keeps resolving the chain", () => {
  const agent = tierAgent("review");
  const cases: [string, { environment?: string; file?: string }, RegExp][] = [
    ["invalid JSON", { environment: "{not json" }, /CADRE_TIERS: invalid JSON/],
    [
      "a JSON array",
      { environment: "[]" },
      /CADRE_TIERS: expected a JSON object/,
    ],
    [
      "an invalid tier name",
      { environment: '{"Review": "example/review"}' },
      /CADRE_TIERS: invalid tier name Review/,
    ],
    [
      "an invalid model",
      { environment: '{"review": "invalid"}' },
      /CADRE_TIERS: tier review: invalid model/,
    ],
    [
      "one invalid entry discards the whole source",
      { environment: '{"review": "example/review", "Bad": "example/bad"}' },
      /CADRE_TIERS: invalid tier name Bad/,
    ],
    [
      "a malformed file",
      { file: "{oops" },
      /the user tiers file: invalid JSON/,
    ],
  ];
  for (const [name, chain, pattern] of cases) {
    const warnings: string[] = [];
    const resolved = resolveAgentTiers(
      [agent],
      undefined,
      (message) => warnings.push(message),
      chain,
    );
    assert.equal(resolved[0].model, undefined, name);
    assert.equal(warnings.length, 2, name);
    assert.equal(
      warnings.filter((message) => /ignoring/.test(message)).length,
      1,
      name,
    );
    assert.match(warnings[0], pattern, name);
    assert.match(warnings[1], /agent review has unmapped tier review/);
  }
  const warnings: string[] = [];
  const resolved = resolveAgentTiers(
    [agent],
    undefined,
    (message) => warnings.push(message),
    {
      environment: "not json",
      file: JSON.stringify({ review: "example/kept" }),
    },
  );
  assert.equal(resolved[0].model?.id, "kept");
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /CADRE_TIERS/);
});

test("keeps malformed plugin options failing loudly", () => {
  const agent = tierAgent("review");
  assert.throws(
    () => resolveAgentTiers([agent], "options", () => {}),
    /plugin options must be an object/,
  );
  assert.throws(
    () => resolveAgentTiers([agent], { tiers: "review" }, () => {}),
    /options\.tiers must be an object/,
  );
  assert.throws(
    () =>
      resolveAgentTiers(
        [agent],
        { tiers: { "Bad Tier": "example/review" } },
        () => {},
      ),
    /invalid mapping for tier Bad Tier/,
  );
  assert.throws(
    () =>
      resolveAgentTiers(
        [agent],
        { tiers: { review: { providerID: "example", id: "review" } } },
        () => {},
      ),
    /invalid mapping for tier review/,
  );
});

test("reads the user tiers file from XDG_CONFIG_HOME or HOME and contains read failures", async () => {
  const root = await mkdtemp(join(tmpdir(), "cadre-tiers-"));
  const warnings: string[] = [];
  const report = (message: string) => warnings.push(message);
  assert.equal(
    await readUserTiersFile(report, {
      XDG_CONFIG_HOME: join(root, "absent"),
      HOME: root,
    }),
    undefined,
  );
  assert.deepEqual(warnings, []);
  await mkdir(join(root, "xdg", "cadre"), { recursive: true });
  await writeFile(
    join(root, "xdg", "cadre", "tiers.json"),
    '{"review": "example/review"}',
  );
  await mkdir(join(root, "home", ".config", "cadre"), { recursive: true });
  await writeFile(
    join(root, "home", ".config", "cadre", "tiers.json"),
    '{"coding": "example/coding"}',
  );
  assert.equal(
    await readUserTiersFile(report, {
      XDG_CONFIG_HOME: join(root, "xdg"),
      HOME: join(root, "home"),
    }),
    '{"review": "example/review"}',
  );
  assert.equal(
    await readUserTiersFile(report, {
      XDG_CONFIG_HOME: "",
      HOME: join(root, "home"),
    }),
    '{"coding": "example/coding"}',
  );
  assert.equal(
    await readUserTiersFile(report, {
      XDG_CONFIG_HOME: "relative-xdg",
      HOME: join(root, "home"),
    }),
    '{"coding": "example/coding"}',
  );
  assert.equal(await readUserTiersFile(report, {}), undefined);
  assert.deepEqual(warnings, []);
  // root bypasses DAC, so the unreadable-file case only applies to others.
  if (process.getuid?.() !== 0) {
    const locked = join(root, "locked", "cadre");
    await mkdir(locked, { recursive: true });
    await writeFile(join(locked, "tiers.json"), '{"review": "example/review"}');
    await chmod(join(locked, "tiers.json"), 0);
    try {
      assert.equal(
        await readUserTiersFile(report, {
          XDG_CONFIG_HOME: join(root, "locked"),
        }),
        undefined,
      );
      assert.equal(warnings.length, 1);
      assert.match(warnings[0], /the user tiers file .*tiers\.json/);
    } finally {
      await chmod(join(locked, "tiers.json"), 0o644);
    }
  }
});

test("refuses agent collisions before changing the registry and skips disabled definitions", () => {
  const definitions = [
    parseAgent(worker, "reviewer.md"),
    parseAgent(worker, "build.md"),
  ];
  const updates: string[] = [];
  const editor = {
    get: (id: string) => (id === "build" ? {} : undefined),
    update: (id: string) => {
      updates.push(id);
    },
  };
  assert.throws(
    () => registerAgents(editor, definitions),
    /agent ID already exists: build/,
  );
  assert.deepEqual(updates, []);
  definitions[1].disabled = true;
  registerAgents(editor, definitions);
  assert.deepEqual(updates, ["reviewer"]);
});

test("discovers multiple skills and applies canonical autoinvoke precedence", async () => {
  const root = await mkdtemp(join(tmpdir(), "cadre-skills-"));
  for (const [id, frontmatter] of [
    [
      "first",
      "name: First\ndisable-model-invocation: true\nmetadata:\n  opencode/autoinvoke: true",
    ],
    [
      "second",
      "description: Second\ndisable-model-invocation: false\nmetadata:\n  opencode/autoinvoke: false",
    ],
    ["third", "disable-model-invocation: true"],
  ]) {
    await mkdir(join(root, id));
    await writeFile(
      join(root, id, "SKILL.md"),
      `---\n${frontmatter}\n---\nInstructions`,
    );
  }
  const skills = await loadSkills(root);
  assert.deepEqual(
    skills.map((s) => [s.id, s.name, s.autoinvoke]),
    [
      ["first", "First", true],
      ["second", "second", false],
      ["third", "third", false],
    ],
  );
  assert.equal(skills[0].path, join(root, "first", "SKILL.md"));
  assert.equal(skills[0].content, "Instructions");
  await assert.rejects(loadSkills(join(root, "absent")), { code: "ENOENT" });
});

test("loads the packaged workflow and its supporting script", async () => {
  const path = join(process.cwd(), "skills", "issue-workflow", "SKILL.md");
  const skill = await loadSkill(path);
  assert.equal(skill.id, "issue-workflow");
  assert.ok(skill.description?.includes("End-to-end"));
  assert.ok(skill.content.includes("# Issue-to-PR workflow"));
  assert.ok(
    (
      await readFile(
        join(
          process.cwd(),
          "skills",
          "issue-workflow",
          "scripts",
          "normalize-index-modes.py",
        ),
        "utf8",
      )
    ).length > 0,
  );
});
