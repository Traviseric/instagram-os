/**
 * Deterministic pre-publish readiness & anti-slop gate (`ig-os check`).
 * Blocks any post before it touches Meta Graph if it violates the brand contract,
 * media requirements, or asks for an unsaved Comment-to-DM keyword.
 */
import {normalizeKeywords} from './keywords.mjs';

const KEYWORD_ASK_RE = /\b(?:comment|dm|message)\s+(?:me\s+|us\s+)?(?:the\s+word\s+)?["'“”]?([A-Z][A-Z0-9]{2,19})\b/gi;
const IGNORE_ASK_WORDS = new Set(['BELOW', 'HERE', 'THIS', 'THAT', 'WITH', 'YOUR', 'MORE', 'INFO', 'LINK', 'YOU', 'THE', 'AND', 'FOR', 'ANY', 'OUT', 'BACK', 'NOW']);

export function extractAskedKeywords(caption) {
  const found = [];
  for (const m of String(caption || '').matchAll(KEYWORD_ASK_RE)) {
    const w = m[1].toUpperCase();
    if (!IGNORE_ASK_WORDS.has(w)) found.push(w);
  }
  return [...new Set(found)];
}

export function checkPostReadiness(post, {account = {}, keywordsDoc = null, publishedIds = new Set()} = {}) {
  const errors = [];
  const warnings = [];
  const id = String(post?.id || '').trim();
  const type = String(post?.type || '').toUpperCase();
  const caption = String(post?.caption || '');
  const mediaUrls = Array.isArray(post?.mediaUrls) ? post.mediaUrls : (post?.mediaUrl ? [post.mediaUrl] : []);

  if (!id) errors.push('Missing post.id');
  if (id && publishedIds.has(id)) errors.push(`Post "${id}" is already recorded in receipts/published.jsonl`);
  if (!['IMAGE', 'CAROUSEL', 'REEL'].includes(type)) errors.push(`Invalid post.type "${post?.type}" (use IMAGE, CAROUSEL, or REEL)`);

  // Media validation
  if (!mediaUrls.length) {
    errors.push('Missing mediaUrls (public https:// URLs required by Meta Graph API)');
  } else {
    for (const u of mediaUrls) {
      if (!/^https:\/\/\S+$/i.test(String(u || ''))) errors.push(`Media URL must be public https:// (${u})`);
    }
    if (type === 'CAROUSEL' && (mediaUrls.length < 2 || mediaUrls.length > 10)) {
      errors.push(`CAROUSEL requires 2–10 mediaUrls (found ${mediaUrls.length})`);
    }
    if ((type === 'IMAGE' || type === 'REEL') && mediaUrls.length !== 1) {
      errors.push(`${type} requires exactly 1 mediaUrl (found ${mediaUrls.length})`);
    }
  }

  // Caption & brand contract checks
  const maxChars = Number(account?.caption?.maxChars ?? 2200);
  const maxHashtags = Number(account?.caption?.maxHashtags ?? 5);
  const neverSay = account?.caption?.neverSay || [];
  if (!caption.trim()) errors.push('Caption is empty');
  if (caption.length > maxChars) errors.push(`Caption exceeds ${maxChars} chars (${caption.length})`);

  const hashtags = caption.match(/#[A-Za-z0-9_]+/g) || [];
  if (hashtags.length > maxHashtags) {
    errors.push(`Too many hashtags (${hashtags.length} > max ${maxHashtags})`);
  }

  for (const pat of neverSay) {
    try {
      const re = new RegExp(pat, 'i');
      const hit = re.exec(caption);
      if (hit) errors.push(`Banned phrase "${hit[0]}" matched account.caption.neverSay ("${pat}")`);
    } catch { /* ignore invalid regex */ }
  }

  // Schedule timestamp check
  if (post?.publishAt && !Number.isFinite(Date.parse(post.publishAt))) {
    errors.push(`Invalid ISO timestamp in publishAt: "${post.publishAt}"`);
  }

  // Comment-to-DM keyword truth gate: never promise an unsaved DM word!
  const asked = extractAskedKeywords(caption);
  if (asked.length && keywordsDoc) {
    const byWord = new Map(normalizeKeywords(keywordsDoc).map((e) => [e.word, e]));
    for (const word of asked) {
      const entry = byWord.get(word);
      if (!entry) {
        errors.push(`Caption asks for keyword "${word}" which is not registered in keywords.json`);
      } else if (!entry.active) {
        errors.push(`Caption asks for keyword "${word}" whose rule is "${entry.state}" (save in Meta Business Suite and run --mark-saved ${word} first)`);
      } else if (entry.scope === 'post' && entry.post && entry.post !== id) {
        errors.push(`Keyword "${word}" belongs to post "${entry.post}", not "${id}"`);
      }
    }
  } else if (asked.length && !keywordsDoc) {
    warnings.push(`Caption asks for keyword(s) ${asked.join(', ')} but no keywords.json was loaded`);
  }

  return {ok: errors.length === 0, id, type, askedKeywords: asked, errors, warnings};
}
