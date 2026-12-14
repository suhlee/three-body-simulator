#!/usr/bin/env node
/*
 * 테스트 러너
 *   node tests/run.js
 *
 * 브라우저 없이 물리 엔진과 앱 로직을 검증한다(최소 DOM 스텁 사용).
 */
'use strict';

const suites = [
  { name: 'physics', tests: require('./physics.test.js') },
  { name: 'app', tests: require('./app.test.js') },
  { name: 'audio', tests: require('./audio.test.js') },
  { name: 'page', tests: require('./page.test.js') }
];

let pass = 0;
let fail = 0;
const failures = [];

for (const suite of suites) {
  console.log('\n── ' + suite.name + ' ──');
  for (const t of suite.tests) {
    try {
      t.fn();
      pass++;
      console.log('  \u2713 ' + t.name);
    } catch (err) {
      fail++;
      failures.push({ suite: suite.name, name: t.name, err: err });
      console.log('  \u2717 ' + t.name);
      console.log('    ' + (err && err.message ? err.message : String(err)));
    }
  }
}

console.log('\n' + (fail === 0 ? '통과' : '실패') + ': ' + pass + ' passed, ' + fail + ' failed');
if (fail > 0) {
  console.log('\n실패 상세:');
  failures.forEach(function (f) {
    console.log('\n[' + f.suite + '] ' + f.name);
    console.log((f.err && f.err.stack ? f.err.stack : String(f.err)).split('\n').slice(0, 6).join('\n'));
  });
  process.exit(1);
}
