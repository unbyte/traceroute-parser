# Contributing to traceroute-parser

## Setup and checks

Use pnpm 11 and a Node.js version supported by the workspace. [Workspace manifest](./package.json)

```sh
pnpm install --frozen-lockfile
pnpm check
pnpm test
```

## Adding a capture

Add one measurement per file under `packages/traceroute-parser/test/fixtures/<format>/`. For an upstream capture, record its source and any edits. [Fixture sources](./packages/traceroute-parser/test/fixtures/SOURCES.md)

Run `pnpm vitest -u` and review the snapshot diff.
