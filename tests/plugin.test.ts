import assert from "node:assert/strict";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Agent, type Plugin } from "@opencode/plugin";
import plugin from "../src/index.js";

test("registers replay-safe transforms and makes the workflow skill available", async () => {
  const transforms: Record<string, (editor: never) => void> = {};
  const context = {
    agent: {
      transform: async (callback: (editor: never) => void) => {
        transforms.agent = callback;
      },
    },
    skill: {
      transform: async (callback: (editor: never) => void) => {
        transforms.skill = callback;
      },
    },
  } as unknown as Plugin.Context;
  assert.equal(plugin.id, "cadre");
  await plugin.setup(context);
  assert.ok(transforms.agent);
  assert.ok(transforms.skill);
  for (let i = 0; i < 2; i++) {
    const skills: { id: string; content: string }[] = [];
    transforms.skill({
      get: () => undefined,
      add: (skill: (typeof skills)[number]) => skills.push(skill),
    } as never);
    assert.deepEqual(
      skills.map((skill) => skill.id),
      ["draft-issue", "issue-workflow"],
    );
    assert.match(skills[0].content, /Draft-issue workflow/);
    assert.match(skills[1].content, /Issue-to-PR workflow/);
    transforms.agent({
      get: () => undefined,
      update: (id: string, apply: (agent: unknown) => void) => {
        apply(Agent.Info.default(Agent.ID.make(id)));
      },
    } as never);
  }
});

test("falls back to CADRE_TIERS and the user tiers file when options are absent", async () => {
  const root = await mkdtemp(join(tmpdir(), "cadre-plugin-"));
  await mkdir(join(root, "xdg", "cadre"), { recursive: true });
  await writeFile(
    join(root, "xdg", "cadre", "tiers.json"),
    JSON.stringify({ review: "example/from-file#high" }),
  );
  const saved = {
    CADRE_TIERS: process.env.CADRE_TIERS,
    XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME,
  };
  const warnings: string[] = [];
  const logs: string[] = [];
  const savedWarn = console.warn;
  const savedLog = console.log;
  console.warn = (message: string) => warnings.push(message);
  console.log = (message: string) => logs.push(message);
  process.env.CADRE_TIERS = JSON.stringify({ design: "example/from-env" });
  process.env.XDG_CONFIG_HOME = join(root, "xdg");
  try {
    let transform: ((editor: never) => void) | undefined;
    await plugin.setup({
      agent: {
        transform: async (callback: (editor: never) => void) => {
          transform = callback;
        },
      },
      skill: { transform: async () => {} },
    } as unknown as Plugin.Context);
    assert.ok(transform);
    const models: Record<string, unknown> = {};
    transform({
      get: () => undefined,
      update: (id: string, apply: (agent: { model?: unknown }) => void) => {
        const agent: { model?: unknown } = {};
        apply(agent);
        models[id] = agent.model;
      },
    } as never);
    assert.deepEqual(models.architect, {
      providerID: "example",
      id: "from-env",
    });
    assert.deepEqual(models.reviewer, {
      providerID: "example",
      id: "from-file",
      variant: "high",
    });
    assert.equal(models.developer, undefined);
    assert.ok(
      logs.includes("cadre: tier design -> example/from-env (environment)"),
    );
    assert.ok(
      logs.includes("cadre: tier review -> example/from-file#high (file)"),
    );
    assert.ok(logs.includes("cadre: tier coding -> session model (inherited)"));
    assert.equal(warnings.length, 6);
    assert.ok(warnings.every((message) => /unmapped tier/.test(message)));
  } finally {
    console.warn = savedWarn;
    console.log = savedLog;
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("survives a malformed CADRE_TIERS value and still loads", async () => {
  const root = await mkdtemp(join(tmpdir(), "cadre-plugin-"));
  const saved = {
    CADRE_TIERS: process.env.CADRE_TIERS,
    XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME,
  };
  const warnings: string[] = [];
  const savedWarn = console.warn;
  const savedLog = console.log;
  console.warn = (message: string) => warnings.push(message);
  console.log = () => {};
  process.env.CADRE_TIERS = "{oops";
  process.env.XDG_CONFIG_HOME = join(root, "empty-xdg");
  try {
    let transform: ((editor: never) => void) | undefined;
    // setup must resolve, not reject, despite the malformed source.
    await plugin.setup({
      agent: {
        transform: async (callback: (editor: never) => void) => {
          transform = callback;
        },
      },
      skill: { transform: async () => {} },
    } as unknown as Plugin.Context);
    assert.ok(transform);
    const sourceWarnings = warnings.filter((message) =>
      /CADRE_TIERS/.test(message),
    );
    assert.equal(sourceWarnings.length, 1);
    assert.match(sourceWarnings[0], /ignoring CADRE_TIERS/);
    // The eight agents still register and inherit the session model.
    assert.equal(warnings.length, 9);
    assert.equal(
      warnings.filter((message) => /unmapped tier/.test(message)).length,
      8,
    );
  } finally {
    console.warn = savedWarn;
    console.log = savedLog;
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
