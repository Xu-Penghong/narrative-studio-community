# Narrative Studio · 叙事工坊

Local-first creative workbench for developing a story seed into editable narrative assets, chapters and a manuscript. The project is under active development.

叙事工坊是一款本地运行的创作工作台。从故事种子开始，组织设定、人物、事件、章节和可编辑的创作资产。正在持续开发，真实长篇写作质量仍需验证。

## Quick start / 快速开始

Requirements: Node.js 24+ and Python 3.10+ (for structured novel-engine operations).

```sh
npm start
```

Open http://127.0.0.1:4173/welcome.html in your browser. Start with an invented story seed. No provider configuration is required to explore the explicitly labeled local demo. For real generation, configure a compatible provider in the model settings or copy `.env.example` to `.env` locally and set your own credentials. Model calls may incur costs and are sent to your selected provider. Do not submit sensitive data unless you have permission and understand the provider's policies.

## Current development scope / 当前范围

- Local creative workspace with editable assets, versions, and project switching.
- Structured novel planning, candidate review, chapter writing and story-state workflows, with experimental event-driven and choice-based writing mechanisms.
- Timeline and export interfaces. Real provider compatibility, sustained long-form narrative quality, and finished audiovisual production are not yet guaranteed.

The local demo and automated verification are not proof of literary quality or production readiness. Review generated content before adoption.

## Tests / 测试

```sh
npm test
```

The standard wrapper uses an isolated temporary copy and locally simulated model services. It omits private project data and provider credentials. Do not run legacy integration scripts directly against an active workspace. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License / 许可证

The project-owned source code is proposed for distribution under the standard MIT License; see [LICENSE](LICENSE). Third-party components retain their own applicable licenses. This candidate does not include personal manuscripts, runtime data, private experimental reports, or original development history.

This is a development preview; feedback and reproducible bug reports are welcome once a public release has been approved.
