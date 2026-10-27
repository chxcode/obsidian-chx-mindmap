# Community review remediation

Recorded on 2026-10-27 for the automated Obsidian community review of **1.0.2**. The reported review status was **Failed**. This source revision contains the **1.0.3** remediation. Check [GitHub Releases](https://github.com/chxcode/obsidian-chx-mindmap/releases) for publication and the [community listing](https://community.obsidian.md/plugins/chx-mindmap) for the current review state. This record does not claim that the plugin has passed community review or is available for in-app installation.

The report concerns code, dependencies, documentation and release practices. **It is not a copyright complaint from SimpleMindMap.** The review evidence available for this remediation contains no such complaint. The project's licensing and provenance remain documented separately in [provenance](provenance.md) and [third-party notices](../THIRD_PARTY_NOTICES.txt); an automated review result does not settle ownership or licensing questions.

## How to read the findings

| Level in the report | Meaning for this remediation |
| --- | --- |
| Error | A reported blocker that must be addressed and checked in a fresh community review. |
| Warning | A finding that needs investigation, a fix where appropriate, or an evidence-based explanation. It is not listed here as an additional blocking error. |
| Recommendation | A suggested improvement or review point. It should be assessed without representing it as a required error fix or an already completed change. |

Severity in a dependency audit is a separate classification. The Quill advisory's low severity does not change the community review's own error/warning levels, and a successful GitHub CI run does not replace a community review.

## Local verification status for 1.0.3

Using a local ESLint configuration with the official Obsidian plugin, the unmodified source from Git HEAD reproduced **five errors**: the three static-style findings and two `innerHTML` findings. After the source changes, the same check reported **zero errors and 766 warnings**. This is a paired local check, not a successful community re-review. Warnings remain visible and are not counted as errors or reported as resolved.

The bundled dependency paths are also fixed locally. Both builds now use reviewed JSZip source modules with native Promise and a local function-only scheduler. The duplicate JSZip inside DOCX is replaced by that same module; obsolete dynamic global/constructor probes use static modern-runtime equivalents. Dependency versions and source hashes are checked before transformations, and executable AST checks reject dynamic constructors, aliases, script creation and string timers. Seven new tests pass, including actual archive operations in a VM that forbids string-code generation.

## Blocking error categories reported for 1.0.2

| Category | Reported locations | Remediation and verification needed |
| --- | --- | --- |
| Static styles assigned in JavaScript | 3 | Source changes are complete locally. The same official-plugin ESLint check no longer reports these errors. UI regression checks and the fresh community result remain separate evidence. |
| `innerHTML` assignments | 2 | The flagged assignments have been replaced locally. The same ESLint check no longer reports these errors; preserve rich-text/formula behavior with targeted regression checks and confirm the fresh community result. |
| JSZip legacy script-element creation | A bundled dependency path | Legacy scheduling and dynamic constructors have been removed from both builds. Fresh bundle AST checks and seven dependency/format regression tests pass, including XMind/XLSX round trips, DOCX export and archive expansion limits. |

These are **three categories**, not a claim that the report contains exactly three individual source findings. The five source ESLint errors and the bundled dependency finding are checked separately; both now have local evidence; the official review remains a separate gate.

## Warnings reported for 1.0.2

| Area | Review response needed |
| --- | --- |
| README installation/usage content and English-language detection | The old README had an English introduction followed mainly by Chinese instructions. The main [README](../README.md) now contains complete English installation, usage, data handling, limitations and attribution sections. The full Chinese guide is retained as [README.zh-CN.md](../README.zh-CN.md). Whether the warning is cleared remains subject to a new review. |
| `any` and unsafe typing | Review the flagged boundaries; introduce narrower types where practical and validate untrusted data at runtime. Do not treat type assertions alone as runtime validation. |
| Control-character regular expressions | Inspect the intended filtering behavior and confirm the pattern is needed for that input. Preserve tests for rejected and accepted inputs. |
| Timers and lifecycle cleanup | Check registration, cancellation and resource cleanup when views or the plugin are closed. |
| `document.createElement`, `fetch` and `alert` | Review each call in context and use suitable Obsidian APIs where appropriate. A `fetch` match alone does not establish a remote upload; inspect the actual URL and data flow. Confirm that the README matches any network behavior. |
| CSS `!important` | Review whether each override is necessary and scoped to the plugin. |
| Quill dependency | Track the remaining upstream advisory and its reachable code paths. The recorded audit has two low-severity package entries for the same advisory, with no moderate, high or critical entries reported in that scan; it is not a clean audit or a zero-vulnerability claim. See [dependency security](dependency-security.md). |

## Recommendations reported for 1.0.2

- **Build attestations:** a tag-triggered release workflow using commit-pinned official GitHub Actions and `actions/attest` has been added. It will test, type-check, lint, build and check the release before attesting the three installed files. A workflow definition is not proof of a successful run or an existing attestation.
- **Extra release assets:** the new workflow uploads only `main.js`, `manifest.json` and `styles.css`, with required notices embedded in the installed JavaScript. Local delivery ZIPs are not uploaded as additional release assets. Existing 1.0.2 assets remain unchanged.
- **Vault enumeration:** inspect why vault files are listed and keep the behavior consistent with the note-picker feature and documented data access.
- **Clipboard access:** keep reads and writes tied to explicit editing or copy actions and disclose their scope.
- **Dynamic code paths:** trace the flagged application or dependency paths and review their necessity and input sources. A static match should prompt inspection rather than an unsupported claim of exploitation or safety.

## Verification and publication gate

The final 1.0.3 local run passed **89 Node tests, 26 browser groups, TypeScript, source linting, the build and release checks**. The final browser run reported zero console errors. The existing 82 Node tests and 23 browser checks describe **1.0.2** and must not automatically be credited to the follow-up candidate. The original native Obsidian smoke tests describe only the early private **1.0.1** build.

Publish a versioned release only with the maintainer's authorization, request or trigger a fresh community review through the current directory workflow, and record the actual returned status. Do not mark this record resolved merely because documentation changed or GitHub CI passed. See the [release guide](releasing.md) for the workflow.
