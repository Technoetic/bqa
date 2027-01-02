<a name="bqa"></a>

# BarcodeQA

[![Source version](docs/art/badge-release.svg)](package.json) [![Offline WASM reader](docs/art/badge-zero-dep.svg)](THIRD_PARTY_NOTICES.txt) [![21 static controls](docs/art/badge-controls.svg)](docs/controls.md) [![Node tests in CI](docs/art/badge-tests.svg)](.github/workflows/verify.yml) [![MIT](docs/art/badge-license.svg)](LICENSE)

MES에서 **라벨을 인쇄하기 전에 원문과 바코드가 일치하는지 검사하고, 스캐너가 처음에 읽지 못한 이유를 추적**합니다. 반복 스캔이 발생하면 원본 생성, 인쇄 상태, 판독, 입력, MES 저장을 나눠 확인할 수 있습니다.

> [!NOTE]
> Node.js 22.16 이상에서 패키지 설치와 네트워크 없이 실행됩니다. 내장 ZXing-C++ WASM 판독기를 사용하며, `lib/core/*`는 런타임 의존성이 0입니다.

<!-- md-viz:start:main-example -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/art/plan-approve-example-dark.svg">
  <img src="docs/art/plan-approve-example.svg" width="640" alt="BarcodeQA가 CODE128 &quot;LOT-007&quot;의 정수 도트 후보 4개를 13종 손상 시험으로 비교해 3도트를 추천하고 승인합니다. 70×30 mm 라벨과 8.0 dpmm 프린터에서 2도트는 10/13, 3도트는 13/13(추천·승인), 4도트는 12/13을 통과하고 5도트는 유효 폭 66 mm 초과로 제외됩니다. 승인된 3도트 결과는 3중 원본 대조를 거쳐 SVG, 1-bit PNG, TPCL/ZPL로 발행합니다">
</picture>
<!-- md-viz:end:main-example -->

[오프라인으로 사용하기](#오프라인으로-사용하기) · [빠른 작업 찾기](#빠른-작업-찾기) · [구조와 추적 흐름](#구조와-추적-흐름) · [명령줄](#명령줄) · [지원 범위](#지원-범위) · [반복 가능한 시험](#반복-가능한-시험) · [버전별 변경 내역](#버전별-변경-내역) · [프로젝트 자료](#프로젝트-자료)

## 저장한 파일까지 검증하기

인쇄 전 SVG와 PNG를 다시 읽어 여백을 포함한 모든 도트를 승인 원본과 비교합니다. 출력 파일을 보관할 때는 주문 시스템에 있는 원문과 대조한 기록도 남길 수 있습니다. 나중에 특정 출력기 버전에서 문제가 발견되면 그 버전으로 만든 라벨을 찾아 재검사할 수 있습니다.

```sh
node scripts/barcode-bqa.mjs approve --symbology CODE128 --payload ABC --reference examples/label-reference.json --svg-out label.svg --png-out label.png --record-out approval.json --id run-01 --label-id label-01 --verification
node scripts/barcode-bqa.mjs verify-export --record approval.json --reference examples/label-reference.json --svg label.svg --png label.png
```

[저장 파일 검증과 결함 영향 조회](docs/independent-verification.md)에서 원문 기준값을 만드는 방법과 재검사 예제를 확인할 수 있습니다. 실제 용지의 판독률과 ISO 등급은 별도 측정이 필요합니다.

## 오프라인으로 사용하기

저장소 루트에서 아래 명령으로 오프라인 HTML 워크벤치를 생성하거나, 위 그림과 같은 도트 비교·승인을 바로 실행할 수 있습니다. `bqa-workbench.html` 파일 하나에 한국어 화면과 판독기가 모두 들어 있습니다.

```sh
node scripts/barcode-bqa.mjs demo --out bqa-workbench.html
node scripts/barcode-bqa.mjs plan --symbology CODE128 --payload LOT-007 --label 70x30
node scripts/barcode-bqa.mjs approve --payload LOT-007 --dots 3 --stress --max-no-reads 0 --svg-out sample.svg
```

1. **인쇄 전 검사**: `bqa-workbench.html`을 브라우저로 열어 바코드 형식, 프린터, 라벨 규격을 고르고 일반 원문 또는 GS1 요소 문자열을 입력합니다.
2. **도트별 비교와 13개 결과 확인**: **도트별 비교**로 허용되는 정수 도트마다 13개 손상 조건을 시험하고(미판독 수가 같으면 기준 크기에 가까운 순 선택), 추천 도트로 다시 검사합니다. **13개 결과 보기**에서 번짐·반사·인쇄 누락으로 값이 달라졌는지 확인하며, 오독은 1건부터 차단하고 미판독은 설정한 허용치 한도를 적용합니다.
3. **라벨 사진 판독**: 실제로 인쇄한 라벨 한 장을 찍은 사진을 선택해 판독 형식과 바이트를 승인 원문에 대조합니다. 사진은 기기 안에서만 처리합니다.
4. **첫 판독률**: 동일 조건의 독립적인 첫 시도 수와 실패 수로 단측 95% 신뢰하한을 계산합니다.

## 빠른 작업 찾기

| 원하는 작업 | 사용할 명령 · 기능 |
| --- | --- |
| 정수 도트 비교 · 사전 검증 · 6단계 승인 | `plan`, `validate`, `approve`, `degrade`, `profiles` ([명령줄](#명령줄)) |
| 프린터 명령 생성 (TPCL · ZPL II) | `tpcl`, `zpl` ([명령줄](#명령줄)) |
| GS1 · Digital Link · EPC URN · EPCIS | `gs1`, `dl-parse`, `epc` ([명령줄](#명령줄)) |
| 다축 진단 · 주기 결함 · 예측 교정 · 아트워크 · 한계점 | `diagnose`, `periodic`, `calibrate`, `artwork`, `breakdown` ([명령줄](#명령줄)) |
| 첫 판독률 신뢰하한 · MES 21개 통제 감사 | `lcl`, `check` ([명령줄](#명령줄)) |
| 로컬 REST 서버 · 설정 출처 · 스키마 · 패치 · 신선도 | `serve`, `explain`, `schema`, `patch`, `status` ([명령줄](#명령줄)) |
| 오프라인 워크벤치 · 전체 회귀 검증 | `demo` ([오프라인으로 사용하기](#오프라인으로-사용하기)), `npm run verify` ([반복 가능한 시험](#반복-가능한-시험)) |

## 구조와 추적 흐름

오프라인 워크벤치, 23개 CLI 명령, 로컬 REST API가 런타임 의존성 0인 `lib/core`·`lib/audit` 엔진과 오프라인 내장 ZXing-C++ WASM 판독기를 공유합니다.

<!-- md-viz:start:architecture-layers -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/art/architecture-layers-dark.svg">
  <img src="docs/art/architecture-layers.svg" width="640" alt="브라우저·CLI·REST가 핵심 엔진을 공유합니다. 워크벤치, CLI (23명령), REST API → lib/core · lib/audit (런타임 의존성 0): 인쇄 승인, 비전 · 진단, 입력 · 감사 → 내장 ZXing, 프린터 · MES (호스트)">
</picture>
<!-- md-viz:end:architecture-layers -->

인쇄 전 승인부터 현장 스캔·입력·DB 커밋까지 각 단계의 증거를 분리해 기록합니다.

```mermaid
sequenceDiagram
    participant M as MES
    participant B as BarcodeQA
    participant F as 프린터·스캐너
    participant T as 8계층 집계
    M->>B: plan / approve<br/>원문·프린터·라벨
    B-->>M: 정수 도트 승인<br/>SHA-256 · TPCL/ZPL
    M->>F: 라벨 인쇄·스캔<br/>triggerId
    F->>B: 사진 판독·입력<br/>HID / Web Serial
    B-->>M: 형식·바이트 대조<br/>오독 차단·0x1D·IME
    M->>T: DB 커밋 확인<br/>첫 시도·실패 기록
```

## 명령줄

`plan`은 비교표만 반환합니다. `approve`·`tpcl`·`zpl`에서 `--stress`로 손상 시험을 켭니다. `--max-no-reads`는 0~13 사이의 정수를 받으며 손상 시험을 자동으로 켭니다. 검사를 통과하지 못한 발행 요청은 종료 코드 2를 반환합니다. `tpcl`·`zpl`은 프린터 명령을 출력하며, 연결과 전송은 호스트가 담당합니다.

```sh
node scripts/barcode-bqa.mjs plan --symbology CODE128 --payload LOT-007 --label 70x30
node scripts/barcode-bqa.mjs approve --payload LOT-007 --dots 3 --stress --max-no-reads 0 --svg-out sample.svg
node scripts/barcode-bqa.mjs diagnose --payload LOT-007 --dots 3 --orientation picket_fence
node scripts/barcode-bqa.mjs check --project examples/mes-sample-good --fail-on-finding
```

<details>
<summary>전체 CLI 명령 예시 20개 보기 (QR/GS1 · TPCL/ZPL · EPC · 주기 결함 · 예측 교정 · 스키마/패치)</summary>

```sh
node scripts/barcode-bqa.mjs plan --symbology CODE128 --payload LOT-007 --label 70x30
node scripts/barcode-bqa.mjs approve --payload LOT-007 --dots 3 --stress --max-no-reads 0 --svg-out sample.svg
node scripts/barcode-bqa.mjs approve --symbology QR --payload "생산-01" --ecc H --png-out label.png
node scripts/barcode-bqa.mjs approve --symbology GS1_DATAMATRIX --payload "010950600013435210L1\x1d21S1" --required-ais 01,10,21 --stress
node scripts/barcode-bqa.mjs tpcl --payload LOT-007 --raster --json
node scripts/barcode-bqa.mjs zpl --symbology QR --payload "생산-01" --json
node scripts/barcode-bqa.mjs lcl --trials 2995 --failures 0 --anytime
node scripts/barcode-bqa.mjs dl-parse --payload "https://example.com/01/09506000134352/10/LOT009/21/SN00042"
node scripts/barcode-bqa.mjs epc --to-urn "https://id.gs1.org/01/09506000134352/21/SN00042"
node scripts/barcode-bqa.mjs epc --epcis-event --payload "https://id.gs1.org/01/09506000134352/21/SN00042"
node scripts/barcode-bqa.mjs diagnose --payload LOT-007 --dots 3 --orientation picket_fence
node scripts/barcode-bqa.mjs periodic --in telemetry.json --mode bls --ramp-edge --json
node scripts/barcode-bqa.mjs calibrate --in calibration.json --predicted-grade 3.1 --alpha 0.1 --json
node scripts/barcode-bqa.mjs artwork --payload LOT-007 --dots 3 --iso2024 --robust-reflectance --qualify
node scripts/barcode-bqa.mjs breakdown --payload DM-01 --symbology DATAMATRIX --axis rotationDeg,noiseSigma --frames 4
node scripts/barcode-bqa.mjs status --json
node scripts/barcode-bqa.mjs explain --payload LOT-007 --printer toshiba-bfv4-ts-300 --dots 4 --replay
node scripts/barcode-bqa.mjs schema --target approval
node scripts/barcode-bqa.mjs patch --in request.json --ops '[{"op":"replace","path":"/moduleDots","value":4}]' --validate-approval
node scripts/barcode-bqa.mjs check --project examples/mes-sample-good --fail-on-finding
```

</details>

## 지원 범위

| 영역 | 구현과 제한 |
| --- | --- |
| 1D | Code 128, GS1-128, Code 39, EAN-13, ITF-14. Code 39의 Mod43 검사 문자는 인쇄 시 기본으로 추가합니다. 판독 때는 장비가 검사 문자를 전송하는지 확인합니다. |
| 2D | QR 버전 1~10의 UTF-8 바이트와 L/M/Q/H, 정사각형 Data Matrix ECC200과 GS1 DataMatrix 10×10~44×44의 지원 문자 집합 |
| GS1 | 지원 AI 문법, GTIN·SSCC·GLN 검사 숫자, 날짜, 필수 AI, FNC1과 필드 구분자. 업무별 필수 AI를 지정하면 구분자 유실로 필드가 합쳐진 경우를 탐지할 수 있습니다. 전체 GS1 구문 사전 및 모든 산업별 규칙을 구현한 범용 인증기는 아닙니다. |
| 인쇄 | 프린터별 정수 도트, 여백, 사람이 읽는 문구의 높이, 안전한 바 폭 보정, 1비트 PNG와 SVG. GS1·한글 등은 승인된 도트맵으로 TPCL 또는 ZPL을 생성합니다. |
| 입력 | 두 프레임의 일치 확인, HID 한글 입력기 복구, Web Serial 구분자 보존, 사진의 복수 코드 거부, 승인 라벨 형식과 원문 대조 |
| 집계 | 첫 시도, 재시도, 중복 전송, 미판독, 오독, MES 저장 확인을 따로 기록합니다. `stratumKey`로 장비·작업조별 관측값을 분리할 수 있습니다. |

## 반복 가능한 시험

```sh
npm run verify
```

<!-- md-viz:start:benchmark-accuracy -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/art/benchmark-accuracy-dark.svg">
  <img src="docs/art/benchmark-accuracy.svg" width="640" alt="내장 판독기와 3·4도트가 일치율을 높입니다. 합성 손상 시험 일치율 · 높을수록 좋음 · 오독 0건. 0.1.0 기본 (동일): 27.9% (326/1,170); 0.7.0 2도트 (동일): 68.7% (268/390); 0.7.0 3도트 (동일): 89.7% (350/390); 0.7.0 4도트 (동일): 93.1% (363/390); 0.7.0 확장 8형식: 87.4% (1,091/1,248)">
</picture>
<!-- md-viz:end:benchmark-accuracy -->

<!-- md-viz:start:benchmark-misses -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/art/benchmark-misses-dark.svg">
  <img src="docs/art/benchmark-misses.svg" width="640" alt="미판독 189건의 절반 이상은 배율·여백 침범입니다. 조건별 90건 시험 · 나머지 7개 조건은 0건 · 오독 0건. 비정수 배율 (0.45x): 56건; 여백 침범: 40건; 부분 가림: 32건; 번짐 (+1px): 30건; 수축 (-1px): 30건; 움직임 흐림 (3px): 1건">
</picture>
<!-- md-viz:end:benchmark-misses -->

<details>
<summary>버전별 합성 시험 수치 원표 보기 (0.1.0 기본 · 0.2.0~0.7.0 동일/확장 수치 동일)</summary>

| 합성 이미지 | 원본 일치 | 손상 후 일치 | 미판독 | 오독 |
| --- | ---: | ---: | ---: | ---: |
| 0.1.0 기본 시험 | 30 / 90 | 326 / 1,170 | 844 | 0 |
| 0.2.0 동일 시험 | 90 / 90 | 981 / 1,170 | 189 | 0 |
| 0.2.0 확장 시험 | 96 / 96 | 1,091 / 1,248 | 157 | 0 |

</details>

> [!IMPORTANT]
> **합성 시험 수치는 현장 첫 판독률을 나타내지 않습니다.** 프린터의 헤드·리본·용지, 스캐너 설정, 초점과 조명은 현장에서 확인해야 하며, 실물 등급은 [GS1 인쇄 품질 안내](https://support.gs1.org/support/solutions/articles/43000734152-how-can-i-measure-the-quality-of-my-printed-barcodes-)에 따라 해당 형식의 교정된 검증기로 측정합니다.

- **카메라 모의 시험** (`npm run verify:camera`, [시험 코드](scripts/verify-camera.mjs)): 1,280×720 화면 안에 여덟 형식을 정방향·90도·왼쪽 기울임·오른쪽 기울임으로 배치했습니다. 한 개가 보이는 32장에서는 형식과 원문 바이트가 일치했고, 조준선에 두 개가 겹친 8장에서는 모두 판독을 보류했습니다. 같은 내용이 인쇄된 두 장도 구분합니다.
- **버전 비교 기준** ([시험 코드](scripts/benchmark-labels.mjs), [검증 방법과 잔여 한계](docs/verification.md)): 외부 판독기를 연결하지 않은 0.1.0의 기본 경로는 Code 128 위주였습니다. 기본 시험은 세 형식에 2·3·4도트를 사용하고, 확장 시험은 여덟 형식에 다른 원문을 사용합니다.
- **GS1 문법 대조** ([공식 엔진 대조 시험](docs/verification.md#gs1-syntax-cross-check-offline)): 합성 입력 30건으로 검사합니다. GS1의 필수 AI 조합과 MES 업무별 필수 AI를 나눠 기록하며, 공식 엔진은 제품에 포함하지 않습니다.

## 버전별 변경 내역

### 0.12.0에서 달라진 점

- SVG·PNG 파일과 TPCL·ZPL 도트맵을 다시 읽어 승인 도트와 비교합니다. 기존 인쇄 절차에 별도 조작이 추가되지 않습니다.
- `verify-export`로 저장한 파일과 주문 원문을 대조합니다. `impact`로 특정 구성 요소와 버전에 해당하는 승인 이력을 찾습니다.
- 판독기 이름만 다른 경우를 구분합니다. 외부 판독 기록의 독립성을 판정하려면 엔진 계열과 버전을 등록하고 별도의 원문 기준값을 제공해야 합니다.
- [검증 절차](docs/independent-verification.md) · [릴리스 노트](docs/releases/v0.12.0.md)

### 0.11.0에서 달라진 점

- **통계 근거:** 독립성과 고유 라벨·로트 근거 없는 통계 판정은 보류하고, `kpiEvidence`에서 미측정과 실제 0을 구분합니다. 기존 숫자 KPI는 호환용으로 유지합니다.
- **대조군 매칭 v2:** 타입 있는 복합 키, 누락·중복 물리 식별자·대조 불가 strata를 별도 보고하고 기본 신뢰구간을 보류합니다.
- **공정 비교:** 사전 선언한 고정 구성비로 원시 비율과 표준화 비율을 함께 비교하고 누락 strata를 재정규화하지 않습니다. 실사 벤치마크에 같은 프레임의 판독 전이표를 추가합니다.
- [통계 근거·공정 비교 입력 계약](docs/statistical-comparison.md), [릴리스 노트](docs/releases/v0.11.0.md).

### 0.10.0에서 달라진 점

- **측정 시스템 분석 보정:** 반복 행 순서와 무관하게 모든 반복의 일치 여부를 평가하고, 불량/정상 클래스별 오류 분모와 반복별 결과를 구분합니다. 명시 ID가 없는 반복은 대응시키지 않습니다.
- **SPC 근거 제한:** 0 분산 또는 꼬리 표본 부족 Ppk는 보류하고, 희귀 불량 고정 표본 신뢰구간 및 기하분포 g-chart를 추가합니다. 기존 opt-in 통계 출력의 의도된 수정입니다.
- **실사 평가:** 외부 라이선스 데이터의 원본·변환 프레임·정답 출처를 해시로 묶어 원판독/복원 허용 판독을 비교합니다. [실사 시험 방법](docs/real-image-benchmark.md).
- **복합 이상 대조:** 4개 하위 원인의 16개 조합 × 8개 시드를 기존 EWMA·CUSUM·BLS로 평가하며 정상군 오경보와 미탐을 그대로 보고합니다.
- [MSA/SPC 입력·해석 계약](docs/msa-spc-evidence.md), [복합 이상 대조 시험](docs/compound-drift-benchmark.md), [릴리스 노트](docs/releases/v0.10.0.md)를 참조하세요.

### 0.9.0에서 달라진 점

- **AIM 식별자 검사 + SARIF 감사 출력:** 스캐너가 전송한 AIM 식별자(`]C1` GS1-128, `]d2` GS1 DataMatrix, `]Q3` GS1 QR, `]C0` 일반 Code 128)를 페이로드 문법·스테이션 기대값과 대조해 "GS1인 줄 알았는데 일반 Code 128" 사고를 경고합니다(`aim` 명령, `inspectAimScanInput`). 21개 정적 통제는 opt-in SARIF 2.1.0으로 출력할 수 있고(`check --format sarif`), baseline의 모든 run을 읽어 사라진 발견을 `absent`로 보고하며, suppression은 사유와 미래 만료일이 필수입니다. 검증 등급 표기법(`등급/조리개/파장`, 예 `2.5/06/660`)은 ISO/IEC 15426 미시험을 명시합니다.
- **SPC 축:** 기존 anytime-valid LCL("지금 합격인가") 옆에 "공정이 drift 중인가"를 opt-in으로 추가했습니다(`spc` 명령). 큰 부분군의 과산포를 보정하는 Laney p′, EWMA, Bernoulli CUSUM, 비정규 percentile Ppk, 연속 하위점수용 I-MR입니다. 등급 문자에 X-bar/R를 직접 적용하지 않습니다.
- **측정 시스템 분석:** 스캐너 기종·ZXing·상용 검증기를 평가자로 놓고 판독 성공/실패와 등급 일치도를 분리 측정합니다(`msa` 명령). Attribute Agreement(effectiveness/miss/false-accept), weighted kappa, ICC(2,1), Bland–Altman 편향을 병기합니다. AIAG 기준값은 바코드 표준이 아닌 업계 관행임을 명시합니다.
- 기본 동작과 기존 출력은 불변입니다. [릴리스 노트](docs/releases/v0.9.0.md)를 참조하세요.

### 0.8.0에서 달라진 점

- **검증 증거·층화 교정·불량 연관성:** 물리 검증기 기록으로 승격하려면 고유 측정 근거를 제출해야 하며, 동일 층의 교정 쌍만 사용합니다. UNKNOWN과 실패를 구분하고, 독립 실행·이벤트 ID와 선언한 교환가능성 가정이 있는 경우만 실행 내 순열 검정을 수행합니다. [새 입력 계약](docs/calibration-evidence.md)과 [릴리스 노트](docs/releases/v0.8.0.md)를 참조하세요. 소프트웨어 예측은 물리 ISO 인증을 대체하지 않습니다.

### 0.7.0에서 달라진 점

- 기존 21개 정적 통제(`B01`–`B21`), 13종 손상 시험, 8계층 실패 텔레메트리, G0 21건 호환성 게이트, 기본 6패널 `diagnose`, 승인·인쇄·저장·판독 동작과 런타임 의존성 0은 그대로 유지하면서 펄스/노치 주기 탐지·광학 복원·공간 귀속·다중 장비 드리프트·예측기 신뢰도 및 컨포멀 구간 교정을 추가했습니다(모두 opt-in 또는 신규 진입점, 순수 JS 클린룸 구현).
- **BLS · Sparse BLS · L1 주기 노치 탐지, 공간 결함 귀속 & 앙상블 장비 드리프트** (`lib/core/periodic-bls.mjs`, `barcode-bqa periodic --mode bls|sbls|l1|drift|cooccur`): 사인파 GLS가 놓치기 쉬운 좁은 주기적 결함(플래튼 노치·이물질 1회전 함몰)을 탐지하는 Binned BLS·TLS 사다리꼴 램프 경계(`detectPeriodicDipBls`, `arXiv:astro-ph/0206099`·`arXiv:1901.02015`)와 비균등 희소 타임스탬프용 Sparse BLS(`arXiv:2103.06193`, 사전 연산 예산 상한 초과 시 묵시적 간소화 없이 거부), 극단적 돌발 이상치에 강한 L1 IRLS 주기 분석(`detectPeriodic1Norm`, `arXiv:2405.12324`), 열전사 도트 결함·외부 오염·전역 대비 저하를 픽셀/컬럼 단위로 분리하는 `vetSpatialDefectAttribution()`(`arXiv:2509.10619`), 그리고 결측 구간을 임의 보간하지 않고 단일 장비 노후(`single_device_drift`)와 공통 용지/리본 변화(`corroborated_common_shift`)를 구분하는 `auditEnsembleDeviceDrift()`(`arXiv:2502.15074`·`arXiv:2505.06368`)를 추가했습니다.
- **L.A.Cosmic 정반사 마스크 → RS 소거 복호, 2D 조명 평탄화, 4점 사영 호모그래피, 2D DFT 서브픽셀 정합 & 경계 보정 BID/MISE** (`lib/core/vision-restore.mjs`, `lib/core/vision.mjs`): 정상 0/255 이진 바코드에서 오탐 0건을 보장하며 정반사·먼지 이상치를 마스킹하고(`detectGlareMaskLaplacian`, `arXiv:astro-ph/0108003`) 2D 모듈 격자의 Reed–Solomon 소거 위치로 연결하는 `mapGlareMaskToCodewordErasures()`, 2D 시그마 클리핑 상한 포락선 메쉬로 비균일 공장 조명·비네팅을 평탄화하는 `flattenIllumination2D`(`astropy/photutils` 개념·`arXiv:2312.12518`), 비볼록/공선 사각형을 거부하고 기울어진 2D 코드를 복원하는 4점 호모그래피 `rectifyPerspective2D`(`dlbeer/quirc`·`WanzenBug/rqrr` 개념), 2D FFT + 행렬 DFT 서브픽셀 정합 `estimateShift2DPhaseCorrelation`(`DOI:10.1364/OL.33.000156`), 그리고 가장자리 감도 보정과 MISE 자동 중단 규칙을 적용한 `deconvolve1DBid()`·`deconvolve1DScanline({ autoStopMise: true })`(`arXiv:2312.11784`·`arXiv:2505.10283`)를 추가했습니다. `runVisionCascade`와 `POST /bqa/v1/decode`의 opt-in `evidenceBlocks: true`는 원판독(`directDecode`)·복원 판독(`restoredDecode`)·닫힌 집합 일치(`closedSetMatches`)를 혼합하지 않고 분리 반환합니다.
- **층화 예측기 신뢰도 · 검증 근거 사다리 · `with`/`without` 동시발생 · 컨포멀 등급 교정** (`lib/core/calibration-basis.mjs`, `barcode-bqa calibrate`, `diagnose` opt-in 패널 10–13): `(예측 등급, 실측 ISO 등급)` 이력으로 층별 예측기 신뢰도(`reliable|partial|unreliable|unmeasured`)와 비대칭 전이성(`high_transferable_warning` vs `stratum_specific`)을 판정하는 `assessPredictorReliability()`, 5단계 `VERIFICATION_BASIS_LADDER`로 실측과 예측 건수를 분리하고 약한 근거 승격(`weakBasisPromotion`)을 차단하는 `classifyVerificationBasis()`, `with`/`without` 대비 리프트와 순열 귀무검정을 수행하는 `analyzeFailureCooccurrence()`, 그리고 유한표본 Split·Weighted(`arXiv:2609.11401`)·측정오차 보정(`arXiv:2412.10544`) 컨포멀 등급 구간을 계산하는 `calibrateConformalGradeInterval()`(`predicted: true, isIsoGrade: false, isCertification: false`)을 추가했습니다.

<details>
<summary>이전 버전 변경 내역 보기 (0.6.0 · 0.5.0 · 0.4.0 · 0.3.0 · 0.2.1 · 0.2.0)</summary>

### 0.6.0에서 달라진 점

- 기존 21개 정적 통제(`B01`–`B21`), 13종 손상 시험, 8계층 실패 텔레메트리, G0 21건 호환성 게이트, 기본 6패널 `diagnose`, 승인·인쇄·저장·판독 동작과 런타임 의존성 0은 그대로 유지하면서 주기성 결함 탐지·선형 버스트·플리트 메타분석·멀티프레임 비전 복원을 추가했습니다(모두 opt-in 또는 신규 진입점, 순수 JS 클린룸 구현).
- **주기적 하드웨어 결함 탐지 & O(N) 버스트 분할** (`lib/core/telemetry.mjs`, `barcode-bqa periodic`): 불규칙 타임스탬프 스캔 로그에서 플래튼 롤러 편마모·리본 떨림 같은 주기 결함을 탐지하는 부동평균 GLS 및 다중 장비 기준선 오프셋 동시 제거 Multi-Instrument GLS(`detectPeriodicDefect`, `arXiv:0901.2573`·`arXiv:1703.09824`·`arXiv:2608.20436`), 샘플링 주기 앨리어싱 경고(`windowPower`·`aliasingWarning`), 희귀 불량용 보수적 해석 Poisson 선형 FAP 상한(`arXiv:2611.05510`), 그리고 최대 20만 건을 선형 시간 O(N)으로 분할하는 PDRS 방식 버스트 탐지(`detectBurstSegmentsLinear`, `arXiv:2605.02843`)를 추가했습니다.
- **플리트 이질성 메타분석 & 독립 런 재발 게이트** (`lib/core/contracts.mjs`, `lib/core/diagnose.mjs`): 프린터·스캐너·라인 간 불량률 차이를 DerSimonian–Laird 역분산 고정/랜덤효과 모형으로 검정해 Cochran Q·정확 카이제곱 p값·τ²·Higgins–Thompson I²(`fleetHeterogeneityHigh`, I² > 50%)를 산출하는 `assessFleetHeterogeneity()`와, 단일 로트/리본 내 연쇄 불량(`adjacent_single_run` → `no_claim`)과 3개 이상 독립 런 교차 재발(`distant_cross_run` → `systemic_claimable`)을 구분하는 `classifyRecurrenceIndependence()`를 추가하고 `overlayLabelDiagnostics()` 및 `POST /bqa/v1/diagnose`의 선택 패널로 연결했습니다.
- **카메라 버스트 Lucky Stacking · 1D Richardson–Lucy · RCR 반사율 · Modified Radon 각도 추정** (`lib/core/vision.mjs`, `lib/core/artwork.mjs`): DONUTS 1D X/Y 투영 서브픽셀 정합(`estimateShift1DProjection`, `arXiv:1304.2405`·`arXiv:1804.00174`)과 선명도 선별·중앙값 합성 기반 멀티프레임 스태킹(`luckyStackFrames`, `arXiv:2012.05480`), 모션/초점 블러 1D 스캔라인 복원용 정규화 Richardson–Lucy 디컨볼루션(`deconvolve1DScanline`, `arXiv:1905.07096`·`arXiv:2411.00991`, `runVisionCascade` opt-in `deconvolve1D: true` — Blur Gate 및 다중 행 합의 적용), 정반사·먼지 이상치를 제거하는 반복 Robust Chauvenet Rejection(`robustChauvenetFilter`, `robustReflectanceBounds`, `artwork --robust-reflectance`, `arXiv:2301.07838`), 그리고 강한 반사광 하에서도 ±14° 범위를 넘는 급경사 각도를 서브도(sub-degree)로 복원하는 Modified Radon 각도 추정(`estimateOrientationRadon`, `arXiv:2602.17816`, `runVisionCascade` opt-in `radonOrientation: true`)을 추가했습니다.

### 0.5.0에서 달라진 점

- 기존 21개 정적 통제(`B01`–`B21`), 13종 손상 시험, 8계층 실패 텔레메트리, G0 21건 호환성 게이트, 기본 승인·인쇄·저장·판독 동작과 런타임 의존성 0은 그대로 유지하면서 순차 통계·다축 진단·RS 소거 복호·ISO 15415:2024·EPC/EPCIS 2.0.1 연동을 추가했습니다(모든 신규 기능은 opt-in 또는 신규 명령이며 순수 JS 클린룸 구현).
- **언제나 유효한 순차 통계·변화점·다중검정 보정** (`lib/core/telemetry.mjs`, `lib/core/contracts.mjs`): 실시간 모니터링용 SAVi Beta-Binomial e-프로세스 신뢰하한(`anytimeValidLowerBound`, `lcl --anytime`), Shiryaev–Roberts 하향 드리프트 경보(`runEDetectorShift`), Bernoulli Bayesian Blocks 정밀 변화점 분할(`detectBayesianBlocks`), 비독립/단일로트 오용을 차단하는 통계 준비성 게이트(`assessStatisticalReadiness`), `detectLayerDisagreement()` opt-in Holm–Bonferroni FWER 보정 및 시드 순열 귀무분포(`holmBonferroniAdjust`), 중도절단(censored) 기록을 분리하는 인쇄 사전 준비성 평가(`assessPrintReadiness`)와 8-클래스 세대 비교(`classifyGenerationRevisit`, `bench-runner compare`)를 추가했습니다.
- **다축 `diagnose` 오버레이·일반 원인 소거·Spotlighting·3종 재현 명령** (`lib/core/diagnose.mjs`, `barcode-bqa diagnose`, `POST /bqa/v1/diagnose`): 6개 독립 진단 축의 점수 공간을 분리 유지하고 2축 이상 교차 합의 시에만 조사 리드(`leads[]`)를 생성합니다(`overlayLabelDiagnostics`). `diagnoseScanDiscrepancy()`는 알려진 물리·입력 원인을 먼저 소거하고 미설명 건만 `unexplained`로 분리하며, `spotlightUntrustedData()`로 비신뢰 바코드 문자열을 데이터로 격리하고 `buildReplayCommands()`(`explain --replay`)로 토큰 없는 CLI/curl/MCP 재현 명령을 생성합니다.
- **순수 JS GF(256) Reed-Solomon 소거 복호화 + ISO/IEC 15415 UEC & 2024 정밀 지표 + 열전사 방향 물리** (`lib/core/rs-erasure.mjs`, `lib/core/artwork.mjs`, `lib/core/degradations.mjs`): QR(`0x11d/fcr=0`)과 Data Matrix(`0x12d/fcr=1`) 모두에서 `2e + s <= ecCount`(소거 시 최대 2배 복원) + UEC 등급을 계산하며, `artwork --iso2024`(PG/ANU/GNU/MOD-RM, `predicted:true`)와 `--qualify`(원본·50% 축소·3×3 블러 3단계 자체 적격성 검증), `degDeadDotOrientation()` 및 `assessThermalOrientationRisk()`(`picket_fence` vs `ladder`, `explain --orientation`)를 제공합니다.
- **오프라인 GS1 TDS 2.3 EPC URN ↔ Digital Link 번역 및 EPCIS 2.0.1 JSON-LD 브리지** (`lib/core/digital-link.mjs`, `barcode-bqa epc`): SGTIN·LGTIN·SSCC·SGLN 양방향 변환(`digitalLinkToEpcUrn`, `epcUrnToDigitalLink`)과 EPCIS 2.0.1 `ObjectEvent` 생성(`buildEpcisObjectEvent`)을 네트워크 호출 없이 지원합니다.
- **REST `/bqa/v1/ready` 준비성 게이트·사전 연산 예산 가드·`SOURCE_DATE_EPOCH` 프로비넌스 & 속성/변성 테스트** (`lib/server/bqa-server.mjs`, `lib/core/diagnostics.mjs`): `/bqa/v1/health`(생존)와 `/bqa/v1/ready`(WASM 예열 전 503 → 통과 후 200)를 분리하고, `/bqa/v1/decode` 실행 전 픽셀·예산 한도 초과를 `server.compute_budget_exceeded`로 차단하며, `SOURCE_DATE_EPOCH` 결정론적 타임스탬프와 시드 기반 속성/변성 테스트(30개 테스트 파일·139개 테스트, 0 skip)를 도입했습니다.

### 0.4.0에서 달라진 점

- 기존 21개 정적 통제(`B01`–`B21`), 13종 손상 시험, 8계층 실패 텔레메트리, 기본 승인·인쇄·저장·판독 동작과 런타임 의존성 0은 그대로 유지하면서 검증·호환성·진단 아키텍처를 강화했습니다(`bsafdi/axionMultiPhysics` BSD-3-Clause 검증 아키텍처 개념 참고, 순수 JS 클린룸 구현·코드 미복사).
- **G0 3-Tier 호환성 게이트** (`scripts/g0-compat.mjs`, `npm run check:g0`): Tier A(CLI 출력 및 8종 거부 코퍼스), Tier B(경로 길이가 다른 두 임시 디렉터리에서 2회 실행한 SVG/PNG/TPCL/ZPL 바이트 동일성), Tier C(구조·키 순서·수치 허용오차)와 단조 축소 마스크 정책(`test/compat/masks.json`)을 강제합니다.
- **단일 출처 에러 코드 카탈로그 및 엄격 JSON 파서** (`lib/core/diagnostics.mjs`, [오류 코드 레퍼런스](docs/reference/error-codes.md)): 32개 표준 `area.problem` 코드와 `where`/`hint`/`details` 구조를 단일 정의에서 생성하고, REST 및 CLI JSON 입력에서 중복 객체 키를 `json.duplicate_key`로 거부합니다.
- **비전 캐스케이드 단계 추적 및 결정적 Fault-Injection 훅** (`lib/core/vision.mjs`): opt-in `recordAttempts:true`로 `cascadeStage`·`cascadeAttempts[]`·비거부 `findings[]`(`info` vs `warning`)를 기록하며, `BQA_TEST_FAULT`/`faultHook`은 미등록 훅 이름을 즉시 거부(`fault.unknown_hook`)하고 활성 훅에 `fault.hook_active` 경고를 강제 각인합니다.
- **사전 규정 4-열 증거 벤치마크 하네스** (`scripts/bench-runner.mjs`, `benchmarks/cases/*.json`): 실행 전 입력 파일 SHA-256을 검증하고 `self_consistency`·`synthetic_stress`·`cross_code`·`field_instrument`(`UNMEASURED`) 4개 증거 열을 분리합니다. `--quick` 축소 실행은 `PASS`가 아닌 `SMOKE`만 기록합니다.
- **에이전트·운영자용 CLI 3종 및 `llms.txt`**: `explain`(` [written]`/`[default]` 출처 표기), `schema`(Draft 2020-12 JSON Schema, `x-status: experimental` 구분), 원자적 RFC 6902 `patch`(프로토타입 오염 차단 및 검증 실패 시 무수정 롤백)와 [LLM/운영자 안내서](llms.txt)를 추가했습니다.
- **CI 침묵 건너뛰기 방지(`coverage_lost`) 및 문서·앵커·라이선스 정합성**: `test/manifest.json` + `scripts/check-test-manifest.mjs`로 테스트 누락·`SKIP`을 차단하고, `verify.yml` CI 누락(`verify:digital-link`, `verify:breakdown`)을 해소했으며, 상대 링크·GitHub `#heading` 앵커·README 표 정합성과 프로세스/라이선스 격리 규칙 테스트를 추가했습니다.

### 0.3.0에서 달라진 점

- 모두 opt-in인 사전 점검·분석 기능을 추가했습니다. 기존 21개 정적 통제, 13종 손상 시험, 8계층 실패 텔레메트리, 기본 승인·인쇄·저장·텔레메트리 동작과 런타임 의존성 0은 그대로입니다.
- **아트워크 사전 점검** (`artwork` 명령, `analyzeArtwork`)은 sRGB R 채널 근사로 660nm 대비를 추정하고 바 높이·여백을 실측하며, ISO/IEC 15416:2025 / 15415:2024 **예측** 등급을 `predicted:true`, `isCertification:false`로 반환합니다. 실물 교정 검증기 등급이 아니며 `validateIsoVerifierRecord`가 예측 등급 기록을 거부합니다.
- **90% 판독 한계점(breakdown threshold) 시험** (`breakdown` 명령, `runBreakdownSuite`)은 곡면·물결·구겨짐·극단 회전을 포함한 14개 축에서 90% 판독률 한계점을 산출합니다. 기존 13종 시험은 동결했습니다.
- **GS1 Digital Link 오프라인 파싱** (`dl-parse` 명령, `parseGs1DigitalLink`)은 경로형/압축형 URI를 resolver 호출 없이 결정론적으로 해석하고 `DL_*` 오류 코드를 반환합니다. AIM 식별자 표를 확장하되 기존 GS1 4종(`]C1`/`]d2`/`]Q3`/`]e0`) 의미는 유지합니다. 오프라인 회귀 벡터 24건을 기록했습니다.
- **검증기 파라미터 엄격 스키마** (`validateVerifierParameters`, `strict:true`)와 복합 코드 linkage 누락 경고(`COMPOSITE_LINKAGE_WITHOUT_LINKED_CODE`)를 추가했습니다. BQA는 등급을 계산하지 않고 외부 검증기 기록의 형식·일관성만 확인합니다.
- **닫힌 집합 게이트** (`closedSet`/`readClosedSet`)는 목록 밖 코드를 `NOT_IN_CLOSED_SET`으로 거부합니다. 목록에 잘못 등록된 코드의 진위·정품 여부는 증명하지 못합니다.
- **4단계 적응 이진화 다수결** (Tier 2.5, `binarizationVote:true`)은 CLAHE 근사·Adaptive Gaussian·Adaptive Mean·Otsu 마스크 4개 중 3개 이상이 일치할 때만 채택하고 충돌 시 `CONFLICTING_BINARIZATION_RESULTS`로 보류합니다.
- **오프라인 계약 4종** (`buildMatchedControlSample`, `queryMultiLayerStatus`, `detectLayerDisagreement`, `checkReaderFreshness`/`generationLadder`)은 대조군 할당 계획, `failed !== miss` 다계층 상태, 공변량을 제어한 판독률 급락 신호(`isIsoGrade:false`), 오프라인 신선도 점검을 제공합니다. 네트워크 호출·자동 다운로드는 없습니다.
- PDF/SVG 파싱, 딥러닝 검출, GS1 resolver·BioQ/AstroQ 네트워크 호출, 실물 ISO 인증은 제외했습니다. 참고 문헌 중 `bashrc2/datamatrix`는 GPL-3.0으로 **개념 참고, 코드 미포함**이며, 어느 참고 저장소의 코드·데이터셋도 번들하지 않았습니다.

### 0.2.1에서 달라진 점

- GS1 공식 Syntax Engine과 교차 확인하는 오프라인 회귀 시험을 추가했습니다. 테스트 결과는 문법과 업무 규칙을 구분하며, 인쇄 승인·스캔·MES 저장 동작이나 런타임 의존성은 바꾸지 않습니다.

### 0.2.0에서 달라진 점

- 승인 시 자체 검증기와 [내장 ZXing-C++ 판독기](THIRD_PARTY_NOTICES.txt)가 보정 전 원본의 형식과 데이터 바이트를 확인합니다. WebAssembly를 사용할 수 없으면 승인을 중단합니다.
- 잘못된 GS1 데이터를 일반 QR로 재승인하지 않습니다. 늦게 도착한 결과와 사라진 미리보기에는 인쇄 권한을 주지 않습니다.
- 작업 번호와 물리적 트리거를 구분합니다. 처음 읽지 못하고 두 번째에 성공한 작업은 첫 시도 실패로 남습니다. 저장 성공은 MES의 명시적인 확인으로 집계합니다.
- 기존 연동의 변경 사항과 실제 호출 예시는 [MES 연동 가이드](docs/mes-integration.md)에 있습니다.

</details>

## 프로젝트 자료

- [연동 및 이전](docs/mes-integration.md) · [정적 점검 규칙 21개](docs/controls.md) · [표준과 계산식](docs/standards-and-math.md) · [오류 코드 레퍼런스](docs/reference/error-codes.md) · [참고 자료](docs/references.md)
- [인쇄 전 검사 스킬](skills/barcode-bqa/SKILL.md) · [MES 소스 점검 스킬](skills/mes-barcode-audit/SKILL.md) · [카메라와 스캐너 스킬](skills/mes-camera-scan/SKILL.md)
- [LLM/운영자 안내서](llms.txt) · [보안과 데이터 처리](SECURITY.md) · [프로젝트 라이선스](LICENSE) · [내장 판독기의 출처와 라이선스](THIRD_PARTY_NOTICES.txt)

<!-- md-viz:start:repo-tree -->
<details><summary>저장소 구조 보기 (주요 폴더·파일)</summary>

```text
bqa/
├── .agents/
│   └── plugins/
├── .claude-plugin/
│   ├── marketplace.json
│   └── plugin.json
├── .codex-plugin/
│   └── plugin.json
├── .github/
│   └── workflows/
├── assets/
│   └── icon.png
├── benchmarks/   ← SHA-256 고정 4열 증거 벤치마크 케이스
│   └── cases/
├── dist/         ← 브라우저 배포용 단독 번들(ESM · 전역 스크립트)
│   ├── mes-barcode-bqa.global.js
│   └── mes-barcode-bqa.mjs
├── docs/         ← 연동 가이드, 21개 통제, 표준·계산식, 검증 및 오류 코드
│   ├── art/
│   ├── reference/
│   ├── controls.md
│   ├── mes-integration.md
│   ├── references.md
│   ├── standards-and-math.md
│   └── verification.md
├── examples/     ← 정상·결함 MES 정적 감사 샘플 프로젝트
│   ├── mes-sample-bad/
│   └── mes-sample-good/
├── lib/          ← 핵심 엔진·감사·브라우저·워크벤치·REST 소스
│   ├── audit/    ← 웹 MES 21개 정적 통제(B01–B21) 검사기
│   ├── browser/  ← 브라우저용 MES 플러그인 및 번들 빌더
│   ├── core/     ← Node 의존성 0인 인코딩·승인·비전·GS1·통계 모듈
│   ├── demo/     ← 오프라인 단일 HTML 워크벤치 생성기
│   └── server/   ← 루프백 전용 BQA REST 서버
├── scripts/      ← CLI(barcode-bqa.mjs), 회귀·벤치마크·정합성 스크립트
│   ├── barcode-bqa.mjs
│   ├── bench-breakdown.mjs
│   ├── bench-runner.mjs
│   ├── benchmark-labels.mjs
│   ├── check-digital-link-oracle.mjs
│   ├── check-doc-parity.mjs
│   ├── check-gs1-oracle.mjs
│   ├── check-test-manifest.mjs
│   ├── g0-compat.mjs
│   ├── gen-error-codes.mjs
│   ├── generate-assets.py
│   ├── gs1-oracle.c
│   ├── vendor-reader.mjs
│   ├── verify-camera.mjs
│   ├── verify-images.py
│   └── verify-labels.mjs
├── skills/       ← 에이전트 스킬 3종(인쇄 전 검사·MES 감사·카메라 스캔)
│   ├── barcode-bqa/
│   ├── mes-barcode-audit/
│   └── mes-camera-scan/
├── test/         ← 침묵 건너뛰기 방지 매니페스트와 34개 테스트 파일
│   ├── compat/
│   ├── fixtures/
│   └── manifest.json
├── vendor/       ← 오프라인 고정 해시 ZXing-C++ WASM 판독기
│   └── zxing-reader.mjs
├── LICENSE
├── llms.txt
├── package.json
├── plugin.json
├── README.md
├── SECURITY.md
└── THIRD_PARTY_NOTICES.txt
```

</details>
<!-- md-viz:end:repo-tree -->
