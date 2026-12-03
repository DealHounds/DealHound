import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function log(...args) {
  console.log(new Date().toISOString().slice(11, 19), ...args);
}

/** fetch() with a timeout and retries on 429 / 5xx / network errors. */
export async function fetchJSON(url, opts = {}, { retries = 3, timeoutMs = 20000 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(timeoutMs) });
      const text = await res.text();
      let body;
      try { body = text ? JSON.parse(text) : {}; } catch { body = { raw: text }; }
      if (res.ok) return body;
      const err = new Error(`HTTP ${res.status} from ${new URL(url).host}: ${summarize(body)}`);
      err.status = res.status;
      err.body = body;
      if (res.status !== 429 && res.status < 500) throw err; // not retryable
      lastErr = err;
    } catch (e) {
      if (e.status && e.status !== 429 && e.status < 500) throw e;
      lastErr = e;
    }
    if (attempt < retries) await sleep(1500 * 2 ** attempt);
  }
  throw lastErr;
}

function summarize(body) {
  const s = JSON.stringify(body?.errors ?? body?.error ?? body?.message ?? body);
  return (s || '').slice(0, 300);
}

export function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

export function writeJSON(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file); // atomic, so the site never reads a half-written file
}

export const round2 = (n) => Math.round(n * 100) / 100;

export function toNumber(v) {
  if (v === null || v === undefined || v === '') return NaN;
  if (typeof v === 'number') return v;
  return Number(String(v).replace(/[^0-9.\-]/g, ''));
}

export function requireEnv(names, source) {
  const missing = names.filter((n) => !process.env[n]);
  if (missing.length) throw new Error(`${source}: missing ${missing.join(', ')} in .env`);
}
