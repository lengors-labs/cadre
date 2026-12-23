import assert from "node:assert/strict";
import { join } from "node:path";
import test from "node:test";
import {
  loadAgents,
  loadSkills,
  resolveAgentTiers,
} from "../src/definitions.js";

const rule = (
  action: string,
  resource: string,
  effect: "allow" | "ask" | "deny",
) => ({
  action,
  resource,
  effect,
});
const common = [
  rule("*", "*", "deny"),
  rule("read", "*", "allow"),
  rule("read", "*.env", "deny"),
  rule("read", "*.env.*", "deny"),
  rule("glob", "*", "allow"),
  rule("grep", "*", "allow"),
];
const web = [rule("webfetch", "*", "allow"), rule("websearch", "*", "allow")];
const github = [
  "get_file_contents",
  "list_issues",
  "search_issues",
  "issue_read",
  "search_pull_requests",
  "list_commits",
  "list_tags",
  "get_latest_release",
].map((name) => rule(`github_${name}`, "*", "allow"));

test("shipped read-only agents have exact ordered capability boundaries", async () => {
  const agents = (await loadAgents(join(process.cwd(), "agents"))).filter(
    (agent) => ["architect", "researcher", "reviewer"].includes(agent.id),
  );
  const expected = [
    { id: "architect", tier: "design", permissions: common },
    {
      id: "researcher",
      tier: "research",
      permissions: [...common, ...web, ...github],
    },
    {
      id: "reviewer",
      tier: "review",
      permissions: [...common, ...web, rule("subagent", "verifier", "allow")],
    },
  ];
  assert.deepEqual(
    agents.map((agent) => agent.id),
    expected.map((agent) => agent.id),
  );
  for (const [index, agent] of agents.entries()) {
    assert.equal(agent.mode, "subagent");
    assert.equal(agent.tier, expected[index].tier);
    assert.equal(agent.steps, undefined);
    assert.ok(agent.description);
    assert.ok(agent.system?.includes("read-only"));
    assert.equal(agent.model, undefined);
    assert.deepEqual(agent.permissions, expected[index].permissions);
  }
});

test("writing and executing agents have exact ordered capability boundaries", async () => {
  const agents = (await loadAgents(join(process.cwd(), "agents"))).filter(
    (agent) => ["developer", "verifier", "docwriter"].includes(agent.id),
  );
  const base = [
    common[0],
    rule("external_directory", "*", "deny"),
    ...common.slice(1),
  ];
  const shell = [
    rule("shell", "*", "allow"),
    ...[
      "docker *rm*",
      "docker *prune*",
      "docker *deploy*",
      "git push *",
      "git reset --hard *",
      "git clean *",
    ].map((pattern) => rule("shell", pattern, "deny")),
  ];
  const execute = rule("execute", "*", "deny");
  const withEdit = [
    ...base.slice(0, 5),
    rule("edit", "*", "allow"),
    ...base.slice(5),
  ];
  const expected = [
    {
      id: "developer",
      tier: "coding",
      permissions: [
        ...withEdit,
        ...web,
        rule("subagent", "verifier", "allow"),
        ...shell,
        execute,
      ],
    },
    { id: "docwriter", tier: "writing", permissions: [...withEdit, execute] },
    {
      id: "verifier",
      tier: "verification",
      permissions: [...base, ...shell, execute],
    },
  ];
  assert.deepEqual(
    agents.map((agent) => agent.id),
    expected.map((agent) => agent.id),
  );
  for (const [index, agent] of agents.entries()) {
    assert.equal(agent.mode, "subagent");
    assert.equal(agent.tier, expected[index].tier);
    assert.equal(agent.model, undefined);
    assert.ok(agent.description && agent.system);
    assert.deepEqual(agent.permissions, expected[index].permissions);
  }
  for (const id of ["developer", "verifier"]) {
    const agent = agents.find((item) => item.id === id)!;
    assert.match(agent.system!, /docker --context <context> <subcommand>/);
    assert.match(agent.system!, /not a security boundary/);
  }
  assert.match(
    agents.find((agent) => agent.id === "verifier")!.system!,
    /Never deploy/,
  );
});

test("GitManager has the exclusive enumerated GitHub write boundary", async () => {
  const agents = await loadAgents(join(process.cwd(), "agents"));
  const manager = agents.find((agent) => agent.id === "gitmanager");
  assert.ok(manager);
  const writes = [
    "create_branch",
    "create_pull_request",
    "update_pull_request",
    "merge_pull_request",
    "add_issue_comment",
    "issue_write",
    "sub_issue_write",
    "update_issue_status",
    "actions_run_trigger",
  ];
  const reads = [
    "get_me",
    "list_issues",
    "search_issues",
    "issue_read",
    "pull_request_read",
    "list_repository_collaborators",
    "search_users",
    "ui_get",
    "actions_list",
    "actions_get",
  ];
  assert.equal(manager.mode, "subagent");
  assert.equal(manager.tier, "mechanical");
  assert.equal(manager.model, undefined);
  const shell = [
    "git status*",
    "git diff*",
    "git ls-files*",
    "git ls-remote*",
    "git rev-parse*",
    "git merge-base*",
    "git log*",
    "git show*",
    "git remote -v*",
    "git branch --show-current*",
    "git branch -a*",
    "git worktree list*",
    "git config --get*",
    "git config --path --get*",
    "git config user.email",
    "git var*",
    "git add*",
    "git update-index*",
    "git commit*",
    "git push*",
  ].map((pattern) => rule("shell", pattern, "allow"));
  assert.deepEqual(manager.permissions, [
    ...common,
    rule("skill", "issue-workflow", "allow"),
    ...shell,
    rule("shell", "git push*--force*", "deny"),
    rule("shell", "git push* -f*", "deny"),
    rule("shell", "git push*--force-with-lease*", "ask"),
    rule("shell", "git push* +*", "deny"),
    rule("shell", "git fetch*", "allow"),
    ...[...writes, ...reads].map((name) =>
      rule(`github_${name}`, "*", "allow"),
    ),
  ]);
  for (const agent of agents.filter((agent) => agent.id !== manager.id)) {
    assert.ok(
      agent.permissions.every(
        (permission) =>
          permission.effect !== "allow" ||
          (!writes.some((name) => permission.action === `github_${name}`) &&
            permission.action !== "github_*" &&
            permission.action !== "*"),
      ),
      `${agent.id} must not allow GitHub writes`,
    );
  }
  for (const name of ["push_files", "create_or_update_file"])
    assert.ok(
      agents.every((agent) =>
        agent.permissions.every(
          (permission) =>
            permission.action !== `github_${name}` ||
            permission.effect !== "allow",
        ),
      ),
    );
  const merge = rule("github_merge_pull_request", "*", "allow");
  assert.ok(manager.permissions.some((p) => p.action === merge.action));
  for (const agent of agents.filter((agent) => agent.id !== manager.id))
    assert.ok(
      !agent.permissions.some((p) => p.action === merge.action),
      `${agent.id} must not merge pull requests`,
    );
  for (const phrase of [
    "codemode: false",
    "Never close issues",
    "force-push form",
    "Force-push is permitted only through `--force-with-lease`",
    "explicit authorization for that specific branch",
    "`git ls-remote` that the remote ref has not",
    "`git fetch` is read-only",
    "auto-merge",
    "explicit author or committer",
    "non-noreply",
    "guardrails, not a security",
    "Merging is instruction-only",
    "`expectedHeadSha`",
    "Resolve milestone numbers through `ui_get`",
    "return only the milestone name",
    "attaches or removes sub-issue links",
    "which triggers a `workflow_dispatch` run",
    "the grant is silent unreachability",
  ])
    assert.ok(manager.system?.includes(phrase), phrase);
});

test("Orchestrator is the primary coordinator with a pinned delegation boundary", async () => {
  const agents = await loadAgents(join(process.cwd(), "agents"));
  const orchestrator = agents.find((agent) => agent.id === "orchestrator");
  assert.ok(orchestrator);
  const workers = [
    "architect",
    "researcher",
    "developer",
    "verifier",
    "reviewer",
    "docwriter",
    "gitmanager",
  ];
  assert.equal(orchestrator.mode, "primary");
  assert.equal(orchestrator.tier, "orchestration");
  assert.equal(orchestrator.model, undefined);
  assert.ok(orchestrator.description);
  assert.deepEqual(orchestrator.permissions, [
    ...common,
    rule("question", "*", "allow"),
    rule("skill", "issue-workflow", "allow"),
    rule("skill", "draft-issue", "allow"),
    rule("opencode_worktree_create", "*", "allow"),
    rule("opencode_session_move", "*", "allow"),
    ...workers.map((worker) => rule("subagent", worker, "allow")),
  ]);
  assert.deepEqual(
    agents
      .filter((agent) => agent.id !== orchestrator.id)
      .map((agent) => agent.id)
      .sort(),
    [...workers].sort(),
  );
  assert.deepEqual(
    agents.filter((agent) => agent.mode === "primary").map((agent) => agent.id),
    [orchestrator.id],
  );
  for (const action of ["edit", "shell", "execute"])
    assert.ok(
      orchestrator.permissions.every(
        (permission) =>
          permission.action !== action || permission.effect !== "allow",
      ),
      `orchestrator must not allow ${action}`,
    );
  assert.ok(
    orchestrator.permissions.every(
      (permission) => !permission.action.startsWith("github_"),
    ),
    "orchestrator must not hold remote write",
  );
  for (const action of ["opencode_worktree_create", "opencode_session_move"])
    for (const other of agents.filter((agent) => agent.id !== orchestrator.id))
      assert.ok(
        !other.permissions.some((permission) => permission.action === action),
        `${other.id} must not hold ${action}`,
      );
  for (const phrase of [
    "effective blast radius is the union of the",
    "Delegation is one-way",
    "complete context and",
    "defined return shape",
    "Workers cannot ask the user for clarification",
    "Verifier is listed here",
    "Keep the tree one level deep",
    "experimental.subagent_depth",
    "Synthesize the workers' results",
    "Never return a raw",
    "concatenation of child output",
    "never attempt to invoke an agent outside this list",
    "Workspace preparation is yours alone",
    "never delegate workspace preparation or session\nmovement to a worker",
    "You are the only agent that holds the",
    "use it to surface questions to the user rather than guessing",
  ])
    assert.ok(orchestrator.system?.includes(phrase), phrase);
});

test("tools an agent's instructions depend on are allowed by name", async () => {
  const agents = await loadAgents(join(process.cwd(), "agents"));
  // The deny-all first rule removes any tool not later allowed by name from
  // the model's schema: a missing grant is silent unreachability, not a
  // denial. This table is curated, not parsed from the instructions: each
  // entry names a tool an agent's instructions or procedures require.
  const required: Record<string, string[]> = {
    orchestrator: [
      // The `issue-workflow` skill instructs the orchestrator to ask the
      // user at several points; `question` is the only way to surface a form.
      "question",
      // The skill's workspace-preparation step names both tools.
      "opencode_worktree_create",
      "opencode_session_move",
    ],
    gitmanager: [
      // `github_issue_write` takes a milestone number, and only `ui_get`
      // with the `milestones` method returns one.
      "github_ui_get",
      // The `draft-issue` skill's native sub-issue path attaches or removes
      // sub-issue links through `sub_issue_write`; `issue_read` returns the
      // child's numeric database id.
      "github_sub_issue_write",
      // The prose grants workflow dispatch: `actions_run_trigger` triggers a
      // `workflow_dispatch` run, and `actions_list` and `actions_get` list
      // and read the runs. Reachable only when the actions toolset is enabled
      // on the GitHub MCP server.
      "github_actions_run_trigger",
      "github_actions_list",
      "github_actions_get",
      // Planning status is built-in, so `issue_fields` cannot reach it: the
      // prose changes an existing issue's status through `update_issue_status`.
      // Reachable only when the deployment exposes the tool.
      "github_update_issue_status",
    ],
  };
  for (const [id, actions] of Object.entries(required)) {
    const agent = agents.find((item) => item.id === id);
    assert.ok(agent, `${id} must be in the shipped roster`);
    for (const action of actions)
      assert.ok(
        agent.permissions.some(
          (permission) =>
            permission.action === action && permission.effect === "allow",
        ),
        `${id} must allow ${action} by name; its instructions depend on it`,
      );
  }
  // Workers must not hold `question`: a headless ask blocks until
  // interrupted, so ambiguity returns to the orchestrator instead.
  for (const agent of agents.filter((item) => item.id !== "orchestrator"))
    assert.ok(
      !agent.permissions.some((permission) => permission.action === "question"),
      `${agent.id} must not hold question`,
    );
});

test("every shipped skill is granted by name to at least one agent", async () => {
  const agents = await loadAgents(join(process.cwd(), "agents"));
  const skills = await loadSkills(join(process.cwd(), "skills"));
  assert.ok(skills.length > 0);
  for (const skill of skills) {
    assert.ok(
      agents.some((agent) =>
        agent.permissions.some(
          (permission) =>
            permission.action === "skill" &&
            permission.resource === skill.id &&
            permission.effect === "allow",
        ),
      ),
      `skill ${skill.id} is not granted to any agent`,
    );
  }
});

test("shipped tiers resolve consumer models or inherit with a warning", async () => {
  const agents = await loadAgents(join(process.cwd(), "agents"));
  const warnings: string[] = [];
  const mapped = resolveAgentTiers(
    agents,
    {
      tiers: {
        design: "example/design#high",
        research: "example/research",
        review: "example/review",
        coding: "example/coding",
        verification: "example/verification",
        writing: "example/writing",
        mechanical: "example/mechanical#off",
        orchestration: "example/orchestration",
      },
    },
    (message) => warnings.push(message),
  );
  assert.deepEqual(
    mapped.map((agent) => agent.model?.id),
    [
      "design",
      "coding",
      "writing",
      "mechanical",
      "orchestration",
      "research",
      "review",
      "verification",
    ],
  );
  assert.equal(mapped[0].model?.variant, "high");
  assert.equal(mapped[3].model?.variant, "off");
  assert.equal(warnings.length, 0);
  const unmapped = resolveAgentTiers(agents, undefined, (message) =>
    warnings.push(message),
  );
  assert.ok(unmapped.every((agent) => agent.model === undefined));
  assert.equal(warnings.length, agents.length);
  for (const agent of agents)
    assert.ok(
      warnings.some((message) =>
        message.includes(`${agent.id} has unmapped tier ${agent.tier}`),
      ),
    );
});
