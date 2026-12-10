#!/usr/bin/env node
/**
 * Deploy the resolver Worker and wire its URL into the tool page.
 *
 *   node deploy.mjs                 deploy, then patch the page with the
 *                                   workers.dev URL wrangler reports
 *   node deploy.mjs --url=https://… skip the deploy, just wire that URL in
 *                                   (use after deploying by hand, or to point
 *                                   the page at a custom domain)
 *   node deploy.mjs --unset         put the page back on the relay fallback
 *
 * Authenticate first, once, in a terminal you can click in:
 *   npx wrangler login
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PAGE = resolve(HERE, '..', 'tools', 'facebook-video-downloader.html');

// The single line in the page that holds the resolver origin.
const API_LINE = /(\n\s*window\.FBDL_API\s*=\s*)'[^']*'(\s*;)/;

const WORKERS_DEV = /https:\/\/[a-z0-9][a-z0-9-]*\.[a-z0-9][a-z0-9-]*\.workers\.dev/gi;

function wire(url) {
  const html = readFileSync(PAGE, 'utf8');
  if (!API_LINE.test(html)) {
    console.error(`\n  Could not find "window.FBDL_API = '…';" in ${PAGE}.`);
    console.error('  Set it by hand and re-run with --url to verify.');
    process.exit(1);
  }
  const next = html.replace(API_LINE, `$1'${url}'$2`);
  if (next === html) {
    console.log(`\n  Already wired to ${url || '(relay fallback)'} — nothing to change.`);
    return;
  }
  writeFileSync(PAGE, next);
  console.log(`\n  Wired tools/facebook-video-downloader.html → ${url || '(relay fallback)'}`);
}

function currentUrl() {
  const m = readFileSync(PAGE, 'utf8').match(/window\.FBDL_API\s*=\s*'([^']*)'/);
  return m ? m[1] : null;
}

const args = process.argv.slice(2);
const urlArg = args.find((a) => a.startsWith('--url='));

if (args.includes('--unset')) {
  wire('');
  process.exit(0);
}

if (urlArg) {
  const url = urlArg.slice(6).replace(/\/+$/, '');
  if (!/^https:\/\/[^\s/]+$/.test(url)) {
    console.error(`\n  Not a valid https origin: ${url}`);
    process.exit(1);
  }
  wire(url);
  process.exit(0);
}

console.log('  Deploying fb-resolver…  (if this says you are not logged in, run: npx wrangler login)\n');

const run = spawnSync(
  process.platform === 'win32' ? 'npx.cmd' : 'npx',
  ['--yes', 'wrangler@4', 'deploy'],
  { cwd: HERE, encoding: 'utf8', shell: process.platform === 'win32' }
);

const out = `${run.stdout || ''}${run.stderr || ''}`;
process.stdout.write(out);

if (run.status !== 0) {
  console.error('\n  Deploy failed — the page was left unchanged.');
  if (/not logged in|auth token|CLOUDFLARE_API_TOKEN/i.test(out)) {
    console.error('  Authenticate first:  npx wrangler login');
    console.error('  Or export a token:   CLOUDFLARE_API_TOKEN=… node deploy.mjs');
  }
  process.exit(run.status ?? 1);
}

const found = [...new Set(out.match(WORKERS_DEV) || [])];
if (!found.length) {
  console.error('\n  Deploy succeeded but no workers.dev URL appeared in the output.');
  console.error('  Find it in the Cloudflare dashboard, then run:');
  console.error('    node deploy.mjs --url=https://fb-resolver.<subdomain>.workers.dev');
  process.exit(1);
}

wire(found[0]);
console.log(`
  Done. Next:
    1. Check the resolver answers:
         curl "${found[0]}/api/fb?url=<a public facebook video url>"
    2. Commit and push — GitHub Pages picks it up on the next build.
`);
if (currentUrl() !== found[0]) process.exit(1);
