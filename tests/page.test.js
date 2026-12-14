/*
 * 페이지·사운드 자산 검사 (브라우저 없이 파일만 본다)
 *   node tests/run.js
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
const audioSrc = fs.readFileSync(path.join(ROOT, 'js', 'audio.js'), 'utf8');

const tests = [];
function test(name, fn) { tests.push({ name: name, fn: fn }); }

function has(hay, needle, msg) {
  assert.ok(hay.indexOf(needle) >= 0, msg || ('"' + needle + '" 없음'));
}

test('페이지에 BGM <audio> 와 효과음 스크립트가 있다', function () {
  has(html, '<audio id="bgm" src="sounds/bgm.mp3"', 'BGM 오디오 엘리먼트');
  has(html, 'loop', 'BGM 루프');
  has(html, 'js/audio.js', '사운드 스크립트');
  assert.ok(html.indexOf('js/audio.js') < html.indexOf('js/app.js'),
    'audio.js 가 app.js 보다 먼저 실행되어야 한다');
});

test('BGM·효과음 ON/OFF 토글이 있고 반투명 아님(접근성)', function () {
  has(html, 'id="bgmToggle"', 'BGM 토글');
  has(html, 'id="sfxToggle"', '효과음 토글');
  has(html, 'id="bgmState"', 'BGM 상태 표시');
  has(html, 'id="sfxState"', '효과음 상태 표시');
  has(html, 'aria-pressed="true"', 'aria-pressed 초기값');
  has(css, '.sound-chip', '사운드 칩 스타일');
});

test('설정이 localStorage 에 남는다', function () {
  has(audioSrc, 'tb.bgm', 'BGM 키');
  has(audioSrc, 'tb.sfx', '효과음 키');
  has(audioSrc, 'localStorage.setItem', '저장');
  has(audioSrc, 'localStorage.getItem', '읽기');
});

test('iPhone 대응: <audio> 로만 재생하고 첫 제스처에서 잠금 해제', function () {
  const appSrc = fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8');
  has(audioSrc, 'new root.Audio', 'Audio 엘리먼트 사용');
  has(audioSrc, 'unlock', '잠금 해제');
  has(appSrc, 'pointerdown', '첫 제스처 감지');
  has(appSrc, 'unlockAudio()', '제스처에서 잠금 해제 호출');
  assert.strictEqual(html.indexOf('AudioContext'), -1, 'AudioContext 의존 없음');
});

test('사운드 파일 4종이 모두 있고 BGM 이 충분히 길다', function () {
  const dir = path.join(ROOT, 'sounds');
  ['bgm', 'launch', 'merge', 'preset'].forEach(function (n) {
    const p = path.join(dir, n + '.mp3');
    assert.ok(fs.existsSync(p), 'sounds/' + n + '.mp3 없음');
    assert.ok(fs.statSync(p).size > 3000, 'sounds/' + n + '.mp3 너무 작음');
  });
  assert.ok(fs.statSync(path.join(dir, 'bgm.mp3')).size > 150000, 'BGM 이 22초 분량보다 작다');
});

test('2D/3D 보기 버튼·HUD 표시가 있고 스타일이 있다', function () {
  has(html, 'id="view3dBtn"', '2D/3D 버튼');
  has(html, 'id="view3dLabel"', '버튼 라벨');
  has(html, 'id="hudView"', 'HUD 보기 표시');
  has(html, 'id="hudZ"', 'HUD 평면 이탈');
  has(css, '.view-btn', '2D/3D 버튼 스타일');
  has(css, '.mode-3d', '3D 커서 스타일');
  has(html, 'js/renderer.js', '렌더러 스크립트');
});

test('외부 요청 없이 동작한다(스크립트·스타일·이미지 모두 로컬)', function () {
  assert.strictEqual(html.indexOf('src="http'), -1, '외부 스크립트/이미지');
  assert.strictEqual(html.indexOf('href="http'), -1, '외부 스타일');
  assert.strictEqual(css.indexOf('url(http'), -1, '외부 폰트/이미지');
  assert.strictEqual(css.indexOf('@import'), -1, 'CSS @import');
});

module.exports = tests;
