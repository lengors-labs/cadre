# Cadre &middot; [![GitHub license](https://img.shields.io/github/license/lengors-labs/cadre?color=blue)](https://github.com/lengors-labs/cadre/blob/main/LICENSE)

Cadre is the [`lengors-labs`](https://github.com/lengors-labs) OpenCode agent
plugin. It ships one reviewed roster of agent definitions, installed per
repository from a single version tag, so every project runs the same boundaries
instead of each developer maintaining a private set.

## What this is

Cadre is an OpenCode plugin package. During `setup` it reads the Markdown files
in `agents/`, resolves the model tier each agent declares, and registers the
agents for the session. The package contains:

- `agents/*.md` — eight agent definitions as plain Markdown with YAML
  frontmatter. Prompts stay diffable, and changing one is a reviewed pull
  request rather than a prompt copied between machines.
- `skills/issue-workflow/SKILL.md` — the issue-to-PR procedure, runnable by the
  publishing agent or by a human.
- `skills/draft-issue/SKILL.md` — the request-to-issue procedure, runnable by
  the orchestrator or by a human.
- `src/index.js` — the entrypoint exported from `package.json` (`exports["."]`).

The package is deliberately model-agnostic: each agent declares a `tier`, and
the consuming repository maps tiers to provider models (see
[Model tiers](#model-tiers)). No provider or model ID is committed here.

Cadre is built against OpenCode 2.2.6 and `@opencode/plugin` 2.2.6.

## Install

Cadre is declared per repository in `opencode.jsonc`. The
[`lengors-labs/template`](https://github.com/lengors-labs/template) carries the
same entry, so a repository generated from it gets cadre without an install
step:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["github:lengors-labs/cadre#v1.0.0"]
}
```

The pin is a release tag because cadre releases are tag-only: `v<version>` is
the version (see [Release model](#release-model)). A tag pin never changes the
installed package silently, but it remains update-checkable — `opencode plugin
check` reports newer releases and `opencode plugin update` installs one.
Adopting a new cadre version in generated repositories is a deliberate template
change.

Cadre is opt-in; nothing is deployed machine-wide. To switch it off in one
repository, disable the plugin ID instead of deleting the pin:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["github:lengors-labs/cadre#v1.0.0", "-cadre"]
}
```

A `plugin.use` policy can also deny it, for example
`{ "action": "plugin.use", "resource": "cadre", "effect": "deny" }`. The
converse matters just as much: a policy that denies plugins broadly must allow
cadre explicitly, because policies can only tighten what is already allowed:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "policies": [
    { "action": "plugin.use", "resource": "*", "effect": "deny" },
    { "action": "plugin.use", "resource": "cadre", "effect": "allow" }
  ]
}
```

Policy statements are evaluated in order and the last match wins, so the
exception follows the broad denial.

## Roster

Eight agents, one per role. Only the orchestrator is a primary agent; the rest
are subagents that a caller invokes.

| Agent        | Mode     | Holds                                                                                                | Why the boundary                                                                                                   |
| :----------- | :------- | :--------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------- |
| Orchestrator | primary  | `read`, `glob`, `grep`, `question`, `issue-workflow`, `draft-issue`; `subagent` pinned to the seven workers | No `edit`, no `shell`, no remote write. Its reach is delegation, so the pinned list is the real blast radius.      |
| Architect    | subagent | `read`, `glob`, `grep`                                                                               | No web tools: it consumes the researcher's brief, so one source cannot be read two ways. No `shell` and no `edit`. |
| Researcher   | subagent | `read`, `glob`, `grep`, `webfetch`, `websearch`; eight enumerated read-only GitHub tools             | The only read-only agent with web access, and it has no `shell`: cluster inspection goes through Verifier.         |
| Developer    | subagent | `read`, `edit`, `glob`, `grep`, `webfetch`, `websearch`, guarded `shell`; Verifier as its only child | The only agent with both `edit` and `shell`. No GitHub MCP: publication belongs to GitManager.                     |
| Verifier     | subagent | `read`, `glob`, `grep`, guarded `shell`                                                              | Deliberately no `edit`: it cannot fix what it is judging. Never deploys.                                           |
| Reviewer     | subagent | `read`, `glob`, `grep`, `webfetch`, `websearch`; Verifier as its only child                          | No `shell`, no `edit`. Command runs go to Verifier, never to the built-in `explore` agent, which holds `shell`.    |
| DocWriter    | subagent | `read`, `edit`, `glob`, `grep`                                                                       | Has `edit`, deliberately no `shell`: documentation changes cannot run commands.                                    |
| GitManager   | subagent | `read`, `glob`, `grep`, `issue-workflow`, Git-publication `shell`, enumerated GitHub MCP             | The only agent that writes to the remote. See [Why one writer](#why-one-writer).                                   |

Every definition begins with a deny-all rule, then allows only the capabilities
listed. Reads of `*.env` and `*.env.*` are denied for all agents; Developer,
Verifier and DocWriter also deny `external_directory`.

The deny-all first rule is the silent-failure mode: it removes any tool or
action not later allowed by name from the model's schema, so a missing grant
removes the tool silently and is not a denial — invisible in review until the
agent simply will not act. Any tool an agent's instructions depend on must be
allowed by name; the test suite enforces a curated set of recorded tool
dependencies.

Skills are granted per agent by name, never with a wildcard: a
`{ action: skill, resource: <id>, effect: allow }` rule. The grant is
load-bearing: without it the deny-all first rule removes the `skill` tool from
the agent's schema entirely, so a missing grant is silent unreachability, not
a denied call. Every shipped skill must be granted to at least one agent,
which the test suite enforces, and an agent with no procedure gets no grant:
the default is none.

Delegation is one level deep: `experimental.subagent_depth` defaults to `1`, so
a worker cannot spawn another worker. The orchestrator lists Verifier directly
for that reason; a worker's own `subagent` rule to Verifier is a second hop and
fails at the default depth. Raise the depth deliberately if you want nested
delegation, and do not assume it works.

## Why one writer

Only GitManager touches the remote. It stages, commits and pushes through local
Git with a repository-scoped credential, and it uses the GitHub MCP server for
issue and pull-request operations. Both halves are enumerated: eight write tools
(`create_branch`, `create_pull_request`, `update_pull_request`,
`merge_pull_request`, `add_issue_comment`, `issue_write`, `sub_issue_write`,
`actions_run_trigger`) and ten read tools, the read-only `ui_get` metadata
tool that resolves milestone numbers, plus the `actions_list` and `actions_get`
pair that inspects workflow runs. It has no wildcard MCP rule, no `delete_file`,
no `update_pull_request_branch`, and no project or ruleset tools.

Every other agent denies `git push`, and none holds a GitHub write tool. That
denial is a guardrail, not a boundary — Developer and Verifier hold a broad
`shell`, so the controls are the credential scope, the isolation the deployment
provides and branch rulesets, described in [Trust model](#trust-model-honest).
Put write capability nowhere near the orchestrator: the orchestrator is the most
privileged agent by reach, so it must not also be the only one that can mutate
the remote.

Merging is instruction-only. GitManager merges a pull request only when the
handoff carries the user's explicit instruction for that pull request, pinned to
the reviewed head commit (`expectedHeadSha`). It verifies state, base and checks
first, and stops if the head advanced or the pull request is blocked, failing or
draft. It never enables auto-merge, never merges to resolve a conflict, and
never merges to make a failing check pass.

The orchestrator's blast radius is the union of every agent in its pinned
`subagent` list. Auditing its own tool rules in isolation therefore proves very
little; audit the reachable set as one unit.

## Verifier vs Reviewer

Both read and report, but they answer different questions:

|              | Verifier                            | Reviewer                                    |
| :----------- | :---------------------------------- | :------------------------------------------ |
| Question     | Does it run, and do the gates pass? | Is this correct, safe and complete?         |
| Input        | The working tree and commands       | A diff and the surrounding design           |
| Output       | PASS/FAIL per check                 | Findings in severity order with `file:line` |
| Reproducible | Yes — rerun the command             | No — it needs a second opinion              |

Keeping them separate keeps a failing gate from being "fixed" by the agent that
judges it, and stops review reasoning prices from being spent on `npm test`.

Verifier has no `edit` tool, so it cannot edit through tools, and its PASS is
auditable. That is an accountability property, not an incapability: `shell` can
still write, and Verifier can run commands that modify the working tree. Treat
its report as observed evidence, not as proof that nothing changed.

## Trust model (honest)

OpenCode's base policy allows every action and asks only about `*.env` reads.
Each cadre definition prepends a deny-all rule and then allows specific
capabilities, so the file, not the default, decides what an agent may do.
Permissions are ordered and the last matching rule wins; when an operation
touches several resources, any `deny` denies the whole operation. A saved "allow
always" approval never overrides a configured deny.

The roster splits into three kinds of boundary:

- **Bound by permissions** — Orchestrator, Architect, Researcher and Reviewer
  hold neither `edit` nor `shell`; DocWriter holds `edit` but no `shell`. Their
  tool access is fixed when the agent loads and cannot be widened by a prompt, a
  file or a web page.
- **Guarded, not bounded** — Developer and Verifier hold `shell`. Shell runs
  with the host user's filesystem, process and network authority, can read the
  credential store, and its directory inference is best effort. Their deny rules
  exist to prevent accidents; they are not a security boundary.
- **Publishing** — GitManager's shell is limited to Git inspection, staging,
  committing and pushing, which is still a shell. A deployment should provide
  its isolation and a short-lived, repository-scoped credential that no other
  agent can reach.

`execute` is Code Mode, not the terminal: denying it removes Code Mode and its
loopback `fetch`. The command tool is `shell`. Cadre denies `execute` for every
agent. Setting `codemode: false` on the GitHub MCP server under
`mcp.servers.github` documents the intent to expose those tools directly; it is
not required for them to remain available.

`external_directory` defaults to allow, and only Developer, Verifier and
DocWriter deny it. A deployment that needs an external worktree must configure a
trusted root and add an `external_directory` exception after the agent's deny
rule; a global allow alone does not survive, because agent rules append.

What survives a hostile or injected prompt: the deny-all first rule, the
enumerated MCP allowlists, the orchestrator's pinned subagent list, the
credential scope, whatever OS-level isolation the deployment provides and branch
rulesets. For `edit` and `shell` holders, the permission table is a guardrail
that the permitted command can bypass; it is not the control.

## Distribution and precedence

Cadre is declared per repository and inherited from the template at creation. A
generated repository is a snapshot: a later template or cadre release does not
reach it until the pin is bumped in that repository.

Agents ship as deployed Markdown. The plugin reads the files at `setup` and
registers each definition, so the roster is one artifact rather than a copy per
developer. Registration is an upsert on an unused ID, but cadre refuses to
overwrite an existing one: a same-ID definition from any scope is a load error,
not a silent override. A boundary that an unprivileged configuration can replace
is not a boundary.

OpenCode merges agent definitions in configuration order: later scalar values
replace earlier ones, request maps merge by key, and permission rules append,
with the system scope winning scalars. A project-defined agent with the same ID
therefore widens and merges rather than cleanly replacing the packaged
definition — which is exactly why cadre rejects that collision instead of
resolving it. Global permissions are applied before agent rules, so an agent can
refine them but not erase them. Plugin arrays also merge from lowest to highest
precedence, so a repository adds to the template's list instead of replacing
it — which is why disabling cadre takes a `-cadre` entry rather than an empty
array.

## Model tiers

Agents stay model-agnostic. Each `agents/*.md` declares a `tier`, which cadre
owns and parses; it is not an OpenCode agent field and is never passed to the
agent registry. Tiers map to `provider/model` or `provider/model#variant`
values, and the repository can declare that mapping in its plugin entry:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    {
      "package": "github:lengors-labs/cadre#v1.0.0",
      "options": {
        "tiers": {
          "design": "provider/reasoning#xhigh",
          "review": "provider/reasoning#high",
          "orchestration": "provider/long-context#medium",
          "coding": "provider/long-context#max",
          "research": "provider/long-context#max",
          "verification": "provider/fast#low",
          "writing": "provider/cheap-output#medium",
          "mechanical": "provider/fast"
          // or "provider/fast#<the provider's non-reasoning variant>"
        }
      }
    }
  ]
}
```

Every ID above is a placeholder. The example shows the shape, not a
recommendation: the package is deliberately model-agnostic, and a per-token
price comparison can invert against cost per task.

The variant after `#` is reasoning effort. It belongs in the mapping, never in
an agent file, because it is provider-specific. Tier mapping selects a model; it
does not itself disable reasoning, so configure the provider's actual
non-reasoning option for `mechanical` and verify the effective setting rather
than assuming a generic name works.

An unmapped tier leaves `model` unset, so the agent inherits the parent
session's model, and cadre warns per unmapped agent. At startup, cadre also
logs every enabled agent's tier with its resolved model and the source that
supplied it — including tiers that inherit — so an inheriting agent is
visible without grepping per-agent warnings. Cadre never guesses a model.

The mapping does not have to live in the repository. Which model to use
depends on the developer's providers and budget, so cadre also reads two
user-level sources, each a JSON object mapping tier names to the same
`provider/model` or `provider/model#variant` values:

- `CADRE_TIERS`, an environment variable holding the JSON object.
- `~/.config/cadre/tiers.json`, honouring `$XDG_CONFIG_HOME` when it is set
  and absolute; otherwise `$HOME/.config` is the fallback.

Precedence is per tier: the repository's `options.tiers` first, then
`CADRE_TIERS`, then the user file, and only then inheritance. The first
source that defines a tier wins, so a repository can ship mappings for the
tiers it names while a developer supplies user-level values for the rest.

A malformed user-level source is contained: unparseable JSON, a value that is
not an object, or any invalid tier name or model reference warns once naming
the source and skips the whole source — the plugin still loads. An unset or
empty `CADRE_TIERS`, or a missing file, is silently absent; an existing but
unreadable file warns and is skipped. A malformed `options.tiers` still fails
loudly: `setup` rejects, as before.

A tier carries two requirements — capability and context:

| Tier            | Agent        | Requirement                                                                                                    |
| :-------------- | :----------- | :------------------------------------------------------------------------------------------------------------- |
| `design`        | Architect    | Bounded working set, highest inference quality; output is small.                                               |
| `review`        | Reviewer     | Bounded diff; lowest hallucination rate, because an invented finding costs more than a missed subtle one.      |
| `orchestration` | Orchestrator | Unbounded: the whole session, every delegation and every result. Long context without a per-context surcharge. |
| `coding`        | Developer    | Highest token volume; context grows long, so prefer long context and optimise cost per successful task.        |
| `research`      | Researcher   | Unbounded input; long context without a surcharge, and low confabulation.                                      |
| `verification`  | Verifier     | Bounded by tool output; factuality over index.                                                                 |
| `writing`       | DocWriter    | Output price dominates.                                                                                        |
| `mechanical`    | GitManager   | Exact strings — branch names, paths, pull-request fields. Thinking buys nothing; disable it.                   |

The context axis exists because of the 272K cliff: above 272K input tokens a
request bills 2x input and 1.5x output for the whole prompt, and a capped model
compacts earlier, dropping the history those roles exist to keep. Map
`orchestration` and `research` to a long-context model with no per-context
surcharge, and set `limit.input` below the cliff for bounded tiers on a model
that has one.

## Release model

The version is derived from the commit's gitmoji (see `AGENTS.md`), the release
notes and GitHub release are generated from the same commits, and the version
lives in the tag: `v<version>`. No file carries it, and the `version` field in
`package.json` is not the source of truth — do not bump it by hand.

| Branch                          | Role                          | Version                    | How                                                               |
| :------------------------------ | :---------------------------- | :------------------------- | :---------------------------------------------------------------- |
| `main`                          | Released code only.           | `1.2.0`                    | push — `publish-new-version.yml` (`publisher`)                    |
| `rc`                            | Integration branch.           | `1.2.0-rc.1`               | push — `publish-new-version.yml` (`publisher`)                    |
| `feat/**`, `bug/**`, `chore/**` | Topic branches cut from `rc`. | `1.2.0-preview-<branch>.1` | manual dispatch — `publish-topic-preview.yml` (`publisher-topic`) |

Promotion is a merge of `rc` into `main`, and `rc` must contain `main` first, so
drift is settled in the promotion pull request. Pushing to a topic branch does
nothing; its preview is published only on demand from the Actions tab — a manual
dispatch of `publish-topic-preview.yml` (the `publisher-topic` environment). The
`main` and `rc` releases run through the push-only `publish-new-version.yml`
(the `publisher` environment).

Tags are lightweight and unsigned by design, and a release run commits nothing:
there is no `@semantic-release/git`, no release commit and no `CHANGELOG` file.
Two corrections follow from that:

- A `prepare`-stage commit **is** inside the release tag, because
  semantic-release re-reads HEAD between prepare plugins. Adding a build-tool
  commit does not keep it out of the version it produced.
- `@semantic-release/git` produces commits GitHub cannot verify; an API-side
  commit must pass no author or committer, or the signature is lost. That is why
  this repository uses neither.

The release App installation needs `Contents: write`; `Workflows: write` is
required only when `.github/workflows/**` enters a commit set. Adopting a cadre
release in a consumer repository means bumping the pinned tag in the template or
in that repository.

## Anti-patterns

- Granting `edit` or `shell` to a read-only role to save one round trip.
- Using a `github_*` wildcard instead of enumerating MCP tools.
- Omitting the orchestrator's `subagent` list, or using `*`, and auditing its own
  tool rules instead of the reachable set.
- Putting a provider or model ID, or a `#variant`, in `agents/*.md`.
- Adding `@semantic-release/git`, a release commit, or a hand-bumped manifest.
- Treating shell deny rules as the security boundary for a shell holder.
- Pointing `orchestration` or `research` at a capped or surcharged model.
- Delegating to the built-in `explore` agent, which holds `shell`.

## Contributing

Contributions are welcome! See our [Contribution Guidelines](https://github.com/lengors-labs/.github/blob/main/CONTRIBUTING.md)
for the commit and pull-request conventions enforced here, also documented in
[`AGENTS.md`](./AGENTS.md).

## License

This project is licensed under [The Unlicense](./LICENSE), which places it in
the public domain.
