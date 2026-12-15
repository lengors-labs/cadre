---
name: draft-issue
description: |
  End-to-end workflow for drafting a GitHub issue from a raw request: identify
  the repository and conventions, classify the request, resolve the issue
  template, decide the shape, investigate, work out the metadata, present the
  draft, create it on confirmation, handle automation, and report the outcome.
  Use when asked to "draft an issue", "create an issue", "file a bug", or "turn
  this into an issue".
argument-hint: "[request description] [repository]"
disable-model-invocation: false
---

# Draft-issue workflow

Use this workflow when asked to turn a raw request (feature idea, bug report,
maintenance task) into a well-formed GitHub issue. It is the first half of the
issue-to-PR pipeline: `issue-workflow` takes an open issue to a PR; this skill
takes a request to an open issue. It is caller-independent: a human or an
automated caller may provide context, but neither is required. Supplied
repository, request, or issue details are shortcuts to validate and reuse, not
reasons to skip safety checks. The working repository's `AGENTS.md` takes
precedence over every fallback below.

## Inputs and capabilities

- The request may identify the repository, the request to draft, and any desired
  metadata. Use what is supplied; discover missing context only when it is
  unambiguous.
- Follow the repository's `AGENTS.md` for issue conventions; use the fallbacks
  below only where it gives no applicable guidance.
- Use GitHub MCP for issue, discussion, and PR operations and for reading
  templates and automation configuration. The workflow needs repository-host read
  access to identify/read issues, discussions, PRs, templates, and automation;
  codebase read/search access to investigate; and repository-host write access to
  create the issue and update its fields.
- If a required capability is unavailable, stop at that step and explain the
  blocker. Do not silently substitute a different credential or creation path.

## 1. Identify the repository and conventions

Requires: repository-host read access and enough repository context to identify
one repository.

- Use an explicitly supplied repository. Otherwise identify it from the current
  codebase or repository context. If there is no repository or multiple plausible
  repositories, ask the user.
- Read `AGENTS.md` for issue conventions (template location, label scheme,
  milestone scheme, priority/effort scheme, project, and any issue-specific
  rules). Use them where they apply; they take precedence over the fallbacks
  below.

## 2. Classify the request

Requires: repository-host read access.

- Classify the request into one of the available template forms (today: Bug
  report, Create task, Feature request, or whatever the resolved templates
  define).
- Ask before proceeding only when the request is materially ambiguous.

## 3. Resolve the issue template

Requires: repository-host read access.

Mirror GitHub's precedence:
- The working repository's `.github/ISSUE_TEMPLATE/` first.
- Otherwise the organization's `.github` repository, checking both
  `ISSUE_TEMPLATE/` at the repository root (the strict GitHub org-level location)
  and `.github/ISSUE_TEMPLATE/` (the layout `lengors-labs/.github` actually uses).
- Otherwise a minimal default structure (title and description), with a note that
  no template was found.

Honor the resolved `config.yml`: adopt each form's frontmatter defaults (type,
labels), and when `blank_issues_enabled: false`, do not create a template-less
issue — suggest the matching `contact_links` destination (e.g. the org discussions
category) instead.

## 4. Decide the shape

Requires: repository-host read access.

- Search existing open issues, discussions, and pull requests (the template
  preamble asks for exactly this) for overlap.
- Separately, search for open umbrella issues (epics, release or milestone
  trackers): this check is mandatory and independent of the overlap search.
  When a related issue is found, check its parent too, since repositories
  often apply a consistent parent convention.
- The request is a concrete part of an existing open issue, or belongs under an
  open umbrella → draft it as a sub-issue (native GitHub sub-issue where enabled, otherwise a `Part of #<n>` reference plus link).
- It bundles independently deliverable concerns → propose a split and draft each part.
- No overlap and no umbrella parent → one new standalone issue.
- Present the classification and its rationale before creating anything; the
  rationale must name every candidate parent considered and why it was
  accepted or rejected, so a missed umbrella becomes a recorded judgment
  rather than an omission; the user's decision wins.
- A new issue is created with its native parent through `issue_write`'s
  `parent_issue_number`, so the shape decision must precede creation; an
  existing issue can be attached to a parent afterwards through
  `sub_issue_write` (see the capability note below).

## 5. Preliminary investigation (default)

Requires: codebase read/search access.

- Identify the components, files, and documentation the issue likely touches.
- Note feasibility, risks, and open questions; state what a deeper investigation
  would require.
- Perform a full deep-dive only when asked.
- Include the findings in the issue body.

## 6. Work out the metadata

Requires: repository-host read access.

- Type and labels from the resolved form and the project's label scheme.
- Milestone: mirror the parent issue's milestone if step 4 established one;
  otherwise the latest open milestone by default unless `AGENTS.md` or the user
  specifies another. Leave unset and report it if the repository defines no
  milestones.
- Priority and effort per the project's scheme where defined; otherwise propose
  values for the user to confirm, or leave unset if the project has no such
  concept.
- No assignee — never inferred.
- Add the issue to the GitHub project the repository convention names; skip and
  report when none is defined.

## 7. Present the draft and create on confirmation

Requires: repository-host write access.

- Show the complete draft (title, body per the resolved template, all metadata).
- Create the issue when the user confirms, or immediately when the request
  explicitly asked to create it.

## 8. Handle automation without blocking

Requires: repository-host read/write access.

- Before creating, detect configured automation that owns issue fields
  (`.github/labeler.yml` / `labeler.yaml`, repository rulesets where the API
  allows inspection).
- Fields owned by detected automation are left for the automation; the rest are
  set at creation.
- After creation, re-fetch the issue once after a short bounded delay: record
  which fields the automation set, fill any field still unset that was not owned
  by automation, and report the provenance of each field.
- Never loop or block indefinitely; if the automation did not materialize within
  that one check, set the fields explicitly and say so.

## 9. Report the outcome

- Issue URL, template used and where it came from, shape and any parent links,
  metadata and their provenance (agent vs automation), and any fields left unset
  with the reason.

## Sub-issue capability note

The GitHub MCP surface reads sub-issue relationships (`issue_read` →
`get_sub_issues` / `get_parent`) and also writes them:

- Create a new issue with a native parent: `issue_write`'s `parent_issue_number`.
- Attach an existing issue under a parent: `sub_issue_write` with `method: add`;
  `remove` detaches it and `replace_parent` moves it to a new parent.
- `sub_issue_id` is the child's numeric database id returned by `issue_read`
  (`id`), not its issue number.
- When sub-issues are disabled or the tool is unavailable, fall back to the
  `Part of #<n>` body reference.
