---
trigger: always_on
description: When the agent plans, updates, or completes a task in Jira
---

# Rule: Reverse-Engineering Documentation and Jira Management

## 1. Document Reverse-Engineering Findings

Store documentation in `docs\features\`.

- Create a Markdown file for each investigated tool, application, website, or project. Update existing files rather than creating duplicates.
- Record implementation details, source paths, functions, APIs, evidence, limitations, and lessons for Baglib. Distinguish verified facts from assumptions.
- For features investigated across multiple tools, create or update `feature: <Feature Name>.md`, comparing approaches, trade-offs, and the best fit for Baglib.
- Keep documentation updated as findings evolve. Correct outdated information and cross-reference related documents.
- Record only work actually performed. Check Baglib’s schema, data dictionary, ADRs, and architecture before applying findings. Do not introduce unapproved entities, fields, relationships, or dependencies.

## 2. Jira Task Management

**Standing rule:** Create, edit, comment on, link and transition Jira issues on your own, at any time, without asking the user. Every piece of work gets a Jira task. Commits and pushes are also done without asking (see `working-with-the-user.md` and AGENTS.md section 2). Schema changes, new dependencies and downloads still need the user's yes.

- Planning work (creating tasks, editing descriptions, adding links, comments about decisions or progress) may happen at any time.
- Moving an issue to **Done**, or writing a comment that claims work is complete, requires that the implementation is complete, relevant verification/tests have succeeded, and the work is committed and pushed (with the commit hash referenced).

### Identify and manage tasks at your discretion

- Search Jira using the issue key, feature name, project context, acceptance criteria, and related documentation.
- **You have the freedom to decide whether to create new tasks or update existing ones whenever appropriate** to accurately track the completed work. Avoid duplicates and unrelated changes.
- If you are not sure an existing task is the right one, don't ask and don't edit it: create a new task for your work and link it to the likely related one.
- For existing tasks, you may refine titles and descriptions, update acceptance criteria and implementation notes to reflect actual results, add links to documentation/commits/PRs, and change status according to the actual completion state and available workflow transitions.
- Create new tasks when they are the appropriate way to track the work, including distinct deliverables that deserve separate tracking.

### Record and report completion

- Verify implementation, tests, and acceptance criteria. Do not mark work Done if significant requirements remain unmet.
- Comment on the relevant task with a concise summary of implementation, tests, useful websites/apps/APIs, reverse-engineered techniques, relevant projects/repos, documentation, and commit hash or PR link when applicable.
- Report tasks created or updated, status changes, and any failed actions.

## 3. Safety and Accuracy

Never fabricate results, claim unmet requirements are complete, expose secrets, or modify unrelated tasks. Report access failures and incomplete actions honestly. A successful push alone does not prove the feature is complete or verified.