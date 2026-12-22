# Novel engine / 小说引擎

The current application uses a lightweight local processing layer for structured narrative assets. Node.js handles the workspace and model-provider configuration; the Python worker receives structured requests and produces structured results. The application separates proposed content from accepted story state.

## Design provenance

The structured model grew out of an earlier narrative-engine prototype. Adapted concepts include world rules and conflicts; character motives and relationships; layered outlines; world, chapter and character snapshots; and stable identifiers for open narrative threads. This workbench does not bundle the previous runtime or its personal state. Its Python worker uses the standard library and this project's own evidence module; no external LangGraph runtime is bundled.

The community edition is intentionally source-only and excludes stored stories, private reports, credentials, and original development history. See [the project history](../README.md#project-history) for the milestones and [LICENSE](../LICENSE) for project-owned code. Preserve any required third-party attribution and verify applicable licenses before adding external code or assets.

The implementation is experimental: automated workflow checks cannot establish sustained literary quality or guarantee satisfactory long-form generation.
