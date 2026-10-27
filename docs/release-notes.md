# Chx MindMap 1.0.3

This release addresses the blocking automated review findings from 1.0.2.

- Render sanitized mini-map and rich-text content as DOM fragments, avoiding a second HTML string parse.
- Move static cursor and copy-field styling into CSS classes.
- Replace obsolete dependency scheduling and global-discovery fallbacks with native modern-runtime implementations. Release bundles reject dynamic scripts and string-based code execution.
- Provide complete English installation and usage documentation, with the original Chinese guide retained separately.
- Add source linting and bundle-policy checks to CI, and publish the three Obsidian installation files with GitHub build-provenance attestations.

Validation: 89 Node tests, 26 browser groups, TypeScript, source linting (0 errors; 766 advisory warnings), build and release checks passed locally.

The plugin is free; optional external AI providers may charge separately. This update does not change the existing notes or other installed plugins. Community installation availability depends on the directory's review result. Advisory findings, including the existing Quill advisory, remain documented in `docs/dependency-security.md` and `docs/review-remediation.md`.

Native Obsidian validation of the renamed public build and real external AI requests remain outside this release's verified coverage; prior native evidence belongs to the private 1.0.1 build.
