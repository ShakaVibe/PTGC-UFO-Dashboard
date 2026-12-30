/* Precompile the site's JSX into a publishable directory (_site/) using the pinned
   @babel/standalone@7.26.4 (AUD-16 / CL-P1-2). Source HTML/JSX in the repo stays untouched so
   local editing and source-mode harness/calculator tests keep working.
   Usage: node build-site.js [outDir]   (default: ../../_site)
   Exits 1 on any compile, syntax, or post-build assertion error so CI never publishes a broken page. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const Babel = require('@babel/standalone');

const ROOT = process.env.ROOT_DIR ? path.resolve(process.env.ROOT_DIR) : path.resolve(__dirname, '..', '..');
const OUT = path.resolve(process.argv[2] || path.join(ROOT, '_site'));

// Never delete the source tree or any directory containing it.
const rootFromOut = path.relative(OUT, ROOT);
if (rootFromOut === '' || (!rootFromOut.startsWith('..' + path.sep) && rootFromOut !== '..' && !path.isAbsolute(rootFromOut))) {
  console.error('BUILD-SITE FAILED: output directory is the source root or contains it: ' + OUT);
  process.exit(1);
}

const BABEL_CDN_RE = /^[ \t]*<script\b[^>]*src=["']https:\/\/unpkg\.com\/@babel\/standalone@[^"']*["'][^>]*><\/script>[ \t]*\r?\n?/gm;
const BABEL_TAG_RE = /<script\b([^>]*)type=["']text\/babel["']([^>]*)>([\s\S]*?)<\/script>/g;
const PLAIN_SCRIPT_RE = /<script(?![^>]*\b(?:src|type)=)[^>]*>([\s\S]*?)<\/script>/g;

const DATA_EXCLUDE = new Set([
  'ufo-ptgc-burns-cache.json',
  'swap-volume-cache.json',
  'top-stakers-cache.json',
]);

const sha8 = (s) => crypto.createHash('sha256').update(s, 'utf8').digest('hex').slice(0, 8);

const parsePresets = (attrs) => {
  const m = attrs.match(/\bdata-presets=["']([^"']+)["']/);
  if (!m) return ['react'];
  return m[1].split(',').map((s) => s.trim()).filter(Boolean);
};

const compileJsx = (code, presets, filename) => {
  const t0 = Date.now();
  const out = Babel.transform(code, { presets, filename });
  if (!out || typeof out.code !== 'string' || !out.code.trim()) {
    throw new Error(`Empty Babel output for ${filename}`);
  }
  // Verify the emitted JS parses cleanly as a classic browser script.
  new vm.Script(out.code, { filename });
  return { code: out.code, ms: Date.now() - t0, hash: sha8(out.code) };
};

try {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(path.join(OUT, 'data'), { recursive: true });

  // 1. Copy static root assets. Keep raw *.jsx for visitors with previously cached HTML.
  const rootEntries = fs.readdirSync(ROOT, { withFileTypes: true });
  const htmlFiles = [];
  for (const ent of rootEntries) {
    if (!ent.isFile()) continue;
    const name = ent.name;
    if (name.endsWith('.html')) {
      htmlFiles.push(name);
    } else if (
      name.endsWith('.css') ||
      name.endsWith('.jsx') ||
      name.endsWith('.png') ||
      name === 'robots.txt' ||
      name === 'sitemap.xml'
    ) {
      fs.copyFileSync(path.join(ROOT, name), path.join(OUT, name));
    }
  }
  htmlFiles.sort();

  // Copy logos/ recursively.
  if (fs.existsSync(path.join(ROOT, 'logos'))) {
    fs.cpSync(path.join(ROOT, 'logos'), path.join(OUT, 'logos'), { recursive: true });
  }

  // Copy data/*.json (maxdepth 1), excluding burn archives and generator caches.
  if (fs.existsSync(path.join(ROOT, 'data'))) {
    for (const ent of fs.readdirSync(path.join(ROOT, 'data'), { withFileTypes: true })) {
      if (!ent.isFile() || !ent.name.endsWith('.json')) continue;
      if (ent.name.startsWith('ptgc-burns-') || DATA_EXCLUDE.has(ent.name)) continue;
      fs.copyFileSync(path.join(ROOT, 'data', ent.name), path.join(OUT, 'data', ent.name));
    }
  }

  // Cache compiled external .jsx files (e.g. h2-header.jsx shared by calculators.html & portfolio.html).
  const externalCache = new Map();
  let compiledCount = 0;

  // 2. Transform every root HTML file.
  for (const name of htmlFiles) {
    const srcPath = path.join(ROOT, name);
    const src = fs.readFileSync(srcPath, 'utf8');
    const matches = [...src.matchAll(BABEL_TAG_RE)];

    if (matches.length === 0) {
      if (/<script\b[^>]*@babel\/standalone/i.test(src)) {
        throw new Error(`${name}: loads @babel/standalone but has no text/babel scripts`);
      }
      for (const m of src.matchAll(PLAIN_SCRIPT_RE)) {
        new vm.Script(m[1], { filename: `${name} inline script` });
      }
      fs.writeFileSync(path.join(OUT, name), src, 'utf8');
      console.log(name.padEnd(18), 'copied (plain JS/HTML)');
      continue;
    }

    // Drop @babel/standalone CDN tag.
    let cdnRemoved = 0;
    let html = src.replace(BABEL_CDN_RE, () => { cdnRemoved++; return ''; });
    if (cdnRemoved === 0) {
      throw new Error(`${name}: expected @babel/standalone script tag not found`);
    }

    const baseName = name.replace(/\.html$/, '');
    let inlineIdx = 0;
    const inlineTotal = matches.filter((m) => !/\bsrc=/.test(m[1] + m[2])).length;

    html = html.replace(BABEL_TAG_RE, (full, before, after, body) => {
      const attrs = before + ' ' + after;
      const presets = parsePresets(attrs);
      const srcMatch = attrs.match(/\bsrc=["']([^"']+)["']/);

      if (srcMatch) {
        const rawSrc = srcMatch[1];
        const cleanSrc = rawSrc.split('?')[0];
        const extPath = path.join(ROOT, cleanSrc);
        if (!fs.existsSync(extPath)) {
          throw new Error(`${name}: referenced Babel script not found: ${cleanSrc}`);
        }
        const cacheKey = `${cleanSrc}|${presets.join(',')}`;
        let entry = externalCache.get(cacheKey);
        if (!entry) {
          const extCode = fs.readFileSync(extPath, 'utf8');
          const res = compileJsx(extCode, presets, cleanSrc);
          const outJsName = cleanSrc.replace(/\.jsx?$/, '') + '.compiled.js';
          fs.writeFileSync(path.join(OUT, outJsName), res.code, 'utf8');
          entry = { outJsName, hash: res.hash, bytes: res.code.length, ms: res.ms };
          externalCache.set(cacheKey, entry);
          compiledCount++;
          console.log(cleanSrc.padEnd(18), '->', outJsName.padEnd(24), String(res.code.length).padStart(8), 'bytes', `(${res.ms} ms, v=${res.hash})`);
        }
        return `<script defer src="${entry.outJsName}?v=${entry.hash}"></script>`;
      }

      inlineIdx++;
      const outJsName = inlineTotal > 1 ? `${baseName}.compiled.${inlineIdx}.js` : `${baseName}.compiled.js`;
      const res = compileJsx(body, presets, `${name}#${inlineIdx}`);
      fs.writeFileSync(path.join(OUT, outJsName), res.code, 'utf8');
      compiledCount++;
      console.log(name.padEnd(18), '->', outJsName.padEnd(24), String(res.code.length).padStart(8), 'bytes', `(${res.ms} ms, v=${res.hash})`);
      return `<script defer src="${outJsName}?v=${res.hash}"></script>`;
    });

    // Fail-closed post-build checks on the emitted HTML.
    if (/text\/babel/i.test(html)) {
      throw new Error(`${name}: text/babel still present in compiled HTML`);
    }
    if (/@babel\/standalone/i.test(html)) {
      throw new Error(`${name}: @babel/standalone still present in compiled HTML`);
    }
    for (const m of html.matchAll(PLAIN_SCRIPT_RE)) {
      new vm.Script(m[1], { filename: `${name} plain inline script` });
    }

    fs.writeFileSync(path.join(OUT, name), html, 'utf8');
  }

  console.log(`build-site ok: ${compiledCount} JSX bundle(s) precompiled into ${OUT}`);
} catch (err) {
  console.error('BUILD-SITE FAILED:', err && err.message ? err.message : err);
  fs.rmSync(OUT, { recursive: true, force: true });
  process.exit(1);
}
