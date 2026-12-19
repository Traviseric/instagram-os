/**
 * Portable Comment-to-DM Funnel Validator, Meta Business Suite Pack Generator,
 * and State Flipper. Zero external dependencies.
 */

const upper = (w) => String(w || '').trim().toUpperCase();

export const ACTIVE_POST_STATES = new Set(['saved', 'proven']);
export const ACTIVE_ACCOUNT_STATES = new Set(['configured', 'monitored']);

export function normalizeKeywords(doc) {
  const postWords = (doc?.words || []).map((w) => ({
    scope: 'post',
    word: upper(w.word),
    state: w.rule || 'none',
    active: ACTIVE_POST_STATES.has(w.rule || 'none'),
    said: w.said || null,
    reply: w.reply || null,
    url: w.url || (String(w.reply || '').match(/https?:\/\/[^\s)]+/)?.[0] || null),
    sends: w.sends || null,
    post: w.post || null,
  }));
  const accountWords = (doc?.account || []).map((w) => ({
    scope: 'account',
    word: upper(w.word),
    state: w.state || 'prepared',
    active: ACTIVE_ACCOUNT_STATES.has(w.state || 'prepared'),
    said: w.said || null,
    reply: w.reply || null,
    url: w.url || (String(w.reply || '').match(/https?:\/\/[^\s)]+/)?.[0] || null),
    sends: w.sends || null,
  }));
  return [...postWords, ...accountWords].filter((e) => e.word);
}

/** Validate keyword rules against duplicate, prefix-collision, bot-reply, and attribution faults. */
export function validateKeywords(doc) {
  const entries = normalizeKeywords(doc);
  const errors = [];
  const warnings = [];
  const seen = new Set();

  for (const e of entries) {
    if (seen.has(e.word)) errors.push(`Duplicate keyword "${e.word}"`);
    seen.add(e.word);
  }

  const liveOrStaged = entries.filter((e) => e.state !== 'off');
  const liveSet = new Set(liveOrStaged.map((e) => e.word));
  for (const e of liveOrStaged) {
    const m = /^([A-Z]{3,})\d+$/.exec(e.word);
    if (m && liveSet.has(m[1])) {
      errors.push(`Numbered word "${e.word}" collides with active/staged root word "${m[1]}" (root would fire inside ${e.word})`);
    }
  }

  const saidMap = new Map();
  for (const e of liveOrStaged) {
    if (!e.said) continue;
    const key = e.said.trim().toLowerCase();
    const list = saidMap.get(key) || [];
    list.push(e.word);
    saidMap.set(key, list);
  }
  for (const [said, words] of saidMap.entries()) {
    if (words.length > 1) warnings.push(`Duplicate public Sent! reply "${said}" on: ${words.join(', ')}`);
  }

  for (const e of liveOrStaged) {
    if (!e.reply) {
      if (e.active) errors.push(`Live keyword "${e.word}" has no DM reply text`);
      continue;
    }
    const url = e.url || String(e.reply).match(/https?:\/\/[^\s)]+/)?.[0];
    if (!url || !url.startsWith('https://')) {
      errors.push(`Keyword "${e.word}" reply is missing an https:// URL`);
    } else if (!/[?&](via|utm_source)=/i.test(url)) {
      warnings.push(`Keyword "${e.word}" URL lacks ?utm_source= or ?via= attribution (${url})`);
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    entries,
    summary: {
      total: entries.length,
      live: entries.filter((e) => e.active).length,
      staged: entries.filter((e) => e.state === 'none' || e.state === 'prepared').length,
      off: entries.filter((e) => e.state === 'off').length,
    },
  };
}

export function markKeywordSaved(doc, rawWord) {
  const target = upper(rawWord);
  let matched = null;
  const words = (doc?.words || []).map((w) => {
    if (upper(w.word) !== target) return w;
    matched = {scope: 'post', word: target, from: w.rule || 'none', to: 'saved'};
    return {...w, rule: 'saved'};
  });
  const account = (doc?.account || []).map((w) => {
    if (upper(w.word) !== target) return w;
    matched = {scope: 'account', word: target, from: w.state || 'prepared', to: 'configured'};
    return {...w, state: 'configured'};
  });
  if (!matched) throw Error(`Keyword "${target}" not found in keywords.json`);
  return {doc: {...doc, words, account}, matched};
}

export function renderDmActivationPack({handle, generatedAt, validation}) {
  const cleanHandle = String(handle || 'yourhandle').replace(/^@/, '');
  const lines = [
    `# Comment-to-DM Activation Pack (@${cleanHandle})`,
    '',
    `> Generated \`${generatedAt}\` by \`ig-os keywords --write\``,
    `> Status: **${validation.summary.live}** live · **${validation.summary.staged}** staged · **${validation.summary.off}** off · Validation: **${validation.ok ? 'PASS' : 'FAIL'}**`,
    '',
    'For each word below, create **two** rules in Meta Business Suite → Inbox → Automations (**Instagram ON, Messenger OFF**):',
    '1. **Comment to message** (Private DM + unique Public Comment reply).',
    '2. **Keyword DM reply** (Direct message trigger).',
    '',
    'After saving and confirming after reload, flip it live with:',
    '```bash',
    'ig-os keywords --mark-saved <WORD>',
    '```',
    '',
  ];

  for (const e of validation.entries.filter((x) => x.state !== 'off')) {
    const lower = e.word.toLowerCase();
    const title = e.word.charAt(0) + lower.slice(1);
    const said = e.said || `Sent! Check your DMs for ${e.word}.`;
    lines.push(`## \`${e.word}\` (${e.active ? 'LIVE' : `staged: ${e.state}`})`);
    lines.push(`- **Caption line (once live):** Comment ${e.word} and I'll send you ${e.sends || 'the link'}.`);
    lines.push(`- **Keywords (both rules):** \`${e.word}\` / \`${lower}\` / \`${title}\``);
    lines.push(`- **Comment to message** (\`IG Comment - ${e.word}\`):`);
    lines.push(`  > ${e.reply || '(add reply)'}`);
    lines.push(`  - *Public comment reply:* \`${said}\``);
    lines.push(`- **Keyword DM** (\`IG DM - ${e.word}\`):`);
    lines.push(`  > ${e.reply || '(add reply)'}`);
    lines.push('');
  }
  return lines.join('\n');
}
