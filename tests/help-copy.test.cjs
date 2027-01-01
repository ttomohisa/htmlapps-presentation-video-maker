const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const removed = [
  "閉じるボタン、Escキー、または枠外のクリックで閉じます。",
  "Use the Close button, Esc, or a click outside the dialog to close it.",
  "ヘルプ内をスクロールして最後まで読めます。開いている間は背景ページがスクロールしません。",
  "Scroll inside Help to read to the end. The background page does not scroll while Help is open. "
];
const template = path.join(root, 'src/index.template.html');
const htmlPath = path.resolve(process.env.PVM_TEST_HTML || template);
const files = [htmlPath];
if (htmlPath === template) files.push(path.join(root, 'presentation-video-maker.html'));
for (const file of files) {
  test(`${file}: user help omits implementation commentary`, () => {
    const html = fs.readFileSync(file, 'utf8');
    for (const text of removed) assert.ok(!html.includes(text), `Remove implementation copy from ${file}`);
  });
}
