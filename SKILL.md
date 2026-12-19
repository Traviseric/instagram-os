---
name: instagram-os
description: Run an Instagram account autonomously with brand taste contracts, zero-cost niche intelligence, Comment-to-DM funnel validation, anti-slop readiness gates, and deterministic Meta Graph publishing with receipts.
---

# Skill: Instagram OS

Use this skill whenever the user asks you to set up, audit, draft, schedule, or run an Instagram account autonomously.

## Operating Loop (Always Run in Order)

1. **Bootstrap or inspect workspace:**
   - If no workspace exists yet: `node bin/ig-os.mjs init --handle <handle> --name "<Brand>" --dir <workspace>`
   - Verify health before touching Meta: `node bin/ig-os.mjs doctor --dir <workspace>`
2. **Read the brand contract first:**
   - Open `<workspace>/account.json` and `<workspace>/voice.md`.
   - Follow every pillar, max-hashtag cap, banned-phrase rule, and visual rule strictly. Never write generic AI hype.
3. **Pull live niche intelligence (`$0`):**
   - Run `node bin/ig-os.mjs watch --dir <workspace>` to refresh `reports/WATCH-LATEST.md` and `reports/ACTION-BRIEF.md`.
   - Use real breakout hooks, active Comment-to-DM patterns, and fresh topic drops from `ACTION-BRIEF.md` to inform drafts.
4. **Enforce Comment-to-DM funnel truth:**
   - Every lead-capturing post should ask for one non-common or numbered trigger word (e.g., `GUIDE1`, `DEMO1`) so normal DMs never false-trigger.
   - Run `node bin/ig-os.mjs keywords --dir <workspace> --write --check-urls` to validate zero collisions and verify every landing URL returns HTTP 200.
   - **Never** publish a caption asking for a keyword whose state is still `none` or `prepared`. Only ask once the rule is saved in Meta Business Suite and flipped via `ig-os keywords --dir <workspace> --mark-saved <WORD>`.
5. **Run the deterministic readiness gate before publishing:**
   - Add approved posts to `<workspace>/queue.json` (`status: "approved"`, ISO `publishAt`, public HTTPS `mediaUrls`, `type`: `IMAGE` | `CAROUSEL` | `REEL`, `caption`).
   - Run `node bin/ig-os.mjs check --dir <workspace>`. Fix every reported failure before publishing.
6. **Publish safely with receipts:**
   - Dry-run first: `node bin/ig-os.mjs publish --dir <workspace>`
   - Publish due approved items live: `node bin/ig-os.mjs publish --dir <workspace> --apply`
   - Never bypass `receipts/published.jsonl` idempotency. Verify returned Meta media ID and permalink.

## Hard Safety Rules

- Never commit `.env` or Meta access tokens to git.
- Never publish a post with `status !== "approved"`.
- Never ask for an unsaved Comment-to-DM keyword in a live caption.
- Never report a post as published unless Meta Graph returns a real media ID and a receipt is written to `receipts/published.jsonl`.
