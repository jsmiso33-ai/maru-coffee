// GitHub Pages용 후처리.
// · 404.html: 모르는 경로로 직접 들어와도 SPA가 뜨게 한다 (상태 코드는 404).
// · 공개 고정 페이지(개인정보처리방침 등)는 실제 폴더로 복사해 200으로 응답하게 한다
//   — 구글 OAuth 동의 화면 검사처럼 상태 코드를 보는 크롤러를 위해.
// · 카카오톡 등에 링크를 보냈을 때 탭마다 알맞은 제목·설명이 뜨도록 og 태그를 바꿔 넣는다.
// · sw.js: 빌드 결과물 목록으로 서비스 워커(PWA 오프라인 캐시)를 만든다.
import { copyFileSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative } from 'node:path';

// 경로: [미리보기 제목, 설명]
const STATIC_ROUTES = {
  privacy: ['개인정보처리방침 · MARU', '마루 웹사이트가 어떤 정보를 왜 쓰는지 설명합니다.'],
  activities: ['활동 · MARU', '모임 일정과 그날 마신 원두를 모아 봐요.'],
  notes: ['테이스팅 노트 · MARU', '부원들이 마신 커피 기록이에요.'],
  cafes: ['카페 지도 · MARU', '부원들이 다녀온 전국의 커피 맛집이에요.'],
  'cafes/tours': ['카페 투어 · MARU', '갈 수 있는 날을 고르고 같이 가요.'],
  recipes: ['브루잉 레시피 · MARU', '유명 바리스타와 로스터리, 그리고 부원들의 레시피예요.'],
  gallery: ['갤러리 · MARU', '마루의 모임과 커피를 사진으로 기록합니다.'],
  auction: ['원두 경매 · MARU', '맛만 보고 채점한 원두를 경매로 만나요.'],
};

// 라우트 폴더 복사본·404.html은 index.html과 같으므로 미리 받을 목록에서 뺀다
function listFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? listFiles(full) : [full];
  });
}
const precache = listFiles('dist')
  .map((f) => relative('dist', f).replaceAll('\\', '/'))
  .filter((f) => f !== 'sw.js' && f !== 'og.jpg' && !f.endsWith('.map'))
  .sort();

const hash = createHash('sha256');
for (const f of precache) hash.update(f).update(readFileSync(join('dist', f)));
const version = hash.digest('hex').slice(0, 12);

const sw = readFileSync('tools/sw-template.js', 'utf8')
  .replace("const VERSION = '__VERSION__';", `const VERSION = '${version}';`)
  .replace('const PRECACHE = __PRECACHE__;', `const PRECACHE = ${JSON.stringify(precache)};`);
if (sw.includes("'__VERSION__'") || sw.includes('= __PRECACHE__')) throw new Error('sw.js 자리표시자 치환 실패');
writeFileSync('dist/sw.js', sw);

copyFileSync('dist/index.html', 'dist/404.html');
const home = readFileSync('dist/index.html', 'utf8');
function setMeta(html, property, content) {
  const tag = new RegExp(`(<meta property="${property}" content=")[^"]*(")`);
  if (!tag.test(html)) throw new Error(`index.html에 ${property} 태그가 없음`);
  return html.replace(tag, (_, open, close) => open + content + close);
}
for (const [route, [title, description]] of Object.entries(STATIC_ROUTES)) {
  mkdirSync(`dist/${route}`, { recursive: true });
  writeFileSync(`dist/${route}/index.html`, setMeta(setMeta(home, 'og:title', title), 'og:description', description));
}

console.log(`sw.js ${version} · 미리 받을 파일 ${precache.length}개`);
