const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const appRoot = path.resolve(__dirname, '..');
const readApp = file => fs.readFileSync(path.resolve(appRoot, file), 'utf8');
const source = readApp(process.env.PVM_TEST_HTML || 'src/index.template.html');

test('the informational footer and local badge share the 820px breakpoint', () => {
  const css = source.match(/<style>([\s\S]*?)<\/style>/)[1];
  assert.match(css, /@media\s*\(max-width:\s*820px\)\s*\{\s*\[data-bk-footer\],\s*\.local-badge\s*\{\s*display:\s*none/);
  assert.doesNotMatch(css, /main\s*>\s*footer\.footer/);
});

test('the footer and end of Help share the build version and the app license', () => {
  const version = JSON.parse(readApp('app.config.json').replace(/^\uFEFF/, '')).version;
  const license = JSON.parse(readApp('src/app-info.json').replace(/^\uFEFF/, '')).license;
  const footer = source.match(/<footer\b[^>]*data-bk-footer[\s\S]*?<\/footer>/)[0];
  const help = source.match(/<dialog\b[^>]*data-bk-panel="help"[\s\S]*?<\/dialog>/)[0];
  const compiled = !source.includes('<!--BK:VERSION-->');
  const expected = compiled ? version : '<!--BK:VERSION-->';
  assert.equal((source.match(/<details [^>]*data-bk-about\b/g) || []).length, 1);
  assert.doesNotMatch(source, /id="(?:versionBadge|helpVersion)"/);
  assert.ok(footer.includes('v' + expected));
  assert.ok(footer.includes(compiled ? license : '<!--BK:LICENSE-->'));
  assert.ok(help.includes('data-version="' + expected + '"'));
  assert.ok(help.includes('>' + expected + '</dd>'));
  assert.equal((help.match(/data-built="/g) || []).length, 1);
  assert.match(help, /data-bk-license\b[\s\S]*data-bk-copy\b/);
  assert.match(help, /<\/details>\s*(?:<!--[^>]*-->\s*)?(?:<\/div>\s*)*(?:<!--[^>]*-->\s*)?<\/dialog>$/);
  assert.equal((help.match(/id="dependencyCount"/g) || []).length, 1);
});
