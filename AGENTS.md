# AGENTS.md — Instagram OS

Read `SKILL.md` for the full operating loop and `README.md` for CLI usage.

## Commands
- Run tests: `npm test` (or `node --test test/instagram-os.test.mjs`)
- CLI help: `node bin/ig-os.mjs --help`

## Rules
- Zero external npm dependencies (pure Node.js >= 20 ESM).
- Keep this package 100% standalone and portable: never import files outside `packages/instagram-os/`, never store real credentials, and never embed private client names or internal machine paths.
