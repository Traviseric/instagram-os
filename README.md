# Instagram OS (`@traviseric/instagram-os`)

> Give this folder to your AI agent (Claude Code, Codex, Antigravity, OpenClaw) and let it run a real, taste-governed, conversion-wired Instagram operation—zero external dependencies, `$0` metered API spend, and deterministic Meta Graph publishing with receipts.

Most AI social tools generate generic captions and spray them into a scheduler. **Instagram OS** is extracted from a live multi-account production system and solves the five reasons real founders and creators refuse to hand their Instagram to an AI:

1. **Brand & Taste Contract (`account.json` + `voice.md`)** — locks your pillars, weekly rhythm, banned AI-slop words, max hashtags, and visual rules so your agent cannot drift into corporate marketing voice.
2. **Pre-Publish Readiness Gate (`ig-os check`)** — deterministically blocks drafts with banned phrases, missing HTTPS media URLs, bad carousel slide counts, or **unverified `Comment <WORD>` CTAs** before anything ever touches Meta.
3. **Comment-to-DM Funnel Guard (`ig-os keywords`)** — prevents duplicate trigger words, numbered-family prefix collisions (e.g., `GUIDE` firing inside `GUIDE1`), and bot-looking duplicate `Sent!` replies, then generates a copy-paste **Meta Business Suite Activation Pack**.
4. **Zero-Cost Competitor & Niche Radar (`ig-os watch`)** — monitors creators and competitors via sanctioned Meta Graph `business_discovery`, public sitemaps, `llms.txt`, Linktree hubs, YouTube RSS, and GitHub public API, outputting a daily `ACTION-BRIEF.md` of winning hooks and active DM words.
5. **Idempotent Meta Graph Publisher (`ig-os publish`)** — publishes stills, carousels, and Reels with container status polling, dry-run by default (`--apply` to go live), duplicate-publish protection, and append-only `receipts/published.jsonl`.

---

## Quick Start (2 Minutes)

Requires **Node.js 20+** (zero `npm install` needed).

```bash
# 1. Initialize your brand workspace
node bin/ig-os.mjs init --handle yourhandle --name "Your Brand" --dir ./my-ig

# 2. Add your Meta Graph token and IG User ID to ./my-ig/.env
#    META_ACCESS_TOKEN=...
#    IG_USER_ID=...

# 3. Verify your account connection, publishing quota, and configs
node bin/ig-os.mjs doctor --dir ./my-ig

# 4. Validate your Comment-to-DM funnel & generate Meta Business Suite rules
node bin/ig-os.mjs keywords --dir ./my-ig --write

# 5. Run the $0 competitor/niche radar & generate your daily Action Brief
node bin/ig-os.mjs watch --dir ./my-ig --add --id comp1 --name "Niche Leader" --ig theirhandle --site https://example.com
node bin/ig-os.mjs watch --dir ./my-ig

# 6. Check queued posts before publishing
node bin/ig-os.mjs check --dir ./my-ig

# 7. Dry-run publish, then publish due approved posts live
node bin/ig-os.mjs publish --dir ./my-ig
node bin/ig-os.mjs publish --dir ./my-ig --apply
```

---

## Give It to Your AI Agent

Point your coding agent at [`SKILL.md`](./SKILL.md) (or copy this folder into `.claude/skills/instagram-os/` / `.agents/skills/instagram-os/`). Your agent automatically learns the full operating loop:

`watch` (read winning niche hooks) → `draft` (match `voice.md` & `account.json`) → `keywords` (verify DM rules are live) → `check` (pass deterministic anti-slop gate) → `publish --apply` (ship via Meta Graph with receipts).

---

## Going Deeper (The Full Stack)

- **Free Starter (this repo):** Brand contract, readiness gate, Comment-to-DM validator + Meta Business Suite pack generator, `$0` niche radar + Action Brief, and deterministic Meta Graph publisher.
- **Pro Autonomous Kit (`$147`):** Self-healing visual judge (3×N grid harmony + color-grade look lock), automated Reel audio/freeze quality gates, earned autopilot runway refill, and live production walkthroughs → [rileysol.com/factory](https://rileysol.com/factory) · [traviseric.com/field-guides](https://www.traviseric.com/field-guides)
- **Done-For-You Managed System:** Hosted visual approval Studio + daily production + AI front desk & local growth → [goodrooms.studio](https://goodrooms.studio) · [traviseric.com/consulting](https://www.traviseric.com/consulting)
