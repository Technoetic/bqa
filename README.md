# MES Barcode BQA

<div align="center">
  <a href="https://github.com/Technoetic/mes-barcode-bqa/releases/tag/v0.1.0"><img src="docs/art/badge-release.svg" alt="Release v0.1.0"></a>
  <a href="SECURITY.md"><img src="docs/art/badge-zero-dep.svg" alt="0 external runtime dependencies"></a>
  <a href="docs/controls.md"><img src="docs/art/badge-controls.svg" alt="21 static MES controls"></a>
  <a href=".github/workflows/verify.yml"><img src="docs/art/badge-tests.svg" alt="Node test 100% pass"></a>
  <a href="LICENSE"><img src="docs/art/badge-license.svg" alt="MIT License"></a>
</div>

<p align="center">
  <img src="docs/art/hero.svg" alt="MES Barcode BQA — Manufacturing MES 1D/2D Barcode Quality Assurance &amp; Recognition Plugin">
</p>

**MES Barcode BQA**는 제조업 웹 MES 환경에서 1D·2D 바코드의 최초 1회 판독 성공률(FPRR)을 극대화하기 위한 **무의존성(Zero-Dependency) 바코드 품질 보증·인식 개선 플러그인**입니다. 브라우저 재래스터화·소수 도트(`1.5`-dot)·Quiet Zone 누락(`margin: 0`)·한글 IME 간섭·Web Serial `0x1D` 조기 절단·저품질 카메라 이진화 붕괴를 단일 엔진으로 차단하고, Antigravity CLI · Claude Code · Codex 에이전트 플러그인과 드롭인 브라우저 번들을 동시에 제공합니다.

<p align="center">
  <img src="docs/art/kpi-overview.svg" alt="6-Gate Pre-Print BQA, 3-Tier Vision Cascade, Lossless Input Layer, 21 MES Controls">
</p>

## 바로 시작하기

| 하려는 일 | 스킬 / 모듈 | 바로 실행 |
| :--- | :--- | :--- |
| 웹 MES 소스코드의 바코드 P0~P2 결함 21종 정적 감사 | [mes-barcode-audit](skills/mes-barcode-audit/SKILL.md) | `node scripts/barcode-bqa.mjs check --project examples/mes-sample-bad` |
| 인쇄 전 6단계 BQA 승인(1D 5종 + QR + Data Matrix ECC200) · SVG/1-bit PNG/TPCL | [barcode-bqa](skills/barcode-bqa/SKILL.md) | `node scripts/barcode-bqa.mjs approve --payload "LOT202612210001" --stress` |
| 카메라 3계층 인식(T-거리·15라인 각도 팬·블러 게이트) + IME/Serial 가드 | [mes-camera-scan](skills/mes-camera-scan/SKILL.md) | `dist/mes-barcode-bqa.global.js` (`window.MesBarcodeBqa`) |
| 오프라인 대화형 BQA 워크벤치 HTML 생성 | `lib/demo` | `node scripts/barcode-bqa.mjs demo --out bqa-workbench.html` |
| 루프백 전용 로컬 BQA REST 서비스 실행 (`§13.2` 계약) | `lib/server` | `BQA_SERVER_TOKEN=... node scripts/barcode-bqa.mjs serve` |

```mermaid
flowchart LR
  A["MES Payload / GS1 AI"] --> B["Gate 1–3: GS1 R26.0 & Integer Dot k=X*d"]
  B --> C["Gate 4–6: Dual Decode + 12 Degradations + SHA-256"]
  C --> D["Pixel-Exact SVG / TOSHIBA TPCL / ZPL II"]
  E["Camera Frame / HID / Web Serial"] --> F["3-Tier Cascade: T-Distance -> 15-Line Fan + Blur Gate -> Tier 3"]
  E --> G["KS X 5002 IME Scancode Recovery + 0x1D Framing"]
  F --> H["4-Tuple Idempotent Commit & 8-KPI / Clopper-Pearson LCL"]
  G --> H
```

## 핵심 기능 6가지

1. **6단계 인쇄 전 BQA 게이트 — 전 1D·2D 심볼로지 실 인코더 + 독립 역디코더 (`lib/core/approve.mjs`, `code128.mjs`, `symbologies.mjs`, `qr.mjs`, `datamatrix.mjs`, `png1bit.mjs`):**
   - **1D 5종:** ISO/IEC 15417 **Code 128 / GS1-128** (DP Set A/B/C 최적화 + Code Set C `"99"` 보존 + T-거리/Naive 이중 디코더), **Code 39** (Mod-43 + 정수 비율), **ITF-14** (Mod-10), **EAN-13** (POS 80% 하한 차단) — 전 종 독립 역디코더 내장.
   - **2D 3종:** **ISO/IEC 18004:2024 QR Code** (v1–v10, GF(256) `0x11D` RS + 8-마스크 ISO 패널티 + BCH + 독립 RS 신드롬 검증기) 및 **ISO/IEC 16022:2024 Data Matrix ECC200 / GS1 DataMatrix** (`10×10–44×44`, GF(256) `0x12D` RS + Utah 배치 + FNC1 + 독립 RS 신드롬 검증기).
   - **정수 도트 정렬 & 물리 피치 강제:** `1.5`-dot 소수 모듈 폭 차단, 명목 `25.4/203` DPI 위상 드리프트 차단(`8.0`/`11.8` dpmm 물리 피치 강제), 음수 `margin-left` Quiet Zone 침범 차단, 203 dpi `8 dpmm`에서의 **GS1 SST 4 (`0.380–0.495 mm`) 정수 도트 0건** 감지 및 300 dpi 라우팅 권고, 1-bit `crispEdges` SVG 및 물리 `pHYs` 청크 포함 **1-bit 무손실 PNG** 출력 + SHA-256 봉인.
2. **네이티브 열전사 프린터 명령어 (`lib/core/printers.mjs`):**
   - **TOSHIBA B-FV4 TPCL** (`[ESC] HD` 헤드 결손 검사, `[ESC] D/C/XB/RB` 1D·2D, `[ESC] SG` 1-bit 무손실 그래픽 도트맵, `[ESC] XS/WS`) 및 **ZPL II** (`^BC`/`^BQ`/`^BX` + `^FH\` 제어문자·인젝션 방어).
3. **12종 결정론적 열화 스트레스 시험 (`lib/core/degradations.mjs`):**
   - 잉크 번짐(`+0.67X`), 바 수축, 저/고농도, 모션 블러, 센서 노이즈, 감열 헤드 결손, 부분 가림, 회전(`4°`), 원근 왜곡, 소수 배율 재샘플링, 정반사 글레어, Quiet Zone 침범 13시나리오로 **오판독(SER) 0건** 검증.
4. **카메라 3계층 적응형 인식 캐스케이드 (`lib/core/vision.mjs`):**
   - **1계층:** 그레이스케일 다중 행 서브픽셀 T-거리 합의 + `BarcodeDetector` 조준선 `≥ 80%` 교차 및 나란히 붙은 **다중 바코드 충돌 차단(`AMBIGUOUS_MULTI_BARCODE`)**.
   - **2계층:** 국소 대비 정규화 + **15라인 각도 팬(`−14° ~ +14°`)** 회전 복구 + **라플라시안 분산 블러 게이트**(`limousyf` 2025–2026 실증 반영: 선명한 프레임에 디블러 호출 금지) + `requestVideoFrameCallback` 기반 **서로 다른 2프레임 합의**.
   - **3계층:** 잔여 시간 예산(`budgetMs`) 내 플러그인형 2D(`zxing-wasm`/ZXing/ONNX) 폴백 훅.
5. **무손실 스캐너 입력 & GS1 R26.0 파서 (`lib/core/scanner-input.mjs`, `gs1.mjs`):**
   - **Web Serial (USB CDC):** `\r`/`\n` 전용 프레이밍으로 **`0x1D`(GS) 조기 절단 버그 원천 제거**, 원시 HEX·선행 0·`TRIGGER`/`NO_READ` 이벤트 보존.
   - **USB HID 한글 IME 가드:** KS X 5002 2벌식 하드웨어 스캔코드(`KeyA`–`KeyZ` + `Shift`/`CapsLock`, 겹모음·겹받침·도깨비불 포함) 즉시 영문 복원 + 가상 IME/붙여넣기 한글 제거 + `blur` 포커스 이탈 진단.
6. **21종 정적 MES 감사 통제(`B01`–`B21`) + 8종 KPI · Clopper–Pearson 95% LCL (`lib/audit/`, `telemetry.mjs`):**
   - 기존 웹 MES 소스를 스캔해 `JsBarcode(..., { margin: 0 })`, `25.4/203` 명목 DPI 드리프트, 음수 `margin-left` Quiet Zone 침범, 무체크섬 Code 39 우선 선택, `window.print()`, `0x1D` 파괴 정규식, 레거시 ZXing 단독 사용, 선행 0 `Number()` 절삭, 멱등키 누락 등을 즉시 적발합니다.

## 정직한 기술 경계 (Honest Boundaries)

> [!IMPORTANT]
> - **소프트웨어 역디코딩 ≠ ISO/IEC 실물 적합 검증:** 본 플러그인의 이중 디코딩·12종 열화 시험은 인쇄 전 디지털/기하 결함을 차단하지만, 실물 라벨의 **ISO/IEC 15416:2025 / 15415:2024 / 29158:2025** 등급 판정은 반드시 교정된 **ISO/IEC 15426-1/-2 검증기**로 수행해야 합니다. `validateIsoVerifierRecord()`는 합성 디코딩 결과를 ISO 등급으로 기록하려는 시도를 명시적으로 거부합니다.
> - **물리적 광학 한계:** `PPM < 1.0`, `MTF50 < 0.25`, 또는 모션 블러 `L_blur >= 2.0X` (`sinc(1) = 0`) 영역은 소프트웨어만으로 복구할 수 없으므로 물리 인쇄 품질·셔터·조명 개선이 선행되어야 합니다.
> - **로컬 전용 BQA 서버:** `barcode-bqa serve`는 루프백(`127.0.0.1`/`::1`) 바인딩과 16자 이상 `BQA_SERVER_TOKEN` Bearer 인증을 강제합니다. 상세 보안 경계는 [SECURITY.md](SECURITY.md)를 참고하세요.

## 문서 및 검증

- [웹 MES 드롭인 연동 가이드](docs/mes-integration.md) · [21개 정적 통제 명세 (B01–B21)](docs/controls.md) · [표준·물리·수치 검산](docs/standards-and-math.md) · [1차 참고 자료 50선](docs/references.md)
- 로컬 검증 실행 (`Node.js >= 22.16.0`, 외부 패키지 설치 없음):

```sh
npm test
npm run check:browser
npm run parity
node scripts/barcode-bqa.mjs check --project examples/mes-sample-good --fail-on-finding
```
