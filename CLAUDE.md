# 포트폴리오

사용법과 자료 형식은 README.md, 요구사항은 `aidlc-docs/inception/기획/prd.md`에 있다.

## 사용자가 새 항목을 올려 달라고 할 때

1. `npm run publish:prepare`를 실행한다. 자료 폴더 경로가 저장되어 있지 않으면 사용자에게 묻는다.
2. 공개될 제목, 설명, 대표 이미지와 제거될 항목을 사용자에게 보여 준다. 대표 이미지는 직접 열어 보고 민감해 보이는 내용이 있으면 알린다.
3. `npm run check`를 실행하고 `git status`로 올라갈 파일을 확인한다.
4. 사용자가 확인한 뒤에만 커밋하고 푸시한다.

## 지킬 것

- 저장소는 공개된다. 원본 자료, 비공개 항목의 이름, 자료 폴더 경로를 저장소의 어떤 파일에도 적지 않는다.
- 사용자의 자료 폴더에 있는 파일은 요청 없이 고치거나 지우지 않는다.
- 웹페이지는 폴더를 읽기 전용으로만 연다.
- 화면과 공개 명령이 함께 쓰는 규칙은 `site/lib.js`에만 둔다.
- `site/`에 파일을 추가하면 `tools/check.mjs`의 허용 목록도 고친다.
- 코드를 바꾸면 `npm test`를 실행한다.

## Document & Search Efficiency

- Source documents stay in Markdown (`.md`).
- When indexing or packaging context for agents, separate metadata (YAML frontmatter / path index) from body content to minimize unnecessary context loading.
- Do not auto-convert `.md` files into `.adf` without explicit instruction and confirmed schema.
