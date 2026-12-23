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
