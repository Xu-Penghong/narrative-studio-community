# Narrative Studio · 叙事工坊

**From a story seed to a novel with a living world, meaningful choices, and a manuscript the author can revise.**

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE) [![Checks](https://github.com/Xu-Penghong/narrative-studio-community/actions/workflows/ci.yml/badge.svg)](https://github.com/Xu-Penghong/narrative-studio-community/actions/workflows/ci.yml)

[简体中文](README.zh-CN.md) · [Quick start](#quick-start) · [Project history](#project-history) · [Contributing](CONTRIBUTING.md)

Narrative Studio is a local-first creative workbench for AI-assisted long-form fiction. Its aim is not merely to generate fluent paragraphs, but to help authors develop stories that actually move forward, while keeping their worlds, characters and decisions editable.

## Why we are building it

A model can invent a promising premise and even a convincing outline, yet a novel may still stall: conflict resolves too easily, decisions have no cost, characters lose their agency, and later chapters forget what happened earlier. We want to explore a different approach: let events and characters' choices change the story world, then use the evolving state to support the next scene.

The author remains in control. Proposed content is reviewed before it is adopted into the formal narrative, and the manuscript remains an editable artifact rather than a black-box generation result.

## What is in the workbench

- **Project workspace:** create and switch story projects, manage editable narrative assets and versions.
- **Structured novel engine:** organize setting, characters, planning, chapter candidates and story-state workflows.
- **Experimental story progression:** event-driven and choice-based mechanisms for tracking causes, consequences and open narrative threads.
- **Output and review:** timeline and export interfaces, with reviewable candidates and manuscript workflows.

```text
Story seed
    ↓
World rules · characters · narrative threads
    ↓
Proposed events and scenes → author review
    ↓                           │
Accepted story state ←───────────┘
    ↓
Chapter drafts → editable manuscript
```

This diagram describes the design direction, not a claim that every step already works autonomously or produces publication-ready writing.

## Project history

Narrative Studio began as a long-running personal exploration of how AI could assist in creating complete novels from a small story seed. The community repository is a clean source release of that work, not a new project invented in December.

| Period | Milestone |
| --- | --- |
| Earlier prototypes | Explored structured narrative engines: world rules, character relationships, layered planning, snapshots and ongoing plot threads. |
| October 2026 | Established a local workbench baseline and isolated tests; added project isolation, persistent workspace conversations, structured novel planning and chapter review. |
| December 2026 | Revisited the core storytelling bottleneck. The direction shifted from relying primarily on a fixed outline toward experiments with events, competing character goals, consequences and evolving story state. |
| December 22, 2026 | Prepared the independent MIT-licensed community edition, with a clean source snapshot, documentation, local demo and automated checks. |

The original private development history, saved stories, runtime data and credentials are deliberately excluded. The [novel engine design note](docs/NOVEL_ENGINE.md) describes the earlier design lineage.

## Quick start

Requirements: **Node.js 24+** and **Python 3.10+** (for structured novel-engine operations).

```sh
git clone https://github.com/Xu-Penghong/narrative-studio-community.git
cd narrative-studio-community
npm start
```

Open [http://127.0.0.1:4173/welcome.html](http://127.0.0.1:4173/welcome.html).

Try the clearly labeled local demo with an invented story seed, for example: *A train station is about to close for good. Its last employee discovers that someone is still waiting for a train that no longer runs.* No provider configuration is required for the demo.

For real generation, configure a compatible provider in the model settings or copy `.env.example` to `.env` locally and set your own credentials. Requests go to your selected provider and may incur costs; understand its policies before submitting sensitive material.

## Development roadmap

The next research questions are more important than adding another large feature list:

- Can competing goals and consequential decisions sustain a story beyond the first conflict?
- Can the engine track what a character knows, what has changed, and which narrative threads remain unresolved?
- Can authors compare candidate scenes and preserve accepted story state without losing creative freedom?
- Can a long-form manuscript maintain continuity and literary quality across chapters?

These are development goals, not guarantees. The current version remains an experimental development preview. Real provider compatibility, sustained literary quality and finished audiovisual production are not yet established.

## Tests and contributing

```sh
npm test
```

The standard test wrapper uses isolated temporary copies and locally simulated model services. Passing tests verify software behavior, not literary quality. Do not run legacy integration scripts against an active workspace.

Ideas, reproducible bug reports and focused contributions are welcome. Please use invented story seeds rather than private manuscripts or credentials. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

The project-owned source is licensed under the [MIT License](LICENSE). Third-party components retain their applicable licenses.
