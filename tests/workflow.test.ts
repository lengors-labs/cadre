import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("issue workflow uses local Git for commits and publishing", async () => {
  const workflow = await readFile("skills/issue-workflow/SKILL.md", "utf8");
  for (const requirement of [
    "local Git for commits and pushes",
    "Verify the configured author and committer identity before each commit",
    "Do not assume a\n  commit is signed",
    "git push --set-upstream",
  ])
    assert.ok(workflow.includes(requirement), requirement);
  assert.ok(!workflow.includes("MCP-only publishing path"));
});

test("issue-body updates restrict non-conditional writes to additive checkboxes", async () => {
  const workflow = await readFile("skills/issue-workflow/SKILL.md", "utf8");
  for (const requirement of [
    "Prefer an atomic conditional update",
    "without confirmation only for additive checklist updates",
    "never uncheck or alter tasks",
    "derive the targeted checkbox changes from that fresh body",
    "preserving every other byte",
    "verify both the targeted changes and that\nthe untouched remainder matches",
    "a concurrent edit between the final read and the write\ncan be lost",
    "stop and report the proposed edit for\nany other issue-body change",
    "apply it only after the user approves that specific edit",
  ])
    assert.ok(workflow.includes(requirement), requirement);
  assert.ok(!workflow.includes("even with confirmation"));
});

test("merge is explicit-instruction only and pinned to the reviewed head", async () => {
  const workflow = await readFile("skills/issue-workflow/SKILL.md", "utf8");
  for (const requirement of [
    "Do not merge by default",
    "explicitly requests that\n  specific merge in the current session",
    "Set `expectedHeadSha`",
    "if the head has advanced, stop and\n  re-verify",
    "never treat auto-merge as a substitute",
  ])
    assert.ok(workflow.includes(requirement), requirement);
  assert.ok(!workflow.includes("Do not merge the PR"));
});

test("issue workflow prepares the workspace with the OpenCode worktree tools", async () => {
  const workflow = await readFile("skills/issue-workflow/SKILL.md", "utf8");
  for (const requirement of [
    "opencode.worktree_create",
    "opencode.session_move",
    "detached at the base tip",
    "git switch -c",
    "agent-<owner>-<repo>-<issue>-<suffix>",
    "identifies agent-prepared workspaces",
    "Verify the returned directory",
    "Move the session back to the previous directory",
    "may override the name format",
  ])
    assert.ok(workflow.includes(requirement), requirement);
  assert.ok(!workflow.includes("cadre_worktree_bind"));
  assert.ok(!workflow.includes("cadre.agentWorktreeDir"));
  assert.ok(!workflow.includes("<owner>-<repo>-agent-<issue>-<suffix>"));
});

test("workspace preparation is owned by the orchestrator and never delegated", async () => {
  const workflow = await readFile("skills/issue-workflow/SKILL.md", "utf8");
  for (const requirement of [
    "Workspace preparation belongs to the orchestrator",
    "which performs it itself",
    "Never delegate workspace preparation or",
    "session movement to any worker; branch creation is not a delegable",
    "preparation task: the implementing Developer creates the issue branch as its",
    "first act in step 4.",
    "Developer creates the issue branch there as its first act in the",
  ])
    assert.ok(workflow.includes(requirement), requirement);
});

test("the pickup-update step sets In progress and unions the assignees", async () => {
  const workflow = await readFile("skills/issue-workflow/SKILL.md", "utf8");
  for (const requirement of [
    "## 3. Update the picked-up issue",
    "Requires: repository-host read/write access and a GitHub identity capability to\nresolve the acting account, exposed by the repository's GitHub MCP server and\npermitted for the publishing role",
    "The pickup update belongs to the publishing role, which performs it itself.\n  The orchestrator performs no remote writes and delegates this step to that\n  role rather than performing it",
    "After the isolated workspace is prepared, update the picked-up issue's metadata\n  before implementation begins",
    'Set the planning status to "In progress" through the issue-status update\n  capability. Setting status is metadata, not a closure: the issue stays open',
    "Resolve the acting account through the identity capability",
    "issue-update operation replaces the assignee set rather than appending to it",
    "read the current assignees first and write the union of the existing set\n  and the acting account, keeping every assignee already there",
    "Skip the write\n  when the acting account is already among the assignees",
    "After writing, re-read and verify the planning status and the full assignee\n  set: every pre-existing assignee is still present and the acting account is\n  included",
    "Report the result and any mismatch rather than rewriting blindly",
    "repository-host write access to update the picked-up\n  issue's planning status and assignees, update issue task lists, and open/update\n  the PR",
    "issue's planning status and assignees or why the pickup update was skipped",
    "## 4. Implement",
    "## 5. Verify",
    "## 6. Commit and push",
    "## 7. Open the pull request",
  ])
    assert.ok(workflow.includes(requirement), requirement);
  assert.ok(!workflow.includes("## 3. Implement"));
  assert.ok(!workflow.includes("## 4. Verify"));
  assert.ok(!workflow.includes("## 5. Commit and push"));
  assert.ok(!workflow.includes("## 6. Open the pull request"));
  assert.ok(!workflow.includes("## 7. Trigger a dispatch release"));
  assert.ok(!workflow.includes("## 8. Report the outcome"));
});

test("the dispatch-trigger step is gated and points at the post-split dispatch owner", async () => {
  const workflow = await readFile("skills/issue-workflow/SKILL.md", "utf8");
  for (const requirement of [
    "## 8. Trigger a dispatch release",
    "Requires: repository-host read/write access and a GitHub Actions dispatch\ncapability — the workflow-dispatch trigger",
    "permitted for the publishing role",
    "a GitHub Actions dispatch capability to\n  trigger a preview/release dispatch when appropriate",
    "trigger a preview/release dispatch only when\n  appropriate",
    "When it is ambiguous whether a dispatch is wanted, ask rather\n  than guess",
    "Dispatch on the validated topic branch against the workflow that owns\n  `workflow_dispatch`",
    "the topic-preview workflow,\n  `publish-topic-preview.yml`, not the push-only release workflow",
    "Only topic\n  branches are meaningful: `feat/`, `bug/`, and `chore/`",
    "`main` and `rc`\n  release on push",
    "Confirm the dispatched run started",
    "report the\n  blocker rather than silently skipping the dispatch",
    "## 9. Report the outcome",
    "dispatch status or why no dispatch was triggered",
  ])
    assert.ok(workflow.includes(requirement), requirement);
  assert.ok(!workflow.includes("## 8. Report the outcome"));
  assert.ok(!workflow.includes("and repository-host write access"));
});

test("opencode.jsonc carries the plugin declaration and no worktree directory", async () => {
  const config = await readFile("opencode.jsonc", "utf8");
  assert.ok(config.includes('"plugins"'), "plugin declaration present");
  assert.ok(!config.includes("worktree.directory"), "no worktree.directory");
});

test("the publish workflow is push-only and keeps the validate gate", async () => {
  const workflow = await readFile(
    ".github/workflows/publish-new-version.yml",
    "utf8",
  );
  for (const requirement of [
    "push:\n    branches:\n      - main\n      - rc",
    "needs: validate",
    "environment: publisher",
  ])
    assert.ok(workflow.includes(requirement), requirement);
  for (const removed of [
    "workflow_dispatch",
    "startsWith(github.ref_name",
    "GIT_AUTHOR_NAME",
    "GIT_AUTHOR_EMAIL",
    "GIT_COMMITTER_NAME",
    "GIT_COMMITTER_EMAIL",
    "app-identity",
    "resolve-app-identity",
  ])
    assert.ok(!workflow.includes(removed), removed);
});

test("the publish workflow scrubs the App token from the checkout", async () => {
  const workflow = await readFile(
    ".github/workflows/publish-new-version.yml",
    "utf8",
  );
  for (const requirement of [
    "id: checkout",
    "Remove the token from the checkout",
    "if: always() && steps.checkout.outcome == 'success'",
    "TOKEN: ${{ steps.app-token.outputs.token }}",
    "run: bash .github/scripts/remove-checkout-token.sh",
  ])
    assert.ok(workflow.includes(requirement), requirement);
  const script = await readFile(
    ".github/scripts/remove-checkout-token.sh",
    "utf8",
  );
  for (const requirement of [
    "set -euo pipefail",
    "x-access-token:${TOKEN}@",
    "git remote set-url origin",
    "FETCH_HEAD",
    "The App token is still present in the checkout",
  ])
    assert.ok(script.includes(requirement), requirement);
});

test("the topic preview workflow is dispatch-only and guarded to topic branches", async () => {
  const workflow = await readFile(
    ".github/workflows/publish-topic-preview.yml",
    "utf8",
  );
  for (const requirement of [
    "workflow_dispatch:",
    "github.event_name != 'workflow_dispatch' ||",
    "startsWith(github.ref_name, 'feat/') ||",
    "startsWith(github.ref_name, 'bug/') ||",
    "startsWith(github.ref_name, 'chore/')",
    "environment: publisher-topic",
    "needs: validate",
    "uses: ./.github/workflows/validate.yml",
  ])
    assert.ok(workflow.includes(requirement), requirement);
  for (const removed of [
    "push:",
    "GIT_AUTHOR_NAME",
    "GIT_AUTHOR_EMAIL",
    "GIT_COMMITTER_NAME",
    "GIT_COMMITTER_EMAIL",
    "app-identity",
    "resolve-app-identity",
  ])
    assert.ok(!workflow.includes(removed), removed);
});

test("the topic preview workflow mirrors the hardened publish wiring", async () => {
  const workflow = await readFile(
    ".github/workflows/publish-topic-preview.yml",
    "utf8",
  );
  for (const requirement of [
    "actions/create-github-app-token@v1",
    "secrets.GH_APP_ID",
    "secrets.GH_PRIVATE_KEY",
    "id: checkout",
    "persist-credentials: false",
    "cycjimmy/semantic-release-action@v4",
    "semantic-release-gitmoji",
    "GITHUB_TOKEN: ${{ steps.app-token.outputs.token }}",
    "Remove the token from the checkout",
    "if: always() && steps.checkout.outcome == 'success'",
    "TOKEN: ${{ steps.app-token.outputs.token }}",
    "run: bash .github/scripts/remove-checkout-token.sh",
  ])
    assert.ok(workflow.includes(requirement), requirement);
});

test("the rc-merge workflow fires only on merged pull requests into rc", async () => {
  const workflow = await readFile(
    ".github/workflows/close-issues-on-rc-merge.yml",
    "utf8",
  );
  for (const requirement of [
    "pull_request:",
    "types:",
    "- closed",
    "branches:",
    "- rc",
    "github.event.pull_request.merged == true",
    "issues: write",
    "pull-requests: read",
  ])
    assert.ok(workflow.includes(requirement), requirement);
  assert.ok(
    !workflow.includes("pull_request_target"),
    "no pull_request_target",
  );
});

test("the rc-merge workflow closes sidebar-linked issues through GraphQL", async () => {
  const workflow = await readFile(
    ".github/workflows/close-issues-on-rc-merge.yml",
    "utf8",
  );
  for (const requirement of [
    "actions/github-script@v7",
    "closingIssuesReferences",
    "userLinkedOnly: true",
    "github.graphql",
    "github.rest.issues.update",
    'state: "closed"',
    'state_reason: "completed"',
    'issue.state !== "OPEN"',
    "nameWithOwner",
  ])
    assert.ok(workflow.includes(requirement), requirement);
});

test("the rc-merge workflow documents the rc auto-close gap and the CI-vs-agent boundary", async () => {
  const workflow = await readFile(
    ".github/workflows/close-issues-on-rc-merge.yml",
    "utf8",
  );
  for (const requirement of [
    "auto-closes",
    "DEFAULT branch",
    "not the default branch",
    "CI automation, not agent activity",
    "binds the AGENTS",
    "do not contradict",
  ])
    assert.ok(workflow.includes(requirement), requirement);
});
