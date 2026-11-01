# Noettic Labs

> Building intelligent tools that think with you.

## Overview

This is the core repository for Noettic Labs. Product direction and tech stack are being finalized — see the [engineering roadmap](#) for current priorities.

## Getting Started

### Prerequisites

- Node.js 20+
- Git

### Clone & Run Locally

```bash
git clone https://github.com/askchrislive/noettic-labs.git
cd noettic-labs
# Install dependencies (package manager TBD with tech stack)
# npm install
# npm run dev
```

> **Note:** Full setup instructions will be added once the tech stack is selected (tracked in NOE-5).

## Repository Structure

```
noettic-labs/
├── README.md          # This file
├── LICENSE            # MIT License
├── .gitignore         # Git ignore rules
├── .mcp.json          # Project-level MCP servers for Claude Code (REA)
└── .claude/skills/    # Claude Code skills (impeccable, reverse-engineer-anything)
```

## Claude Code: Reverse Engineer Anything (REA)

This repo registers [REA](https://github.com/morluto/rea) for Claude Code so
sessions opened here can inspect shipped apps, Electron/JavaScript bundles,
packages, and native binaries without source.

- **`.mcp.json`** launches the REA MCP server via `npx rea-agents@6.8.0 mcp`.
  Node.js 20+ and npm are the only hard requirements.
- **`.claude/skills/reverse-engineer-anything/`** is the matching workflow
  skill, vendored from the REA repo (MIT). See `VENDORED.md` there for the
  pinned version and how to update it.

Static JavaScript and Electron analysis works out of the box. Native binary
analysis needs an existing Ghidra, Hopper, IDA, or Kuna install on the machine
running the session; REA will tell you when one is missing. Approve the `rea`
server when Claude Code prompts for project MCP servers on first use.

## Contributing

1. Fork the repo or create a branch from `main`
2. Make your changes
3. Open a pull request — all PRs require at least one review before merging
4. Ensure CI passes before requesting review

## Branch Strategy

- `main` — production-ready, protected (requires PR + review)
- Feature branches: `feat/your-feature-name`
- Bug fixes: `fix/your-fix-name`

## License

MIT — see [LICENSE](./LICENSE).
