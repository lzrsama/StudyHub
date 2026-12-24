# StudyHub Workspace Rules

All frontend pages, components, and UI updates in this repository (`StudyHub`) MUST follow one unified design system:

1. **Exclusive Design System (`studyhub-endfield-ui`)**:
   - Always use the `studyhub-endfield-ui` skill (Arknights: Endfield industrial minimalist aesthetic: `#f4f2ec` oat parchment / `#e6ede3` eye-care / `#1a1917` dark obsidian themes, fixed `#17181a` dark topbar, `#ffdb00` signal yellow paired with `#171819` dark ink).
   - **Do NOT** use `claude-editorial-ui` or any other UI style for StudyHub pages unless the user explicitly asks to override this rule.
2. **Preserve StudyHub Technical Invariants**:
   - Keep zero external CDN dependencies (100% offline-ready static HTML/CSS/JS, relative asset paths only).
   - Preserve all existing `localStorage` progress keys, `studyhub_theme_v1` + `LEGACY_THEME_KEYS`, and `SUBJECTS` / `MATERIALS` / `MATERIAL_TYPES` schemas.
   - Preserve `window.StudyHubSync` cloud sync, subpage `<a class="home-back" href="../index.html">` links, bottom `<script src="../shared/cloud-sync.js"></script>` tags, and existing interactive study engines (MathML, Canvas labs, audio TTS, quizzes, notes, and error books).
   - Never reference local skill directories, reference screenshots, or absolute Windows paths inside published pages.

## Multi-Agent Collaboration in Orca

All agents working in this repository through Orca must follow this division of labor. Read this file and the task's plan document before starting any task.

### Roles

- **Codex (GPT) — planning, visuals, review.** Plans new features/subjects (page structure, chapters, knowledge points, question types, data formats, acceptance checklist), generates images and visual assets into the subject folder's `assets/` directory, and does final read-only review against the plan. During planning, Codex writes only `docs/plans/<task>.md` and assets, not feature code.
- **Antigravity (Gemini) — implementation.** Implements strictly according to `docs/plans/<task>.md` without changing page structure, data formats, or visual design. Reuses existing subject pages' styles and components, uses assets already placed in `assets/`, and self-checks against the plan's acceptance checklist before reporting.

### Handoff rules

- Handoff happens through git commits, not chat transcripts. Plans and assets must be committed so the implementing agent reads them from the repository.
- One task = one worktree = one branch. Branch names: `codex-plan-<task>`, `agy-build-<task>`, `codex-review-<task>`.
- The implementation worktree must branch from a main branch that already contains the plan document.
- Agents never merge into the main branch or push to the remote. Summarize changes and wait for the repository owner's confirmation.

### File ownership

- Shared files (home page, shared styles/scripts, `shared/` directory) may be modified by only one agent at a time.
- During planning, only list the shared-file changes needed; do not edit shared files directly.
- Each subject folder (e.g. `gaoshu/`, `xigai/`, `clang/`) is owned by the agent assigned to that subject's task.

### General

- Never commit secrets, tokens, or `.env` files.
- Do not introduce new frameworks or build tools unless the plan explicitly requires it.
- After finishing, report which files changed, why, and how the result was verified.
- If the plan is ambiguous, stop and ask instead of making design decisions.
