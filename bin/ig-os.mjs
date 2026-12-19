#!/usr/bin/env node
/**
 * Instagram OS (`@traviseric/instagram-os`) — Unified CLI for AI Agents.
 * Zero external dependencies, Node.js >= 20 ESM.
 */
import fs from 'node:fs';
import path from 'node:path';
import {createGraphClient, loadDotEnv, readJson, writeFileSafe} from '../src/env.mjs';
import {markKeywordSaved, renderDmActivationPack, validateKeywords} from '../src/keywords.mjs';
import {checkPostReadiness} from '../src/readiness.mjs';
import {readPublishedReceipts, runPublishQueue} from '../src/publish.mjs';
import {renderWatchAndBrief, sweepWatchedOperators} from '../src/watch.mjs';

const HELP = `Instagram OS (ig-os) — Autonomous Instagram CLI for AI Agents

Usage:
  ig-os init     [--dir <path>] [--handle <handle>] [--name "<Brand>"]
  ig-os doctor   [--dir <path>]
  ig-os keywords [--dir <path>] [--write] [--check-urls] [--mark-saved <WORD>]
  ig-os watch    [--dir <path>] [--add --id <slug> --name "<Name>" --ig h1 --site https://... --yt @h --github user]
  ig-os check    [--dir <path>] [--file queue.json]
  ig-os publish  [--dir <path>] [--file queue.json] [--apply] [--max <n>]
`;

const argv = process.argv.slice(2);
const cmd = argv[0];
const flag = (name, fb = null) => {
  const i = argv.indexOf(name);
  return i > -1 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : fb;
};

if (!cmd || cmd === '--help' || cmd === '-h') {
  console.log(HELP);
  process.exit(0);
}

const dir = path.resolve(flag('--dir', process.cwd()));
loadDotEnv(dir);

const ACCOUNT_PATH = path.join(dir, 'account.json');
const VOICE_PATH = path.join(dir, 'voice.md');
const KEYWORDS_PATH = path.join(dir, 'keywords.json');
const WATCH_PATH = path.join(dir, 'watch.json');
const QUEUE_PATH = path.resolve(dir, flag('--file', 'queue.json'));
const RECEIPTS_PATH = path.join(dir, 'receipts', 'published.jsonl');
const ENV_EXAMPLE_PATH = path.join(dir, '.env.example');

if (cmd === 'init') {
  const handle = String(flag('--handle', 'yourbrand')).replace(/^@/, '').toLowerCase();
  const name = flag('--name', 'Your Brand');
  const writeIfMissing = (file, content) => {
    if (!fs.existsSync(file)) writeFileSafe(file, content);
  };

  writeIfMissing(ACCOUNT_PATH, JSON.stringify({
    schema: 'instagram-os-account/v1',
    handle,
    name,
    timezone: 'America/New_York',
    pillars: [
      {id: 'proof', name: 'Real Work & Receipts', share: 40, job: 'Show real outcomes, before/afters, and behind-the-scenes proof.'},
      {id: 'lesson', name: 'Repeatable Playbooks', share: 35, job: 'Teach one concrete technique and end with a live Comment-to-DM word.'},
      {id: 'story', name: 'Founder & Taste', share: 25, job: 'Human voice, opinions, and real moments that build trust.'},
    ],
    caption: {
      maxChars: 2200,
      maxHashtags: 3,
      neverSay: ['revolutionary', 'game-chang', 'unlock the power', 'in today.s fast-paced', 'effortless', 'delve'],
    },
    posting: {maxPerRun: 1},
  }, null, 2) + '\n');

  writeIfMissing(VOICE_PATH, `# Voice & Taste Contract (@${handle})\n\n- Write like a real builder talking to one sharp person.\n- Lead with a real photograph or working demonstration; never fake proof.\n- Never use hype adjectives ("revolutionary", "game-changing", "effortless").\n- Every lead-capturing post asks for exactly one saved Comment-to-DM keyword.\n`);

  writeIfMissing(KEYWORDS_PATH, JSON.stringify({
    schema: 'instagram-os-keywords/v1',
    words: [],
    account: [
      {
        word: 'GUIDE1',
        state: 'prepared',
        said: 'Sent! Check your DMs for the guide.',
        sends: 'the starter guide',
        url: 'https://example.com/guide?utm_source=instagram&utm_medium=dm&utm_campaign=guide1',
        reply: 'Here is the starter guide: https://example.com/guide?utm_source=instagram&utm_medium=dm&utm_campaign=guide1',
      },
    ],
  }, null, 2) + '\n');

  writeIfMissing(WATCH_PATH, JSON.stringify({
    schema: 'instagram-os-watch/v1',
    operators: [],
  }, null, 2) + '\n');

  writeIfMissing(QUEUE_PATH, JSON.stringify({
    schema: 'instagram-os-queue/v1',
    posts: [
      {
        id: 'example-post-01',
        status: 'draft',
        type: 'IMAGE',
        publishAt: new Date(Date.now() + 86400e3).toISOString(),
        mediaUrls: ['https://example.com/media/example-4x5.jpg'],
        caption: 'Replace this draft with your real photo and set status to "approved" once ready.',
      },
    ],
  }, null, 2) + '\n');

  writeIfMissing(ENV_EXAMPLE_PATH, 'META_ACCESS_TOKEN=your_meta_graph_system_user_token\nIG_USER_ID=17841400000000000\n');
  console.log(`ok  initialized Instagram OS workspace at ${dir} (@${handle})`);
  process.exit(0);
}

if (cmd === 'doctor') {
  const account = readJson(ACCOUNT_PATH);
  const kw = readJson(KEYWORDS_PATH);
  let ok = true;
  if (!account) { console.error('ERR missing account.json (run ig-os init)'); ok = false; }
  else console.log(`ok  account.json (@${account.handle}, ${account.pillars?.length || 0} pillars)`);
  if (kw) {
    const v = validateKeywords(kw);
    console.log(`${v.ok ? 'ok ' : 'ERR'} keywords.json (live=${v.summary.live}, staged=${v.summary.staged})`);
    if (!v.ok) { ok = false; for (const e of v.errors) console.error(`  - ${e}`); }
  }
  const token = process.env.META_ACCESS_TOKEN;
  const igUserId = process.env.IG_USER_ID;
  if (!token || !igUserId) {
    console.log('warn META_ACCESS_TOKEN / IG_USER_ID not set (live publish & IG business_discovery disabled)');
  } else {
    try {
      const graph = createGraphClient(token);
      const lim = await graph('GET', `${igUserId}/content_publishing_limit`, {fields: 'quota_usage,config'});
      const u = lim?.data?.[0];
      console.log(`ok  Meta Graph connected (IG_USER_ID=${igUserId}, quota=${u?.quota_usage ?? '?'}/${u?.config?.quota_total ?? '?'})`);
    } catch (e) {
      console.error(`ERR Meta Graph check failed: ${e.message}`);
      ok = false;
    }
  }
  process.exit(ok ? 0 : 1);
}

if (cmd === 'keywords') {
  let doc = readJson(KEYWORDS_PATH);
  if (!doc) throw Error(`Missing ${KEYWORDS_PATH} (run ig-os init first)`);
  const markWord = flag('--mark-saved');
  if (markWord) {
    const res = markKeywordSaved(doc, markWord);
    doc = res.doc;
    writeFileSafe(KEYWORDS_PATH, JSON.stringify(doc, null, 2) + '\n');
    console.log(`ok  marked ${res.matched.word} (${res.matched.scope}): ${res.matched.from} -> ${res.matched.to}`);
  }
  const v = validateKeywords(doc);
  console.log(`${v.ok ? 'ok ' : 'ERR'} keywords: total=${v.summary.total} live=${v.summary.live} staged=${v.summary.staged} off=${v.summary.off}`);
  for (const e of v.errors) console.error(`  ERROR: ${e}`);
  for (const w of v.warnings) console.log(`  warn : ${w}`);

  let urlFail = false;
  if (argv.includes('--check-urls')) {
    const urls = [...new Set(v.entries.filter((e) => e.state !== 'off' && e.url).map((e) => e.url))];
    for (const u of urls) {
      try {
        const r = await fetch(u, {redirect: 'follow', signal: AbortSignal.timeout(12000)});
        console.log(`${r.ok ? '200' : 'ERR'} ${r.status} ${u}`);
        if (!r.ok) urlFail = true;
      } catch (e) {
        console.error(`ERR 0 ${u} (${e.message})`);
        urlFail = true;
      }
    }
  }

  if (argv.includes('--write') || markWord) {
    const account = readJson(ACCOUNT_PATH, {});
    const md = renderDmActivationPack({handle: account.handle, generatedAt: new Date().toISOString(), validation: v});
    const outPath = path.join(dir, 'reports', 'DM-ACTIVATION-PACK.md');
    writeFileSafe(outPath, md);
    console.log(`ok  wrote ${outPath}`);
  }
  process.exit(v.ok && !urlFail ? 0 : 1);
}

if (cmd === 'watch') {
  const cfg = readJson(WATCH_PATH, {schema: 'instagram-os-watch/v1', operators: []});
  if (argv.includes('--add')) {
    const id = String(flag('--id', '')).trim().toLowerCase();
    const name = flag('--name');
    if (!id || !name) throw Error('watch --add requires --id <slug> and --name "<Name>"');
    const csv = (v) => String(v || '').split(',').map((s) => s.trim()).filter(Boolean);
    const sites = csv(flag('--site', '')).map((raw) => {
      const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
      return {label: u.hostname.replace(/^www\./, ''), url: `${u.origin}/`, sitemap: `${u.origin}/sitemap.xml`, llmsTxt: `${u.origin}/llms.txt`};
    });
    const youtube = csv(flag('--yt', '')).map((v) => (v.startsWith('UC') ? {channelId: v, label: v} : {handle: v.replace(/^@/, ''), label: `@${v.replace(/^@/, '')}`}));
    cfg.operators.push({
      id,
      name,
      status: 'active',
      why: flag('--why', 'Tracked for winning hooks, DM funnels, and product drops.'),
      sites,
      instagram: csv(flag('--ig', '')).map((h) => h.replace(/^@/, '').toLowerCase()),
      youtube,
      github: csv(flag('--github', '')).map((u) => ({user: u.replace(/^@/, '')})),
    });
    writeFileSafe(WATCH_PATH, JSON.stringify(cfg, null, 2) + '\n');
    console.log(`ok  added "${id}" to ${WATCH_PATH} (${cfg.operators.length} total)`);
    process.exit(0);
  }
  const graph = process.env.META_ACCESS_TOKEN ? createGraphClient(process.env.META_ACCESS_TOKEN) : null;
  const snapshots = await sweepWatchedOperators(cfg, {graph, igUserId: process.env.IG_USER_ID || null});
  const runAt = new Date().toISOString();
  const md = renderWatchAndBrief({runAt, snapshots});
  const outPath = path.join(dir, 'reports', 'ACTION-BRIEF.md');
  writeFileSafe(outPath, md);
  writeFileSafe(path.join(dir, 'reports', 'watch-state.json'), JSON.stringify({runAt, snapshots}, null, 2) + '\n');
  console.log(`ok  watched ${snapshots.length} operator(s) -> ${outPath}`);
  process.exit(0);
}

if (cmd === 'check') {
  const account = readJson(ACCOUNT_PATH, {});
  const keywordsDoc = readJson(KEYWORDS_PATH, null);
  const queueDoc = readJson(QUEUE_PATH, {posts: []});
  const posts = Array.isArray(queueDoc) ? queueDoc : (queueDoc.posts || []);
  const publishedIds = new Set(readPublishedReceipts(RECEIPTS_PATH).map((r) => r.postId));

  let failCount = 0;
  for (const post of posts) {
    const res = checkPostReadiness(post, {account, keywordsDoc, publishedIds});
    console.log(`${res.ok ? 'ok ' : 'ERR'} ${res.id || '(no-id)'} [${res.type}] status=${post.status || 'draft'}`);
    for (const e of res.errors) { console.error(`  ERROR: ${e}`); }
    for (const w of res.warnings) { console.log(`  warn : ${w}`); }
    if (!res.ok) failCount++;
  }
  process.exit(failCount === 0 ? 0 : 1);
}

if (cmd === 'publish') {
  const apply = argv.includes('--apply');
  const account = readJson(ACCOUNT_PATH, {});
  const keywordsDoc = readJson(KEYWORDS_PATH, null);
  const queueDoc = readJson(QUEUE_PATH, {posts: []});
  const posts = Array.isArray(queueDoc) ? queueDoc : (queueDoc.posts || []);
  const maxPerRun = Number(flag('--max', account?.posting?.maxPerRun ?? 1));
  const graph = apply && process.env.META_ACCESS_TOKEN ? createGraphClient(process.env.META_ACCESS_TOKEN) : null;

  const out = await runPublishQueue({
    queue: posts,
    account,
    keywordsDoc,
    receiptFile: RECEIPTS_PATH,
    graph,
    igUserId: process.env.IG_USER_ID || null,
    apply,
    maxPerRun,
  });
  console.log(`ok  publish (${apply ? 'LIVE' : 'DRY-RUN'}): due=${out.dueCount}, processed=${out.results.length}`);
  for (const r of out.results) {
    console.log(`  - ${r.postId}: ${r.action}${r.mediaId ? ` (mediaId=${r.mediaId})` : ''}${r.errors ? ` (${r.errors.join('; ')})` : ''}`);
  }
  const hasRefusal = out.results.some((r) => r.action === 'refused');
  process.exit(hasRefusal ? 1 : 0);
}

console.error(`Unknown command "${cmd}". Run ig-os --help.`);
process.exit(1);
