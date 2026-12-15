import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("draft-issue resolves the issue template by GitHub precedence", async () => {
  const skill = await readFile("skills/draft-issue/SKILL.md", "utf8");
  for (const requirement of [
    "The working repository's `.github/ISSUE_TEMPLATE/` first",
    "the organization's `.github` repository",
    "ISSUE_TEMPLATE/` at the repository root",
    "`.github/ISSUE_TEMPLATE/`",
    "a minimal default structure (title and description)",
  ])
    assert.ok(skill.includes(requirement), requirement);
});

test("draft-issue decides the shape before creating anything", async () => {
  const skill = await readFile("skills/draft-issue/SKILL.md", "utf8");
  for (const requirement of [
    "Search existing open issues, discussions, and pull requests",
    "draft it as a sub-issue",
    "`Part of #<n>`",
    "propose a split and draft each part",
    "one new standalone issue",
    "the user's decision wins",
  ])
    assert.ok(skill.includes(requirement), requirement);
});

test("draft-issue handles automation without blocking", async () => {
  const skill = await readFile("skills/draft-issue/SKILL.md", "utf8");
  for (const requirement of [
    "detect configured automation that owns issue fields",
    "re-fetch the issue once after a short bounded delay",
    "Never loop or block indefinitely",
    "set the fields explicitly and say so",
  ])
    assert.ok(skill.includes(requirement), requirement);
});

test("draft-issue uses the latest open milestone and never infers an assignee", async () => {
  const skill = await readFile("skills/draft-issue/SKILL.md", "utf8");
  for (const requirement of [
    "the latest open milestone by default",
    "No assignee",
    "never inferred",
  ])
    assert.ok(skill.includes(requirement), requirement);
});

test("draft-issue uses the native sub-issue path and keeps the body fallback", async () => {
  const skill = await readFile("skills/draft-issue/SKILL.md", "utf8");
  for (const requirement of [
    "`parent_issue_number`",
    "`sub_issue_write`",
    "`method: add`",
    "`remove` detaches it",
    "`replace_parent` moves it",
    "numeric database id",
    "not its issue number",
    "fall back to the",
    "`Part of #<n>` body reference",
  ])
    assert.ok(skill.includes(requirement), requirement);
  for (const stale of [
    "cannot create or remove them",
    "no add/remove sub-issue",
    "native parent can only be set at creation",
  ])
    assert.ok(!skill.includes(stale), stale);
});
