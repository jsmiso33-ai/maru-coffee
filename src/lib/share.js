// 카카오톡 등에 붙여넣을 주소. GitHub Pages는 /activities/:id 같은 주소에 404로 응답해서 링크 미리보기가 안 뜬다.
// 실제 폴더가 있는 목록 주소(200 응답, tools/postbuild.mjs)에 ?id= 를 붙여 보내고, 화면에서 상세로 연결한다.
export function shareUrl(section, id) {
  return new URL(`${import.meta.env.BASE_URL}${section}/?id=${id}`, window.location.origin).href;
}
