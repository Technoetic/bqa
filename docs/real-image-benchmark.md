# 외부 실사 판독 검증 (opt-in)

합성 손상 시험과 별개로 **실사 프레임**을 대상으로 내장 오프라인 판독기의 direct / retry-enabled 결과를 비교합니다. 이 도구는 사전 승인, 프린터·스캐너 성능 규격 또는 ISO 등급 검증기가 아닙니다. 모든 기본 기능은 그대로이며 Node.js 내장 모듈과 저장소의 기존 ZXing-C++ WASM만 사용합니다.

## 외부 데이터와 이용 허락

[BarBeR (ICPR 2024)](https://ditto.ing.unimore.it/barber/)는 8,748장, 9,818개 주석, 18개 심벌 형식의 실사 데이터입니다. 목표는 주로 검출·위치 찾기이며, VGG 형식의 폴리곤 주석에는 형식·PPE·문자열이 있습니다. 공식 페이지에서 CC BY-NC-SA 4.0 및 계정·이용 조건 동의가 명시되어 있으므로 조건을 충족하는 사용자가 직접 확보해야 합니다. 원본·주석·변환 이미지·그 해시 목록은 이 저장소에 포함하지 않습니다. 제조 현장 상업 이용 가능 여부를 별도로 확인하며, 형식이 1D 미상인 주석이나 바이트 정답이 불확실한 행을 제외하고 이유를 명시합니다. 데이터 전체를 실행한 결과는 아직 없습니다.

## 로컬 실행

1. 원본과 해당 이미지의 모든 주석을 같은 데이터 디렉터리에 확보합니다. 원본 해시와 주석 참조(버전/파일/폴리곤 ID 또는 주석 파일 해시)를 기록합니다. 한 원본에 같은 payload의 코드를 두 개 인쇄했으면 별개의 두 occurrence로 보존합니다. 주석이 누락되었거나 지원 범위 밖의 심벌이 섞인 프레임은 점수에 넣지 말고 제외 행으로 기록합니다. 0개 정답은 명시적으로 확인한 빈 프레임 대조군 전용입니다.
2. 전체 원본 프레임을 자르거나 확대/축소하지 않고 8-bit P5 PGM으로 변환합니다. 예를 들어 이미 설치한 ImageMagick을 사용하는 경우 다음 명령입니다. 이 변환 도구는 제품 런타임 의존성이 아닙니다.

   ```sh
   magick photo.jpg -colorspace Gray -depth 8 PGM:photo.pgm
   ```

   변환 명령·버전과 원본 및 PGM의 SHA-256을 기록합니다. 400만 픽셀 초과, 비적격 형식, 변환 오류를 조용히 빼지 않습니다. 문자 문자열만 제공하는 데이터셋은 정답과 실제 전달 바이트의 관계를 확인한 UTF-8 등 명시적 프로파일에서만 평가합니다. GS1 FNC1/GS 구분자, Code39 체크문자, 선행 영, 비 UTF-8·ECI 처리는 원본 정답을 임의 추정하거나 고치지 않습니다. ITF는 ITF-14 조건을 명확히 충족할 때만 그 형식으로 매핑합니다.

3. 같은 디렉터리에 아래 계약에 맞춘 JSON manifest를 만듭니다. 해시는 예시 자리 표시자 대신 실제 소문자 64자리의 SHA-256을 넣습니다. 지원 형식: CODE128, GS1_128, CODE39, EAN13, ITF14, QR, DATAMATRIX, GS1_DATAMATRIX. `bytesHex`는 원본 정답 바이트의 소문자 hex입니다.

   ```json
   {
     "schemaVersion": 1,
     "dataset": {
       "name": "local licensed test subset",
       "sourceUrl": "https://example.invalid/dataset",
       "revision": "release or immutable dataset ID",
       "license": "applicable terms",
       "annotationSource": "annotation version/URL/hash",
       "conversion": "ImageMagick version, exact conversion command"
     },
     "images": [
       {
         "id": "image-001",
         "annotationRef": "annotations.json#polygon-13",
         "original": {"path": "photo.jpg", "sha256": "<original SHA-256>"},
         "frame": {"path": "photo.pgm", "sha256": "<PGM SHA-256>"},
         "labels": [{"id": "polygon-13", "kind": "CODE128", "bytesHex": "4c4f54"}]
       },
       {"id": "image-002", "annotationRef": "annotations.json#polygon-14", "excludedReason": "unknown symbology"}
     ]
   }
   ```

   manifest가 전체 데이터 또는 선택한 사전 정의 subset의 inventory를 얼마나 완전히 담고 있는지는 작성자의 책임입니다. 동일 원본/프레임 파일 해시 반복, 중복 이미지 ID, 중복 물리 occurrence ID, 경로 탈출 및 파일 해시 불일치는 거부합니다. 원본 해시와 변환본 해시 일치가 변환 자체의 충실성이나 주석 진위를 보증하지는 않습니다.

4. 저장소 루트에서 실행합니다.

   ```sh
   node scripts/benchmark-real-images.mjs /path/to/manifest.json --budget-ms 500 > local-report.json
   ```

   실행은 네트워크·형식 필터·조준선·기대 payload 없이 전체 입력 프레임을 읽습니다. 원본과 PGM의 SHA-256, manifest SHA-256, 선언한 데이터 출처 및 Node 버전을 결과에 기록합니다. 파일/변환 실패, engine error, 오독, 위험 합격 또는 판독 시도 0건이면 종료 코드 2입니다. 미판독 자체는 기록할 대상이며 자동으로 승인하지 않습니다. 데이터는 가져오거나 공개하지 않습니다.

## 결과 해석

- `direct`: 복원하지 않은 오프라인 판독기, `retryEnabled`: 동일 입력의 복원 허용 실행. 후자는 원판독 후 실제 필요한 복원만 시도합니다. `rescuedAfterNoRead`는 첫 비교에서 미판독이었던 동일 프레임이 복원 경로로 정확한 형식·바이트를 반환한 수입니다.
- 단일 라벨의 **exact**, **wrong**, **noRead**, **rejected**, **unexpectedAmbiguous**를 분리합니다. 복수 라벨은 같은 GTIN 또는 payload라도 하나만 반환하면 **unsafeAccept**, 명시적 모호성 거부는 **blockedAmbiguous**입니다. 모든 다중 코드 검출 성공률을 측정하는 것이 아니라 프레임 단위 안전 판정 비교입니다. 지원되지 않는 코드는 별도로 제외하며 혼입 여부는 주석에 달려 있습니다.
- `engineError` 및 `inputErrors`는 정상 미판독이 아닙니다. `excluded`와 전체 선언 행 수를 함께 표시합니다.
- P95는 warm reader 초기화 이후 순차 호출의 nearest-rank 벽시계 시간입니다. 입력 IO·변환·초기화 제외, 복원 시간 예산은 soft limit입니다. 첫 호출/JIT 캐시 영향과 선후 실행 순서 차이가 있어 이 수치를 속도 향상이나 현장 SLA로 해석하지 않습니다.

## 개발 대조 시험 (소량 공개 실사, BarBeR 미실행)

BarBeR 다운로드에 계정 및 조건 확인이 필요해 별도의 공개 테스트 자료로 smoke test를 했습니다. [ZXing Java ean13-1](https://github.com/zxing/zxing/tree/3554d829775cc72a4ad581c282fc444b094b16af/core/src/test/resources/blackbox/ean13-1)의 PNG를 파일명 기준 앞 4개(1, 10, 12, 13)와 각 .txt의 정답으로 평가했습니다. 실제 상품 라벨 사진 640×480이며 ImageMagick 7.1.1-43에서 전체 이미지를 8-bit PGM으로 변환했습니다.

| 입력 | direct exact / wrong / no-read | retry-enabled exact / wrong / no-read |
|---|---:|---:|
| 공개 EAN13 실사 4장 | 4/0/0 | 4/0/0 |

Node v24에서 1회 실행, 입력 제외/오류 0, 복원으로 회복된 경우 0, P95 각각 55.46 ms / 19.28 ms(순서 효과가 있으므로 비교 속도 주장은 하지 않음). 이 자료는 ZXing 계열 알고리즘의 테스트 자료라 독립 일반화 검증이 아닙니다. 데이터 자체는 재배포하지 않습니다. 합성 회귀 시험은 같은 payload의 물리적 두 라벨, 형식/바이트 불일치, 경로·해시 검증 및 P95 산식을 별도로 확인합니다.

[BarBeR 공개 코드](https://github.com/Henvezz95/BarBeR)는 위치 검출과 평가 프로토콜의 참고 자료이며, [Beyond Visual Denoising](https://arxiv.org/abs/2612.27796)의 방법론과 같이 시각적 복원과 최종 목적 지표의 차이를 구분합니다. 어느 자료도 현장 판독률 보증이나 등급 인증으로 해석하지 않습니다.

## v0.11.0 paired evidence

`paired` reports the same-frame direct→retry-enabled transition matrix, singleton exact gains/losses and safety outcomes with errors and missing observations separate. It is a descriptive paired comparison, not independent physical-unit inference or a latency improvement test. See [statistical comparison](statistical-comparison.md).
