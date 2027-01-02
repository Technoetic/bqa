# 출고 전 라벨 검증과 결함 영향 조회

주문이 `ABC`인데 생성기에 `ABD`가 전달되면 두 판독기가 모두 `ABD`를 읽어도 잘못된 라벨입니다. 이 경우를 찾으려면 주문 시스템이 따로 보관한 기준값이 필요합니다. 승인 기록을 보관하면 이후 저장된 파일의 변형과 특정 버전에서 생성한 라벨까지 확인할 수 있습니다.

## 주문 원문과 대조하기

[예제 기준값](../examples/label-reference.json)은 주문 번호 대신 시험용 식별자 `label-01`을 사용합니다. 외부 기준은 아래 세 필드만 있는 JSON 객체입니다.

- `labelId`는 재검사 전후에 유지할 라벨 식별자입니다. 공백만 있는 값과 제어문자를 제외하고 앞뒤 공백 없이 1~160자로 지정합니다.
- `symbology`는 `CODE128`, `GS1_128`, `CODE39`, `EAN13`, `ITF14`, `QR`, `DATAMATRIX`, `GS1_DATAMATRIX` 중 하나입니다.
- `payloadDigest`는 스캔으로 복원해야 할 원문 바이트의 SHA-256을 소문자 16진수 64자리로 기록합니다. 일반 텍스트는 UTF-8을 사용하며 줄바꿈을 덧붙이지 않습니다. GS1은 실제 구분 바이트 0x1D를 보존합니다. Code 39의 자동 Mod43 문자는 제외합니다. Digital Link를 요소 문자열로 변환하는 경우에는 그 결과로 기대하는 요소 문자열을 주문 측에서 따로 준비합니다.

예제 원문의 기준값을 별도로 계산할 수 있습니다.

```sh
node --input-type=module -e "import {createHash} from 'node:crypto'; console.log(createHash('sha256').update('ABC','utf8').digest('hex'))"
```

운영 환경에서는 검증 대상 파일이나 승인 결과에서 기준값을 복사하지 마세요. 원문과 판독기 등록부의 출처 및 변경 권한은 호스트가 관리합니다. 플러그인은 전달된 값의 일치 여부를 확인하며 출처를 인증하지 않습니다.

## 저장 파일을 다시 검사하기

저장소 루트에서 비어 있는 출력 경로를 지정합니다.

```sh
node scripts/barcode-bqa.mjs approve --symbology CODE128 --payload ABC --reference examples/label-reference.json --svg-out label.svg --png-out label.png --record-out approval.json --id run-01 --label-id label-01 --verification
node scripts/barcode-bqa.mjs verify-export --record approval.json --reference examples/label-reference.json --svg label.svg --png label.png
```

1. 승인 시점에 생성한 SVG와 1비트 PNG에서 바코드 도트를 복원합니다. 여백도 포함됩니다. 주문 원문이 다르면 `SOURCE_REFERENCE_MISMATCH`로 승인을 거부합니다. 외부 원문을 제공하지 않은 기존 호출은 `sourceReference: "not_provided"`로 구별합니다.
2. `--record-out`은 기존 경로를 덮어쓰지 않습니다. `--id`는 승인마다 새로 지정합니다. 같은 라벨의 재승인은 새 파일에 `--supersedes run-01`로 연결합니다. 파일 경로를 바꾸거나 여러 기기에서 수집할 때 ID의 유일성과 보관 순서는 호스트가 관리합니다.
3. `verify-export`에는 기록에 포함된 파일만 빠짐없이 제공합니다. 하나만 보관하려면 승인 때 해당 출력 옵션만 사용합니다. 파일 없이 발행한 기록은 영향 조회에만 쓸 수 있습니다. 파일 해시, 크기, 도트 밀도, 원문 판독값을 검사합니다. 두 파일의 도트가 같음을 확인한 뒤 그 도트맵을 자체 판독기와 ZXing으로 재판독합니다. Code 128과 GS1-128은 자체 판독기 두 개를 모두 검사하며 두 판독기를 한 계열로 셉니다.
4. 브라우저와 Node.js에서도 `getApprovalVerification(result)`, `createApprovalRecord(result, {id, labelId})`, `verifyLabelFiles(record, {svg, png}, sourceReference)`를 사용할 수 있습니다. `svg`는 문자열, `png`는 `Uint8Array`입니다. 원래 발급된 메모리 객체만 인쇄 작업을 만들 수 있습니다. 이력 파일이나 재검사 결과에는 인쇄 권한이 없습니다.

검사는 BarcodeQA가 만드는 정적 SVG와 비압축 1비트 PNG 형식에 한정합니다. 재압축·재편집한 파일도 원본과 다르면 거부합니다. SVG 하단의 가독문자(HRI)는 문자와 파일을 대조합니다. 폰트의 실제 인쇄 모양은 측정하지 않습니다. TPCL·ZPL의 도트맵 경로는 전송 전에 패킷에서 도트를 복원합니다. 프린터 자체 바코드 명령과 용지·리본의 물리적 결과는 별도 시험이 필요합니다.

## 어떤 라벨을 다시 확인해야 하나요

예를 들어 특정 SVG 출력기 버전에서 결함이 발견됐다고 가정합니다. 아래 예제는 위에서 만든 `approval.json` 한 건으로 영향 범위를 계산합니다. **가상 결함**을 사용합니다.

```js
import { readFileSync } from "node:fs";
import { approvalDependencies, traceApprovalImpact } from "./lib/core/index.mjs";

const record = JSON.parse(readFileSync("approval.json", "utf8"));
console.log(approvalDependencies(record));
const report = traceApprovalImpact({
  records: [record],
  notices: [{
    id: "training-01", type: "exporter", name: "svg", version: "0.12.0",
    symbology: "CODE128", reason: "교육용 SVG 재검사"
  }]
});
console.log(report.affected, report.rows[0].status); // 1 recheck_required
```

동일한 `{records, notices}` 객체를 JSON 파일에 저장하면 아래 명령으로 조회합니다.

```sh
node scripts/barcode-bqa.mjs impact --in archive.json
```

- `type`, `name`, `version`이 모두 일치하는 기록을 찾습니다. 필요하면 `symbology`로 더 좁힙니다. 정확한 이름은 `approvalDependencies`에서 확인합니다. 정규식이나 버전 범위는 해석하지 않습니다.
- 구성 요소는 `engine`, `encoder`, `reader`, `printer`(프린터 프로필), `sst`(규격 프리셋), `syntax`(GS1 형식), `exporter`(기록에 남긴 SVG·PNG)입니다. 자체 부품과 프리셋은 BarcodeQA 발행 버전을 사용합니다.
- 이전 승인부터 순서대로 넣습니다. 같은 라벨·형식·원문을 가진 선행 기록만 이어 붙일 수 있습니다. 중복 ID, 끊긴 연결이나 갈라지는 연결, 바뀐 기록은 오류입니다. 재승인하면 `replacedBy`로 후속 승인을 확인할 수 있고, 이전 기록의 재검사 사유도 남습니다.
- 종료 코드 0은 제공된 기록에서 일치 건이 없음을 의미합니다. 2는 재검사 대상이 있다는 뜻이고 1은 입력 또는 검증 오류입니다. 기록되지 않은 출력물, 오래된 미수집 기록과 누락된 공지는 이 범위에 포함되지 않습니다. 자동 회수나 자동 재인쇄는 하지 않습니다.

승인 기록에는 원문이나 이미지 대신 식별자와 요약값을 남깁니다. 짧은 값의 해시로도 원문을 유추할 수 있으므로 접근을 제한하세요. 체크섬은 우발적인 변형을 확인하는 용도입니다. 이력의 위변조 방지, 보존 기간, 삭제 방지와 변경 권한은 호스트에서 별도로 관리해야 합니다.

## 판독 기록을 등록하는 방법

v0.12.0부터 외부 판독 기록의 `dual_verified` 판정에는 별도 원문과 엔진 등록부가 필요합니다. 기존 ID 두 개만 있는 기록은 두 결과가 같더라도 독립 검증으로 승격하지 않습니다. 다음은 가상 등록부입니다.

```json
{
  "readers": [
    {"readerId":"A","engine":"zxing-cpp-wasm","version":"3.1.9","family":"zxing"},
    {"readerId":"B","engine":"pyzbar","version":"0.1.9","family":"zbar"}
  ]
}
```

기존 [판독 증거 필드](calibration-evidence.md)에 각 판독기의 `engine`, `version`, `symbology`를 추가합니다. `calibrate`에는 판독 기록과 등록부를 별도 파일로 제공합니다.

```sh
node scripts/barcode-bqa.mjs calibrate --in evidence.json --registry registry.json --reference examples/label-reference.json --claimed-status dual_verified
```

코드에서는 `classifyVerificationBasis(records, {readerRegistry: registry.readers, sourceReference, claimedStatus: "dual_verified"})`를 호출합니다. `readerChecks`의 `agreement`, `independent`, `sourceMatch`, `accepted`를 확인합니다. `calibrate` 명령의 정상 종료만으로 독립 검증이 확인되지는 않습니다.

같은 ZXing의 WASM과 Python 래퍼는 한 계열입니다. 중복 등록, 미등록 엔진, 버전 불일치, 같은 판독 실행의 재사용은 독립 검증 근거가 되지 않습니다. 등록한 엔진의 실제 탑재 여부와 독립성 검토는 운영자가 담당합니다. 별도의 검증기 실측만으로도 두 판독기가 일치했음을 증명할 수 없습니다.

[재현 시험](verification.md) · [참고한 검증 방법](references.md) · [릴리스 노트](releases/v0.12.0.md)
