const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const REPO = path.join(__dirname, '..');
const contentJs = fs.readFileSync(path.join(REPO, 'content.js'), 'utf8');

let pass = 0, fail = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) { pass++; console.log(`  ok   ${name}`); }
  else { fail++; console.log(`  FAIL ${name}\n         got:  ${JSON.stringify(got)}\n         want: ${JSON.stringify(want)}`); }
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  const page = await browser.newPage();
  await page.goto('file://' + path.join(__dirname, 'page.html'));

  // Stub the extension messaging surface, then load the real content script.
  await page.evaluate(() => {
    window.chrome = { runtime: { onConnect: { addListener: (fn) => { window.__onConnect = fn; } } } };
  });
  await page.evaluate(contentJs);

  // Wire a fake port exactly as chrome.tabs.connect would.
  await page.evaluate(() => {
    const msgs = [];
    window.__replies = msgs;
    const port = {
      name: 'rgxf',
      _msg: [], _dis: [],
      onMessage: { addListener: (f) => port._msg.push(f) },
      onDisconnect: { addListener: (f) => port._dis.push(f) },
      postMessage: (m) => msgs.push(m),
    };
    window.__port = port;
    window.__onConnect(port);
    // content.js registers its handler on port.onMessage; drive it from tests
    window.__send = (m) => { msgs.length = 0; port._msg.forEach((f) => f(m)); return msgs[msgs.length - 1]; };
    window.__disconnect = () => port._dis.forEach((f) => f());
  });

  const find = (pattern, flags = '') => page.evaluate(([p, f]) => window.__send({ type: 'search', pattern: p, flags: f }), [pattern, flags]);
  const nav = (delta) => page.evaluate((d) => window.__send({ type: 'nav', delta: d }), delta);
  const highlightCount = (name) => page.evaluate((n) => {
    const h = CSS.highlights.get(n);
    return h ? h.size : 0;
  }, name);
  const matchedText = () => page.evaluate(() => {
    const h = CSS.highlights.get('rgxf-all');
    return h ? [...h].map((r) => r.toString()) : [];
  });

  console.log('\ncore matching');
  check('literal match count', (await find('cat')).count, 2);
  check('matched strings', await matchedText(), ['cat', 'cat']);

  console.log('\nflags');
  check('case-insensitive count', (await find('cat', 'i')).count, 4);
  check('case-sensitive count', (await find('cat', '')).count, 2);

  console.log('\ncross-element + boundaries');
  check('match spans inline tags', (await find('Hello')).count, 1);
  check('no match across blocks', (await find('foobar')).count, 0);
  check('m flag: ^line', (await find('^line', 'm')).count, 2);
  check('s flag: dot spans newline', (await find('line1.line2', 's')).count, 1);
  check('no-s: dot stops at newline', (await find('line1.line2', '')).count, 0);

  console.log('\nexclusions');
  check('skips <script> text', (await find('inScript')).count, 0);
  check('skips display:none', (await find('hidden')).count, 0);
  check('skips <textarea>', (await find('textarea')).count, 0);

  console.log('\nregex features');
  check('alternation', (await find('sat|mat')).count, 2);
  check('char class + quantifier', (await find('[A-Z][a-z]+')).count, 3);
  check('anchored word boundary', (await find('\\bcat\\b', 'i')).count, 4);

  console.log('\nedge cases');
  check('zero-width pattern terminates', (await find('a*')).count > 0, true);
  check('invalid regex reports error', typeof (await find('(unclosed')).error, 'string');
  check('empty pattern clears', (await find('')).count, 0);

  console.log('\nhighlights + navigation');
  await find('cat', 'i');
  check('all-highlight registered', await highlightCount('rgxf-all'), 4);
  check('active-highlight registered', await highlightCount('rgxf-active'), 1);
  const start = (await nav(0)).index;
  check('next advances', (await nav(1)).index, start + 1);
  check('prev goes back', (await nav(-1)).index, start);
  const total = (await nav(0)).count;
  for (let i = 0; i < total; i++) await nav(1);
  check('wraps around full cycle', (await nav(0)).index, start);
  check('prev from 0 wraps to last', (await page.evaluate(() => { window.__send({ type: 'nav', delta: -1000000 }); return window.__send({ type: 'nav', delta: 0 }); })).index >= 0, true);

  console.log('\ncleanup');
  await page.evaluate(() => window.__disconnect());
  check('disconnect clears all-highlight', await highlightCount('rgxf-all'), 0);
  check('disconnect clears active-highlight', await highlightCount('rgxf-active'), 0);

  await browser.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
