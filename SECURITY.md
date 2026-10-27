# Security policy

Chx MindMap is an early public trial. Security fixes will target the latest published release; there is no supported backport schedule yet. The initial public trial release is 1.0.2. See [validation](docs/validation.md) for the actual test scope and [privacy](PRIVACY.md) for data flows.

## Reporting a vulnerability

If GitHub private vulnerability reporting is enabled for this repository, use **Security → Report a vulnerability** on [the repository security page](https://github.com/chxcode/obsidian-chx-mindmap/security). That option is available only when the repository owner has enabled it; this document does not claim that it is enabled.

If the private option is unavailable, open an [issue](https://github.com/chxcode/obsidian-chx-mindmap/issues) with only minimal metadata: the affected version, operating system, general affected area, and a request for a private reporting channel. Do not publish exploit details, a working proof of concept, private notes, vault paths, credentials, API keys, or unredacted logs. Wait for a private channel before sharing sensitive reproduction material.

A useful private report includes the affected version, expected and actual behavior, reproduction steps using synthetic data, and the suspected impact. Do not test against other people's vaults or services. The maintainer will review reports as availability allows; no response-time guarantee is currently offered.

## Scope and limits

Imported content is bounded and filtered before rendering, external changes produce conflict copies, and AI requests require an explicit generation action. These controls do not establish that every file format, dependency or application lifecycle is free of vulnerabilities. Keep important maps backed up and use the latest fixed release when one is available.

The current dependency audit has two low-severity package entries for one Quill advisory, with no moderate, high or critical entries reported in that scan. This is not a claim of zero vulnerabilities; see [dependency security review](docs/dependency-security.md).

This project is independent of Obsidian, SimpleMindMap, and other projects named MindWeave, including the plugin by blktree. Reports about their products should go to their respective maintainers. Please do not send Chx MindMap API keys or private notes to any public issue tracker.
