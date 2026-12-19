import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {markKeywordSaved, renderDmActivationPack, validateKeywords} from '../src/keywords.mjs';
import {checkPostReadiness} from '../src/readiness.mjs';
import {readPublishedReceipts, runPublishQueue} from '../src/publish.mjs';
import {parseSitemapXml, parseYouTubeFeedXml, renderWatchAndBrief} from '../src/watch.mjs';

const PKG_ROOT = path.resolve(import.meta.dirname, '..');
const BIN = path.join(PKG_ROOT, 'bin', 'ig-os.mjs');

test('keywords validation catches prefix collisions, missing URLs, and flips state immutably', () => {
  const bad = {
    words: [{word: 'GUIDE', rule: 'saved', reply: 'https://example.com/g?via=dm'}],
    account: [{word: 'GUIDE1', state: 'prepared', reply: 'no url'}],
  };
  const v = validateKeywords(bad);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => /collides with active\/staged root word "GUIDE"/.test(e)));
  assert.ok(v.errors.some((e) => /missing an https:\/\/ URL/.test(e)));

  const clean = {words: [], account: [{word: 'GUIDE1', state: 'prepared', said: 'Sent! Check DMs.', reply: 'Here: https://example.com/g?utm_source=instagram'}]};
  const flipped = markKeywordSaved(clean, 'guide1');
  assert.equal(flipped.doc.account[0].state, 'configured');
  assert.equal(clean.account[0].state, 'prepared');
  const md = renderDmActivationPack({handle: 'demo', generatedAt: '2026-12-18T00:00:00Z', validation: validateKeywords(flipped.doc)});
  assert.match(md, /Comment-to-DM Activation Pack \(@demo\)/);
});

test('readiness gate blocks banned phrases, bad slide counts, and unsaved Comment-to-DM keywords', () => {
  const account = {caption: {maxHashtags: 2, neverSay: ['revolutionary']}};
  const keywordsDoc = {words: [], account: [{word: 'GUIDE1', state: 'prepared', reply: 'https://example.com/g?via=dm'}]};

  const blocked = checkPostReadiness({
    id: 'p1',
    type: 'CAROUSEL',
    mediaUrls: ['https://example.com/1.jpg'],
    caption: 'A revolutionary trick! Comment GUIDE1 #one #two #three',
  }, {account, keywordsDoc});
  assert.equal(blocked.ok, false);
  assert.ok(blocked.errors.some((e) => /CAROUSEL requires 2–10/.test(e)));
  assert.ok(blocked.errors.some((e) => /Banned phrase "revolutionary"/.test(e)));
  assert.ok(blocked.errors.some((e) => /Too many hashtags/.test(e)));
  assert.ok(blocked.errors.some((e) => /whose rule is "prepared"/.test(e)));

  const liveKeywords = markKeywordSaved(keywordsDoc, 'GUIDE1').doc;
  const passing = checkPostReadiness({
    id: 'p2',
    type: 'IMAGE',
    mediaUrls: ['https://example.com/1.jpg'],
    caption: 'Real work, zero hype. Comment GUIDE1 #build',
  }, {account, keywordsDoc: liveKeywords});
  assert.equal(passing.ok, true);
});

test('runPublishQueue dry-runs cleanly, publishes via mocked Meta Graph, and prevents duplicate posts', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'igos-pub-'));
  const receiptFile = path.join(tmp, 'receipts', 'published.jsonl');
  const queue = [{
    id: 'post-01',
    status: 'approved',
    type: 'CAROUSEL',
    publishAt: '2026-12-18T00:00:00Z',
    mediaUrls: ['https://example.com/1.jpg', 'https://example.com/2.jpg'],
    caption: 'Real build update.',
  }];

  const dry = await runPublishQueue({queue, receiptFile, apply: false, now: new Date('2026-12-18T12:00:00Z')});
  assert.equal(dry.results[0].action, 'dry-run-ready');
  assert.equal(readPublishedReceipts(receiptFile).length, 0);

  const calls = [];
  const mockGraph = async (method, endpoint, params) => {
    calls.push({method, endpoint, params});
    if (method === 'POST' && endpoint.endsWith('/media')) return {id: `c_${calls.length}`};
    if (method === 'GET' && endpoint.startsWith('c_')) return {status_code: 'FINISHED'};
    if (method === 'POST' && endpoint.endsWith('/media_publish')) return {id: 'ig_media_999'};
    if (method === 'GET' && endpoint === 'ig_media_999') return {id: 'ig_media_999', permalink: 'https://www.instagram.com/p/abc/'};
    throw Error(`Unexpected call: ${method} ${endpoint}`);
  };

  const live = await runPublishQueue({queue, receiptFile, graph: mockGraph, igUserId: '17841400000', apply: true, now: new Date('2026-12-18T12:00:00Z')});
  assert.equal(live.results[0].action, 'published');
  assert.equal(live.results[0].mediaId, 'ig_media_999');
  assert.equal(readPublishedReceipts(receiptFile).length, 1);

  // Second run must be idempotent (0 due)
  const second = await runPublishQueue({queue, receiptFile, graph: mockGraph, igUserId: '17841400000', apply: true, now: new Date('2026-12-18T12:00:00Z')});
  assert.equal(second.dueCount, 0);
  fs.rmSync(tmp, {recursive: true, force: true});
});

test('watch parsers and CLI init -> keywords -> check -> publish dry-run work end-to-end', () => {
  assert.equal(parseSitemapXml('<urlset><url><loc>https://example.com/a</loc></url></urlset>').entries.length, 1);
  assert.equal(parseYouTubeFeedXml('<feed><entry><yt:videoId>xyz</yt:videoId><title>Demo</title></entry></feed>')[0].title, 'Demo');
  const brief = renderWatchAndBrief({runAt: '2026-12-18T00:00:00Z', snapshots: [{id: 'demo', name: 'Demo', instagram: [{handle: 'demo', followers: 1000, posts: 10, recent: [{askedKeywords: ['OPEN'], comments: 50, likes: 100, caption: 'Comment OPEN'}]}]}]});
  assert.match(brief, /`OPEN`/);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'igos-cli-'));
  try {
    const run = (args) => execFileSync(process.execPath, [BIN, ...args], {encoding: 'utf8'});
    assert.match(run(['init', '--dir', tmp, '--handle', 'acme', '--name', 'Acme Co']), /initialized Instagram OS/);
    assert.match(run(['keywords', '--dir', tmp, '--write']), /wrote .*DM-ACTIVATION-PACK\.md/);
    assert.match(run(['keywords', '--dir', tmp, '--mark-saved', 'GUIDE1']), /prepared -> configured/);
    assert.match(run(['check', '--dir', tmp]), /ok\s+example-post-01/);
    assert.match(run(['publish', '--dir', tmp]), /DRY-RUN/);
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
});

test('privacy scrub: zero private client names, vault paths, machine names, or secrets inside packages/instagram-os', () => {
  const forbidden = [
    /fortlist/i,
    /boulder\s*dent/i,
    /cnegym|cne-fitness/i,
    /glacierfoco/i,
    /LibsComputer|PowerStation|WhiteNova/i,
    /\.claude\/vault/i,
    /sk_live_|EAAB|EAAI|ghp_[A-Za-z0-9]{20}/,
  ];
  const walk = (d) => {
    const files = [];
    for (const ent of fs.readdirSync(d, {withFileTypes: true})) {
      if (ent.name === 'node_modules') continue;
      const p = path.join(d, ent.name);
      if (ent.isDirectory()) files.push(...walk(p));
      else if (ent.name !== 'instagram-os.test.mjs') files.push(p);
    }
    return files;
  };
  for (const file of walk(PKG_ROOT)) {
    const text = fs.readFileSync(file, 'utf8');
    for (const pat of forbidden) {
      assert.equal(pat.test(text), false, `Privacy leak (${pat}) in ${path.relative(PKG_ROOT, file)}`);
    }
  }
});
