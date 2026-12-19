/**
 * Standalone $0 Competitor & Niche Intelligence Radar (`ig-os watch`).
 * Uses public & sanctioned sources only: sitemaps, llms.txt, Linktree __NEXT_DATA__,
 * YouTube Atom RSS, GitHub public API, and Meta Graph `business_discovery`.
 */
import {createHash} from 'node:crypto';
import {extractAskedKeywords} from './readiness.mjs';

const UA = 'InstagramOS-Watch/1.0';
const sha256 = (v) => createHash('sha256').update(String(v ?? '')).digest('hex');
const oneLine = (v, n = 0) => {
  const s = String(v ?? '').replace(/\s+/g, ' ').trim();
  return n > 0 ? s.slice(0, n) : s;
};

async function fetchText(url, timeoutMs = 15000) {
  const res = await fetch(url, {redirect: 'follow', signal: AbortSignal.timeout(timeoutMs), headers: {'user-agent': UA}});
  return {ok: res.ok, status: res.status, text: await res.text()};
}

export function parseSitemapXml(xml) {
  const text = String(xml || '');
  const isIndex = /<sitemapindex[\s>]/i.test(text);
  const tag = isIndex ? 'sitemap' : 'url';
  const entries = [];
  for (const m of text.matchAll(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'gi'))) {
    const loc = /<loc>\s*([^<\s]+)\s*<\/loc>/i.exec(m[1])?.[1]?.trim();
    if (!loc) continue;
    const lastmod = /<lastmod>\s*([^<\s]+)\s*<\/lastmod>/i.exec(m[1])?.[1]?.trim() || null;
    entries.push({loc, lastmod});
  }
  return {kind: isIndex ? 'index' : 'urlset', entries};
}

export function parseYouTubeFeedXml(xml) {
  const videos = [];
  for (const m of String(xml || '').matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry>/gi)) {
    const id = /<yt:videoId>\s*([^<\s]+)\s*<\/yt:videoId>/i.exec(m[1])?.[1]?.trim() || null;
    const title = /<title>([\s\S]*?)<\/title>/i.exec(m[1])?.[1]?.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim() || '';
    const published = /<published>\s*([^<\s]+)\s*<\/published>/i.exec(m[1])?.[1]?.trim() || null;
    const link = /<link[^>]+href="([^"]+)"/i.exec(m[1])?.[1]?.trim() || (id ? `https://www.youtube.com/watch?v=${id}` : null);
    if (id || link) videos.push({id, title, published, link});
  }
  return videos;
}

export async function sweepWatchedOperators(watchConfig, {graph = null, igUserId = null} = {}) {
  const operators = (watchConfig?.operators || []).filter((o) => o.status !== 'paused');
  const snapshots = [];

  for (const op of operators) {
    const snap = {id: op.id, name: op.name, why: op.why || '', sites: [], instagram: [], youtube: [], github: []};

    for (const s of op.sites || []) {
      const siteOut = {label: s.label || s.url, url: s.url, urlCount: null, llmsLength: null, llmsHash: null, latestLastmod: null};
      if (s.llmsTxt) {
        try {
          const r = await fetchText(s.llmsTxt);
          if (r.ok && r.text.trim() && !/^\s*<(!doctype|html)/i.test(r.text.slice(0, 200))) {
            siteOut.llmsLength = r.text.length;
            siteOut.llmsHash = sha256(r.text);
          }
        } catch { /* skip */ }
      }
      if (s.sitemap) {
        try {
          const r = await fetchText(s.sitemap);
          if (r.ok) {
            const p = parseSitemapXml(r.text);
            siteOut.urlCount = p.entries.length;
            siteOut.latestLastmod = p.entries.map((e) => e.lastmod).filter(Boolean).sort().at(-1) || null;
          }
        } catch { /* skip */ }
      }
      snap.sites.push(siteOut);
    }

    for (const handle of op.instagram || []) {
      const clean = String(handle).replace(/^@/, '');
      if (!graph || !igUserId) {
        snap.instagram.push({handle: clean, error: 'META_ACCESS_TOKEN / IG_USER_ID not configured'});
        continue;
      }
      try {
        const res = await graph('GET', igUserId, {
          fields: `business_discovery.username(${clean}){username,followers_count,media_count,media.limit(10){id,caption,media_type,timestamp,like_count,comments_count,permalink}}`,
        });
        const bd = res?.business_discovery;
        const recent = (bd?.media?.data || []).map((m) => ({
          id: m.id,
          type: m.media_type,
          likes: m.like_count ?? 0,
          comments: m.comments_count ?? 0,
          caption: oneLine(m.caption, 140),
          permalink: m.permalink || null,
          askedKeywords: extractAskedKeywords(m.caption || ''),
        }));
        snap.instagram.push({handle: clean, followers: bd?.followers_count ?? null, posts: bd?.media_count ?? null, recent});
      } catch (e) {
        snap.instagram.push({handle: clean, error: String(e.message).slice(0, 100)});
      }
    }

    for (const yt of op.youtube || []) {
      try {
        let cid = yt.channelId;
        if (!cid && yt.handle) {
          const page = await fetchText(`https://www.youtube.com/@${String(yt.handle).replace(/^@/, '')}`);
          cid = /https:\/\/www\.youtube\.com\/channel\/(UC[A-Za-z0-9_-]{20,})/.exec(page.text)?.[1]
            || /"(?:externalId|browseId|channelId)":"(UC[A-Za-z0-9_-]{20,})"/.exec(page.text)?.[1] || null;
        }
        if (cid) {
          const feed = await fetchText(`https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(cid)}`);
          snap.youtube.push({label: yt.label || yt.handle || cid, channelId: cid, videos: feed.ok ? parseYouTubeFeedXml(feed.text).slice(0, 5) : []});
        }
      } catch { /* skip */ }
    }

    for (const gh of op.github || []) {
      const user = typeof gh === 'string' ? gh : gh.user;
      try {
        const r = await fetchText(`https://api.github.com/users/${encodeURIComponent(user)}/repos?sort=pushed&per_page=5`);
        if (r.ok) {
          const repos = JSON.parse(r.text).map((x) => ({fullName: x.full_name, stars: x.stargazers_count ?? 0, pushedAt: x.pushed_at, url: x.html_url, description: oneLine(x.description, 100)}));
          snap.github.push({user, repos});
        }
      } catch { /* skip */ }
    }

    snapshots.push(snap);
  }
  return snapshots;
}

export function renderWatchAndBrief({runAt, snapshots = []}) {
  const dmRows = [];
  for (const op of snapshots) {
    for (const ig of op.instagram || []) {
      for (const p of ig.recent || []) {
        if (p.askedKeywords?.length) dmRows.push({handle: ig.handle, word: p.askedKeywords[0], comments: p.comments, likes: p.likes, caption: p.caption, permalink: p.permalink});
      }
    }
  }
  dmRows.sort((a, b) => b.comments - a.comments);

  const lines = [
    '# Niche Intelligence Watch & Action Brief',
    '',
    `> Generated \`${runAt}\` by \`ig-os watch\` · \`$0\` metered spend · **${snapshots.length}** tracked operator(s).`,
    '',
    '## Top Active Comment-to-DM Funnels Observed',
    '',
  ];
  if (dmRows.length) {
    lines.push('| Account | Trigger Word | Comments | Likes | Hook |', '|---|---|---:|---:|---|');
    for (const r of dmRows.slice(0, 10)) {
      lines.push(`| @${r.handle} | \`${r.word}\` | ${r.comments} | ${r.likes} | ${r.permalink ? `[${r.caption}](${r.permalink})` : r.caption} |`);
    }
    lines.push('');
  } else {
    lines.push('_No active Comment-to-DM posts observed yet (add IG handles + META_ACCESS_TOKEN in .env)._', '');
  }

  lines.push('## Watched Operators', '');
  for (const op of snapshots) {
    lines.push(`### ${op.name} (\`${op.id}\`)`);
    if (op.why) lines.push(`- **Why:** ${op.why}`);
    for (const s of op.sites || []) {
      lines.push(`- **Site [${s.label}](${s.url}):** ${s.urlCount ?? '?'} sitemap entries · ${s.llmsLength ? `\`llms.txt\` ${s.llmsLength}B` : 'no `llms.txt`'}`);
    }
    for (const ig of op.instagram || []) {
      if (ig.error) lines.push(`- **IG @${ig.handle}:** ${ig.error}`);
      else lines.push(`- **IG @${ig.handle}:** ${Number(ig.followers || 0).toLocaleString()} followers · ${Number(ig.posts || 0).toLocaleString()} posts`);
    }
    for (const yt of op.youtube || []) {
      if (yt.videos?.[0]) lines.push(`- **YouTube (${yt.label}):** [${yt.videos[0].title}](${yt.videos[0].link})`);
    }
    for (const gh of op.github || []) {
      if (gh.repos?.[0]) lines.push(`- **GitHub (@${gh.user}):** [${gh.repos[0].fullName}](${gh.repos[0].url}) (${gh.repos[0].stars}★)`);
    }
    lines.push('');
  }
  return lines.join('\n');
}
