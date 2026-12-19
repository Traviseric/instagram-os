/**
 * Deterministic, idempotent Meta Graph API publisher (`ig-os publish`).
 * Supports IMAGE, CAROUSEL, and REEL with container status polling, dry-run default,
 * and append-only receipts in `receipts/published.jsonl`.
 */
import fs from 'node:fs';
import path from 'node:path';
import {checkPostReadiness} from './readiness.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function readPublishedReceipts(receiptFile) {
  if (!fs.existsSync(receiptFile)) return [];
  return fs
    .readFileSync(receiptFile, 'utf8')
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      try { return JSON.parse(line); } catch { return null; }
    })
    .filter(Boolean);
}

export function appendReceipt(receiptFile, row) {
  fs.mkdirSync(path.dirname(receiptFile), {recursive: true});
  fs.appendFileSync(receiptFile, JSON.stringify(row) + '\n', 'utf8');
}

async function waitContainerReady(graph, containerId, {maxWaitMs = 90000, pollMs = 3000} = {}) {
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    const st = await graph('GET', containerId, {fields: 'status_code,status'});
    const code = String(st?.status_code || '').toUpperCase();
    if (code === 'FINISHED' || code === 'PUBLISHED') return st;
    if (code === 'ERROR' || code === 'EXPIRED') {
      throw Error(`Meta container ${containerId} failed: ${code} (${st?.status || 'unknown'})`);
    }
    await sleep(pollMs);
  }
  throw Error(`Timed out waiting for Meta container ${containerId} to finish`);
}

export async function publishOnePost(graph, igUserId, post, {pollMs = 3000} = {}) {
  const type = String(post.type || '').toUpperCase();
  const mediaUrls = Array.isArray(post.mediaUrls) ? post.mediaUrls : [post.mediaUrl];
  let creationId = null;

  if (type === 'IMAGE') {
    const created = await graph('POST', `${igUserId}/media`, {
      image_url: mediaUrls[0],
      caption: post.caption,
    });
    creationId = created.id;
  } else if (type === 'REEL') {
    const created = await graph('POST', `${igUserId}/media`, {
      media_type: 'REELS',
      video_url: mediaUrls[0],
      caption: post.caption,
      share_to_feed: post.shareToFeed === false ? 'false' : 'true',
      ...(post.coverUrl ? {cover_url: post.coverUrl} : {}),
    });
    creationId = created.id;
    await waitContainerReady(graph, creationId, {pollMs});
  } else if (type === 'CAROUSEL') {
    const children = [];
    for (const url of mediaUrls) {
      const isVideo = /\.(mp4|mov)(\?|$)/i.test(url);
      const child = await graph('POST', `${igUserId}/media`, {
        is_carousel_item: 'true',
        ...(isVideo ? {media_type: 'VIDEO', video_url: url} : {image_url: url}),
      });
      if (isVideo) await waitContainerReady(graph, child.id, {pollMs});
      children.push(child.id);
    }
    const created = await graph('POST', `${igUserId}/media`, {
      media_type: 'CAROUSEL',
      children: children.join(','),
      caption: post.caption,
    });
    creationId = created.id;
    await waitContainerReady(graph, creationId, {pollMs});
  } else {
    throw Error(`Unsupported post.type: ${type}`);
  }

  const published = await graph('POST', `${igUserId}/media_publish`, {creation_id: creationId});
  const mediaId = published.id;
  let permalink = null;
  try {
    const meta = await graph('GET', mediaId, {fields: 'id,permalink,timestamp'});
    permalink = meta?.permalink || null;
  } catch { /* non-fatal */ }

  return {creationId, mediaId, permalink};
}

/** Select due, approved, un-published posts and run readiness + dry-run or live publish. */
export async function runPublishQueue({
  queue = [],
  account = {},
  keywordsDoc = null,
  receiptFile,
  graph = null,
  igUserId = null,
  apply = false,
  now = new Date(),
  maxPerRun = 1,
}) {
  const receipts = readPublishedReceipts(receiptFile);
  const publishedIds = new Set(receipts.map((r) => r.postId));
  const nowMs = now.getTime();

  const due = queue.filter((p) => {
    if (String(p?.status || '').toLowerCase() !== 'approved') return false;
    if (publishedIds.has(p.id)) return false;
    if (!p.publishAt) return true;
    const t = Date.parse(p.publishAt);
    return Number.isFinite(t) && t <= nowMs;
  });

  const results = [];
  for (const post of due.slice(0, maxPerRun)) {
    const check = checkPostReadiness(post, {account, keywordsDoc, publishedIds});
    if (!check.ok) {
      results.push({postId: post.id, action: 'refused', errors: check.errors});
      continue;
    }
    if (!apply) {
      results.push({postId: post.id, action: 'dry-run-ready', type: post.type, publishAt: post.publishAt || 'now'});
      continue;
    }
    if (!graph || !igUserId) throw Error('Live publish (--apply) requires META_ACCESS_TOKEN and IG_USER_ID');
    const pub = await publishOnePost(graph, igUserId, post);
    const receipt = {
      publishedAt: new Date().toISOString(),
      postId: post.id,
      type: post.type,
      mediaId: pub.mediaId,
      creationId: pub.creationId,
      permalink: pub.permalink,
    };
    appendReceipt(receiptFile, receipt);
    publishedIds.add(post.id);
    results.push({postId: post.id, action: 'published', ...receipt});
  }
  return {dueCount: due.length, results};
}
