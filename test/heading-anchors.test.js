const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'script.js'), 'utf8');

const extract = (startMarker, endMarker) => {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  assert.ok(start !== -1 && end !== -1, `missing ${startMarker}`);
  return source.slice(start, end);
};

const sluggerSource = extract('const HEADING_SLUG_STRIP', 'const addHeadingIds');
const context = {};
vm.createContext(context);
vm.runInContext(`${sluggerSource}\nthis.createHeadingSlugger = createHeadingSlugger;`, context);

test('heading slugs match GitHub anchors used by guitar-stats.md', () => {
  const slugger = context.createHeadingSlugger();
  assert.equal(slugger.slug('Electric (10)'), 'electric-10');
  assert.equal(slugger.slug('$40 Pawn Shop Guitar'), '40-pawn-shop-guitar');
  assert.equal(slugger.slug("Gibson Les Paul Studio '50s Tribute"), 'gibson-les-paul-studio-50s-tribute');
  assert.equal(slugger.slug('Fender Highway One Telecaster'), 'fender-highway-one-telecaster');
  assert.equal(slugger.slug('foo_bar-baz'), 'foo_bar-baz');
});

test('repeated headings get -1, -2 suffixes like GitHub', () => {
  const slugger = context.createHeadingSlugger();
  assert.equal(slugger.slug('Repeat'), 'repeat');
  assert.equal(slugger.slug('Repeat'), 'repeat-1');
  assert.equal(slugger.slug('Repeat'), 'repeat-2');
  assert.equal(slugger.slug('Repeat 1'), 'repeat-1-1');
});

test('reserved custom ids are not reused', () => {
  const slugger = context.createHeadingSlugger();
  slugger.reserve('custom');
  assert.equal(slugger.slug('custom'), 'custom-1');
});

test('HTML export omits <base> so #fragment links stay in the exported file', () => {
  const build = extract('const buildStandaloneHtml = () => {', 'const rerenderCurrentDocument');
  assert.ok(!build.includes('<base'));
  assert.ok(build.includes('makeExportUrlsAbsolute(exportRoot, baseHref)'));
});

test('export URL resolver keeps #fragment links and absolutizes relative paths', () => {
  const resolverSource = extract('const RELATIVE_URL_ATTRIBUTES', 'const buildStandaloneHtml');
  const ctx = { URL };
  vm.createContext(ctx);
  vm.runInContext(`${resolverSource}\nthis.resolveExportUrl = resolveExportUrl; this.resolveExportSrcset = resolveExportSrcset; this.resolveExportCssUrls = resolveExportCssUrls;`, ctx);
  const base = 'file:///home/elink/docs/';
  assert.equal(ctx.resolveExportUrl('#section', base), '#section');
  assert.equal(ctx.resolveExportUrl('pic.png', base), 'file:///home/elink/docs/pic.png');
  assert.equal(ctx.resolveExportUrl('https://example.com/a.png', base), 'https://example.com/a.png');
  assert.equal(ctx.resolveExportSrcset('pic.png 1x, sub/pic2.png 2x', base), 'file:///home/elink/docs/pic.png 1x, file:///home/elink/docs/sub/pic2.png 2x');
  assert.equal(ctx.resolveExportCssUrls('background: url(bg.png)', base), 'background: url(file:///home/elink/docs/bg.png)');
  assert.equal(ctx.resolveExportCssUrls('fill: url(#gradient)', base), 'fill: url(#gradient)');
});
