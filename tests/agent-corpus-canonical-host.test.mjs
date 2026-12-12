// Every worldmonitor.app URL we publish to agents and crawlers must name the
// host that actually serves it.
//
// The apex `worldmonitor.app` 301s to `www` through a Cloudflare Dynamic
// Redirect rule whose exemption list is documented in ARCHITECTURE.md §2 and is
// load-bearing: `/.well-known/*`, `/robots.txt`, `/security.txt`, `/mcp`,
// `/mcp/*` and `/oauth/*` are served on the apex and must NEVER be rewritten to
// www — dropping `/mcp*` breaks every apex-URL MCP client, and dropping
// `/oauth/*` turns a registration POST into a GET and kills it with 405
// (#4938). Everything else redirects.
//
// #7660 measured the cost: 26 of the 76 World Monitor URLs in llms.txt and
// llms-full.txt were apex, so 34% of our AI-facing link surface taught crawlers
// a redirecting URL, and Google fetches these files. Search Console's "Page
// with redirect" bucket was rising through 1,271 at the time. This file is the
// build assertion that issue asked for, widened from the two llms files to the
// whole published corpus because the same pattern was in all of it.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MCP_CANONICAL_ENDPOINT } from '../shared/mcp-host-policy.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = join(ROOT, 'public');

// Paths the Cloudflare rule exempts — apex is correct and required for these.
const APEX_SERVED = [
  /^\/mcp(?:\/|$)/,
  /^\/oauth\//,
  /^\/\.well-known\//,
  /^\/robots\.txt$/,
  /^\/security\.txt$/,
  /^\/auth\.md$/,
];

// Bare-origin apex strings that are identifiers, not links. OAuth issuer,
// authorization-server, and protected-resource identifiers are compared
// byte-for-byte by clients, so rewriting them to www breaks the flow they
// document; world-monitor.md's brand table names the apex precisely because it
// is describing the apex.
const APEX_IDENTIFIERS = [/"(?:issuer|resource)":/, /^\| Apex domain \|/];
const APEX_IDENTIFIER_ARRAY = /"authorization_servers":\s*\[$/;

// public/blog and public/pro are BUILD OUTPUT — scanning them would report the
// same defect twice and cannot be fixed there. Their sources are scanned
// instead: BLOG_SOURCE_DIR below is the Astro content the blog is built from,
// and it is crawlable HTML at www.worldmonitor.app/blog/* with its own sitemap
// in robots.www.txt, so its host hygiene is this guard's job too. (An earlier
// version of this comment claimed the blog was covered by its own suite; it is
// not — blog-conversion-links only pins two product-URL constants.)
const SKIP_DIRS = new Set(['blog', 'pro', 'node_modules']);
const SCANNED_EXTENSIONS = /\.(?:txt|md|json|yaml|yml|xml)$/;
// `.well-known` documents are served extensionless by RFC 8615 convention
// (`/.well-known/api-catalog` is a linkset of 12 published URLs), so the
// extension filter would silently skip exactly the discovery surface this
// guard exists to protect.
const WELL_KNOWN_DIR = join(PUBLIC_DIR, '.well-known');
// A key-distribution record, not a document of links.
const NOT_A_DOCUMENT = new Set([join(WELL_KNOWN_DIR, 'mcp-registry-auth')]);

// Matches the origin plus its path, stopping before markdown/prose delimiters
// so a trailing sentence period is not read as part of the path.
const APEX_URL_RE = /https:\/\/worldmonitor\.app(\/[^\s)"'`<>,;\\]*)?/g;

function scanFiles(dir, acc = []) {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      scanFiles(full, acc);
      continue;
    }
    if (NOT_A_DOCUMENT.has(full)) continue;
    if (SCANNED_EXTENSIONS.test(entry) || full.startsWith(WELL_KNOWN_DIR)) acc.push(full);
  }
  return acc;
}

function apexOffenders() {
  const offenders = [];
  for (const file of [...scanFiles(PUBLIC_DIR)]) {
    const rel = relative(ROOT, file);
    const lines = readFileSync(file, 'utf-8').split('\n');
    lines.forEach((line, index) => {
      for (const match of line.matchAll(APEX_URL_RE)) {
        const path = match[1] ?? '';
        if (path && APEX_SERVED.some((re) => re.test(path))) continue;
        if (!path && APEX_IDENTIFIERS.some((re) => re.test(line.trim()))) continue;
        if (!path && APEX_IDENTIFIER_ARRAY.test(lines[index - 1]?.trim() ?? '')) continue;
        offenders.push({ file: rel, line: index + 1, url: match[0] });
      }
    });
  }
  return offenders;
}

describe('published agent corpus names the serving host (#7660)', () => {
  it('publishes no apex URL that redirects to www', () => {
    const offenders = apexOffenders();
    assert.deepEqual(
      offenders,
      [],
      'these published URLs 301 to www, so every crawler and agent that follows ' +
        'them spends a fetch on a redirect and lands in Search Console\'s "Page ' +
        'with redirect" bucket:\n' +
        offenders.map((o) => `  ${o.file}:${o.line}  ${o.url}`).join('\n')
    );
  });

  // The inverse direction. The apex scan above cannot see a www URL at all, so
  // on its own it would stay green while a sweep quietly moved the MCP
  // endpoint or an OAuth path onto www — the failure that breaks apex-URL MCP
  // clients and turns a registration POST into a GET (#4938).
  //
  // Scoped to the families where the host IS the identity. `/robots.txt` is
  // per-host by definition, and `/.well-known/*` documents answer 200 on both
  // hosts, so a www link to those is a mild canonical preference, not a
  // defect — banning them outright would fail on correct pre-existing links.
  it('never publishes an apex-identity path on www', () => {
    // A real URL delimiter, not \b: `/mcp-server.md` is an ordinary www page.
    const APEX_IDENTITY_PATHS = [
      { label: 'the MCP endpoint', re: /https:\/\/www\.worldmonitor\.app\/mcp(?=[/?#)\s"'`]|$)/ },
      { label: 'an OAuth endpoint', re: /https:\/\/www\.worldmonitor\.app\/oauth\// },
    ];
    const offenders = [];
    for (const file of [...scanFiles(PUBLIC_DIR)]) {
      const body = readFileSync(file, 'utf-8');
      for (const { label, re } of APEX_IDENTITY_PATHS) {
        body.split('\n').forEach((line, index) => {
          if (re.test(line)) offenders.push(`  ${relative(ROOT, file)}:${index + 1}  ${label}`);
        });
      }
    }
    assert.deepEqual(
      offenders,
      [],
      'these are served on the apex and their host is part of their identity — ' +
        'www breaks apex-URL MCP clients and turns an OAuth registration POST into a GET (#4938):\n' +
        offenders.join('\n')
    );
  });

  it('keeps the apex-served discovery paths on the apex', () => {
    const card = JSON.parse(readFileSync(join(PUBLIC_DIR, '.well-known/mcp/server-card.json'), 'utf-8'));
    assert.equal(card.url, 'https://worldmonitor.app/mcp');
    assert.equal(card.transport.endpoint, 'https://worldmonitor.app/mcp');
    // The identifier clients compare is the one the connect-time challenge
    // names: the path-scoped document for /mcp (RFC 9728 §3.1), on the apex.
    assert.equal(
      card.authentication.resource,
      'https://worldmonitor.app/mcp',
      'the OAuth protected-resource identifier is compared byte-for-byte by clients'
    );
    assert.deepEqual(
      card.authentication.authorization_servers,
      ['https://worldmonitor.app'],
      'the OAuth authorization-server identifier must stay on the resource origin'
    );

    // The other half of the same identity pair, and the one #4938 was about.
    const authGuide = readFileSync(join(PUBLIC_DIR, 'auth.md'), 'utf-8');
    assert.match(
      authGuide,
      /"issuer": "https:\/\/worldmonitor\.app"/,
      'the OAuth issuer is compared byte-for-byte by clients'
    );
  });

  // The same defect, one surface over: a published Mintlify page is crawlable
  // HTML, so an apex link in its prose is another redirect Googlebot pays for.
  // Fenced code is exempt on purpose — a fence quotes what the runtime actually
  // emits (an API response body's `upgradeUrl`, a CORS `Origin:` header), and
  // rewriting those would make the documentation wrong rather than better.
  it('scans the files the issue named', () => {
    // Guards the scanner itself: a glob or extension change that silently
    // stopped covering the corpus would make this suite pass vacuously.
    const scanned = new Set(
      [...scanFiles(PUBLIC_DIR)].map((f) => relative(ROOT, f).split(sep).join('/'))
    );
    for (const required of [
      'public/api/llms.txt',
      'public/developers/llms.txt',
      'public/agents.md',
      'public/world-monitor.md',
      'public/plugin.json',
      'public/agent.txt',
      'public/.well-known/ai-catalog.json',
      'public/.well-known/mcp/server-card.json',
      'public/.well-known/agent-skills/index.json',
      'public/.well-known/api-catalog',
      'public/.well-known/agent-card.json',
    ]) {
      assert.ok(scanned.has(required), `${required} must be covered by the apex scan`);
    }
  });
});

// #9722: production answers every MCP transport request on an alias host
// (`www`, `api`, the variant subdomains) with HTTP 410
// `canonical_endpoint_required`, `/api/mcp` on the apex 301s onto www and
// lands on the same 410, and `/mcp/` is a 404. A connector configured from any
// of those never connects. The scans above only see apex URLs and www `/mcp`
// inside public/ and the blog; the onboarding surfaces people actually copy
// from (docs code fences, README, skills, the CLI and SDK defaults, the
// in-app settings modal, the welcome page, the registry manifests, the
// homepage Link header) were unguarded.
describe('every published MCP endpoint is the canonical one (#9722)', () => {
  const PUBLISHED_ROOTS = [
    'public',
    'src',
    'README.md',
  ];
  const SOURCE_EXTENSIONS = /\.(?:txt|md|mdx|json|yaml|yml|xml|html|ts|tsx|js|mjs|go|py|rb|rs)$/;
  const SKIP = new Set([...SKIP_DIRS, 'generated']);

  function walk(path, acc) {
    if (!existsSync(path)) return acc;
    if (statSync(path).isDirectory()) {
      for (const entry of readdirSync(path)) {
        if (SKIP.has(entry) || /[._]test\./.test(entry) || entry === '__tests__') continue;
        walk(join(path, entry), acc);
      }
    } else if (SOURCE_EXTENSIONS.test(path) || path.startsWith(WELL_KNOWN_DIR)) {
      if (!NOT_A_DOCUMENT.has(path)) acc.push(path);
    }
    return acc;
  }

  const files = [
    ...new Set([...PUBLISHED_ROOTS.flatMap((root) => walk(join(ROOT, root), []))]),
  ];

  // Any worldmonitor.app host, `/mcp` or `/api/mcp` as the whole first path
  // segment (so `/mcp-server.md` and `/mcp-grant` are other pages), through
  // the next delimiter. A sentence-final period is prose, not path; a period
  // just inside a closing quote is part of the quoted URL.
  const MCP_URL_RE = /https?:\/\/(?:[a-z0-9-]+\.)*worldmonitor\.app(?::\d+)?(?:\/api)?\/mcp(?![\w-]|\.\w)[^\s)"'`<>,;\\&]*/gi;
  const QUOTE = /["'`\\]/;
  // A Link-header anchor is resolved against the page that sent it. Every page
  // carrying the discovery header is served on www, so `anchor="/mcp"` names
  // https://www.worldmonitor.app/mcp, which answers 410.
  const RELATIVE_MCP_ANCHOR_RE = /anchor=\\?"\/(?:api\/)?mcp\/?\\?"/g;

  function offenders(sources) {
    const found = [];
    for (const [label, body] of sources) {
      body.split('\n').forEach((line, index) => {
        for (const match of line.matchAll(MCP_URL_RE)) {
          const quoted = QUOTE.test(line[match.index + match[0].length] ?? '');
          const url = quoted ? match[0] : match[0].replace(/\.+$/, '');
          if (url !== MCP_CANONICAL_ENDPOINT) found.push(`  ${label}:${index + 1}  ${url}`);
        }
        for (const match of line.matchAll(RELATIVE_MCP_ANCHOR_RE)) {
          found.push(`  ${label}:${index + 1}  ${match[0]} (resolves against the www page)`);
        }
      });
    }
    return found;
  }

  it('rejects each non-canonical form and accepts the canonical one', () => {
    const planted = [
      'https://www.worldmonitor.app/mcp',
      'https://api.worldmonitor.app/mcp',
      'https://worldmonitor.app/api/mcp',
      'https://www.worldmonitor.app/api/mcp',
      'https://worldmonitor.app/mcp/',
      'http://worldmonitor.app/mcp',
      'https://worldmonitor.app:8443/mcp',
    ];
    for (const url of planted) {
      assert.equal(offenders([['planted', `Add "${url}" as a connector.`]]).length, 1, url);
    }
    assert.equal(offenders([['planted', `"url": "${MCP_CANONICAL_ENDPOINT}."`]]).length, 1, 'period inside a quoted URL');
    assert.equal(offenders([['planted', 'Link: </x>; anchor="/mcp"']]).length, 1);
    assert.equal(offenders([['planted', String.raw`"value": "</x>; anchor=\"/mcp\""`]]).length, 1);
    for (const ok of [
      `Use ${MCP_CANONICAL_ENDPOINT}.`,
      `"url": "${MCP_CANONICAL_ENDPOINT}"`,
      `&quot;${MCP_CANONICAL_ENDPOINT}&quot;`,
      'https://www.worldmonitor.app/mcp-server.md',
      'https://worldmonitor.app/mcp-grant?nonce=1',
      'https://worldmonitor.app/.well-known/mcp/server-card.json',
      'https://www.worldmonitor.app/docs/mcp',
      'anchor="/docs/mcp"',
    ]) {
      assert.deepEqual(offenders([['planted', ok]]), [], ok);
    }
  });
});
