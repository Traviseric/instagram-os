import fs from 'node:fs';
import path from 'node:path';

export const GRAPH_VERSION = 'v21.0';
export const GRAPH_BASE = `https://graph.facebook.com/${GRAPH_VERSION}`;

/** Safe atomic write with Windows EPERM/EBUSY fallback. */
export function writeFileSafe(file, content) {
  fs.mkdirSync(path.dirname(file), {recursive: true});
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, content, 'utf8');
  try {
    fs.renameSync(tmp, file);
  } catch (err) {
    if (err && ['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) {
      fs.writeFileSync(file, content, 'utf8');
      try { fs.unlinkSync(tmp); } catch { /* ignore */ }
      return;
    }
    try { fs.unlinkSync(tmp); } catch { /* ignore */ }
    throw err;
  }
}

export function readJson(file, fallback = null) {
  if (!fs.existsSync(file)) return fallback;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** Load simple KEY=VALUE lines from `<dir>/.env` without overwriting existing process.env. */
export function loadDotEnv(dir) {
  const envFile = path.join(dir, '.env');
  const out = {};
  if (!fs.existsSync(envFile)) return out;
  for (const rawLine of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    out[key] = val;
    if (process.env[key] === undefined) process.env[key] = val;
  }
  return out;
}

/** Minimal zero-dependency Meta Graph API client. */
export function createGraphClient(accessToken, {fetchImpl = fetch} = {}) {
  const token = String(accessToken || '').trim();
  if (!token) throw Error('Missing META_ACCESS_TOKEN');

  return async function graph(method, endpoint, params = {}) {
    const clean = String(endpoint || '').replace(/^\/+/, '');
    const url = new URL(`${GRAPH_BASE}/${clean}`);
    const bodyParams = new URLSearchParams();

    if (method === 'GET') {
      url.searchParams.set('access_token', token);
      for (const [k, v] of Object.entries(params)) {
        if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
      }
      const res = await fetchImpl(url, {method: 'GET', signal: AbortSignal.timeout(20000)});
      const json = await res.json();
      if (!res.ok || json?.error) {
        throw Error(json?.error?.message || `Meta Graph GET ${clean} HTTP ${res.status}`);
      }
      return json;
    }

    bodyParams.set('access_token', token);
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null) bodyParams.set(k, String(v));
    }
    const res = await fetchImpl(url, {
      method,
      headers: {'content-type': 'application/x-www-form-urlencoded'},
      body: bodyParams,
      signal: AbortSignal.timeout(30000),
    });
    const json = await res.json();
    if (!res.ok || json?.error) {
      throw Error(json?.error?.message || `Meta Graph ${method} ${clean} HTTP ${res.status}`);
    }
    return json;
  };
}
