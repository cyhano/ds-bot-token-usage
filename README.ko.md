# DeepSeek Harness용 DS-Bot Token 사용량 플러그인

[简体中文](README.md) | [English](README.en.md) | [日本語](README.ja.md) | 한국어 | [Français](README.fr.md)

[DS-Bot](https://github.com/Fei-Craft/DS-Bot)에서 Token 사용량 원장과 사용량 페이지를 분리해 독립적인 DSH Web 플러그인으로 만든 것입니다. DS Bot을 로드하거나 의존하지 않습니다.

![Token 사용량 대시보드](docs/screenshot.png)

## 기능

- 사이드바의 **Token usage**（중국어 UI에서는 **Token 用量**）항목을 열면 메인 컬럼에 전체 폭 대시보드가 나타납니다.
- DSH Session 로그에서 시간별 Token 원장을 다시 만들고 `$DSH_HOME/token-usage/usage.sqlite`에 저장합니다.
- Session 로그에 남지 않는 모델 호출(세션 제목, 압축, 핸드오프, 기타 보조 호출)을 실시간으로 계량합니다.
- 기간은 1일(오늘을 브라우저 시간대 기준 시간별로 집계하고 어제 같은 경과 시간과 비교), 7일, 30일, 12주, 12개월, 사용자 지정 범위를 제공합니다.
- 모델별 누적 Token 추이, 캐시 적중률, 출력 Token, 호출 횟수, 전 기간 대비 변화.
- 개요에서 모델 순위를 보여 주고, Token 추이는 모델별로 쌓입니다. 범례 항목이나 모델 행을 클릭하면 드릴다운(점유율 링, Token 종류 분류, 사용 용도, 연간 활동 히트맵)이 열립니다. 모델 드릴다운에는 해당 모델을 사용한 세션이 표시됩니다.
- 세션 색상 범례와 브라우저 localStorage에 저장되는 모델 색 편집기.
- 세션이나 모델을 클릭하면 점유율 링, Token 종류 분류, 용도 목록, 활동 히트맵이 있는 드릴다운이 열리고 모든 사용량으로 돌아갈 수 있습니다.
- 키보드 및 스크린 리더 지원: 차트 막대에 포커스가 가능하고 전체 Token 분류 레이블이 있으며, 히트맵은 화면에 보이지 않는 일별 표를 제공합니다.
- DSH 로케일과 라이트/다크 테마 토큰을 따르는 중국어 간체 및 영어 UI.

## 데이터 모델

과금되는 모델 호출 하나가 한 행이며, Session, 공급자, 모델, 사용 용도 종류, 15분 슬롯을 키로 합니다. Token 수는 `input`, `cacheRead`, `cacheWrite`, `output`, `calls`입니다. 캐시 쓰기는 DS-Bot과 마찬가지로 입력으로 표시됩니다. 특정 Session에 속한 사용량은 해당 Session의 제목(제목이 없으면 짧은 id)을 표시합니다. 어떤 Session에도 속하지 않는 보조 호출은 **기타** 아래에 표시됩니다.

원장은 Session 로그에서 파생됩니다. 데이터베이스를 삭제해도 안전합니다. 다음 스캔 때 DSH의 Session 로그에서 다시 만들어지며, 삭제 전에 실시간으로 계량한 호출만 사라집니다.

## 설정

플러그인 행 `ds-bot-token-usage`는 `config` 아래에서 다음 선택 키를 받습니다:

| 키 | 기본값 | 의미 |
| --- | --- | --- |
| `usageViewWaitMs` | `2000` | 뷰 요청이 진행 중인 스캔을 얼마나 기다린 뒤 현재 데이터로 응답할지. |
| `usageRescanAfterMs` | `5000` | 뷰 요청이 유발한 스캔 사이의 최소 간격. |
| `usageScanParallel` | CPU 기준 4~8 | 스캔 중 Session 동시 읽기 수. |
| `usageScanTimeoutMs` | `180000` | 스캔 한 번의 시간 예산. |
| `usageScanSliceMs` | `12` | Session 읽기 사이에 이벤트 루프에 양보하는 슬라이스. |

플러그인은 행 설정에서 이 키를 읽으며 스키마를 선언하지 않으므로, 특정 머신을 튜닝할 때만 지정하고 나머지는 생략합니다.

## HTTP 인터페이스

`GET api/token-usage/view?timeZone=<IANA zone>`은 집계된 뷰를 JSON으로 반환합니다. 이 경로는 DSH의 `webServer`에 등록되므로 DSH 인증을 상속하고 owner 주체만 허용합니다. 자격 증명을 읽지 않으며 다른 곳으로 데이터를 보내지 않습니다.

## 설치

### npm에서

게시된 패키지를 DSH profile에 설치합니다(`web` profile 예시):

```sh
dsh plugin --profile web add ds-bot-token-usage
```

또는 Web UI에서 **Plugins → Add plugin**을 열고 npm 패키지를 선택한 뒤 확인합니다. 플러그인 행 이름은 `ds-bot-token-usage`입니다.

플러그인이 바로 로드되지 않으면 DSH를 재시작합니다. 그런 다음 사이드바의 **Token usage**（Token 用量）를 엽니다.

### 로컬 checkout에서

개발하거나 아직 게시하지 않은 커밋을 실행할 때 유용합니다:

```sh
git clone https://github.com/cyhano/ds-bot-token-usage.git
cd ds-bot-token-usage
npm install
npm run build
```

그런 다음 이 디렉터리를 **Plugins → Add plugin**에 추가하거나 절대 디렉터리 경로를 DSH 플러그인 관리자에 전달합니다. 커밋된 `client.js`는 이미 최신이므로 `npm run build`는 `src/client`를 편집한 뒤에만 필요합니다.

### 요구 사항 및 참고

- DeepSeek Harness `0.3.0-rc.4` 이상(0.3 및 0.4 계열, `engines.dsh`: `^0.3.0-rc.4 || ^0.4.0-rc.1`).
- 사용량 데이터는 `$DSH_HOME/token-usage/usage.sqlite`에 저장되고 필요할 때 DSH Session 로그에서 다시 만들어집니다. 플러그인을 제거해도 데이터 디렉터리는 남습니다.
- 패널은 DSH 자체 인증 경로 `GET api/token-usage/view`로 데이터를 읽습니다. 추가 포트나 서비스는 열지 않습니다.

## 개발

```sh
npm run typecheck
npm run lint
npm run build:check
npm test
```

`client.js`는 `scripts/build-client.mjs`가 `src/client`에서 생성해 커밋합니다. 따라서 linked 설치는 빌드 단계가 필요하지 않습니다.

## 출처

DS Bot(Apache-2.0)에서 파생되었습니다. [NOTICE](NOTICE)와 [LICENSE](LICENSE)를 참고하세요.

## 검증

- `npm run check`: 호스트 모듈에 대한 TypeScript checkJs, ESLint, 번들 최신성, 29개의 node:test 케이스(집계, SQLite 원장 슬롯과 마이그레이션, 증분 스캔과 봉인, fork 제목 정리, 보조 호출 실시간 계량, 뷰 집계, HTTP 경로, 사전 일치, 용도 레이블).
- 실행 중인 DSH 인스턴스(`http://127.0.0.1:3080`): linked profile bundle로 설치하고 실제 브라우저에서 중국어/영어, 라이트/다크, 1440/1024/390 px, 기간, 사용자 지정 범위, 호버 툴팁, 모델 색 편집기, 세션/모델 드릴다운을 확인했으며 콘솔 오류가 없었습니다.
- 교차 확인: SQLite `calls` 테이블이 최근 Session 로그를 각 Session의 동기화 워터마크까지 독립적으로 접은 결과와 일치했습니다.

## 등재 승인

This project authorizes [DSH Plugin](https://dsh-plugin.org/) to list this repository and display its plugin information.
