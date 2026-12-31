# MSA·SPC 근거 계약 (v0.10.0)

통계 진입점은 계속 opt-in이다. 승인, GS1 검사, 인쇄, 스캐너 판독, 기존 21개 통제나 13종 손상 조건은 변경하지 않았다. 반환된 통계치는 실물 바코드의 ISO 등급이나 MES 품질 승인으로 사용하지 않는다.

## MSA: 반복 측정과 클래스별 위험

`node scripts/barcode-bqa.mjs msa --mode attribute --in measurements.json`

입력 예시:

```json
{
  "options": {"independentItems": false, "alpha": 0.05},
  "records": [
    {"itemId": "label-1", "appraiser": "A", "trialId": "r1", "reference": false, "verdict": false},
    {"itemId": "label-1", "appraiser": "A", "trialId": "r2", "reference": false, "verdict": true},
    {"itemId": "label-1", "appraiser": "B", "trialId": "r1", "reference": false, "verdict": false},
    {"itemId": "label-1", "appraiser": "B", "trialId": "r2", "reference": false, "verdict": false}
  ]
}
```

- `itemId`는 물리 라벨(동일 GTIN과 다름), `appraiser`는 평가자, `trialId`는 같은 라벨/평가자 안의 반복 식별자다. 식별자는 문자열 또는 안전한 정수이며 숫자와 동일 문자열은 동일 ID다. 반복 중 일부만 ID를 제공하거나 동일 ID를 중복 제출하면 거부한다. 모든 ID를 생략한 기존 입력은 분석 가능하지만 반복을 명시적으로 대응시키지 않는다.
- `analysisVersion: 2`: `withinAppraiser`는 반복 전체가 일치한 라벨 비율, `betweenAppraisers`는 전체 평가자가 모든 반복에서 동일한 판정을 낸 라벨 비율이다. 일부 평가자가 없는 라벨은 그 분모에서 제외하고 `incompleteItems`로 기록한다.
- `vsReference.effectiveness`는 모든 반복 판정이 기준값과 일치한 라벨의 비율이다. 기준값이 없는 라벨은 제외되며 평가자별 데이터가 없으면 null이다. `missRate`와 `falseAcceptRate`는 기존처럼 전체 기준 라벨을 분모로 사용하지만, 반복 중 한 번이라도 해당 오류가 있으면 라벨 오류로 계산한다. v0.9.0의 첫 번째 행만 평가하는 의미에서 변경되므로 이전 보고서와 직접 비교하지 않는다.
- `missGivenGood`, `falseAcceptGivenBad`는 각각 정상 기준 라벨과 불량 기준 라벨을 분모로 사용한다. 정상 99개, 불량 1개를 모두 합격시키면 전체 오합격률 1%, 불량 기준 오합격률 100%다. `perTrial`은 행 기준으로 별도 집계한다. `perAlignedTrial`은 모든 평가자에서 같은 명시 trial ID가 있는 경우만 비교한다. 누락된 클래스/분모는 null이다.
- `independentItems:true`인 경우에만 라벨 단위 정확 이항 구간 계산(양측 Clopper–Pearson, alpha/2, 기존 보수적 소수점 내림 하한 재사용). 반복 행은 독립 모집단 표본이라고 가정하지 않아 신뢰구간을 반환하지 않는다. 선언은 검증되지 않으며 기준값 자체의 정확성도 인증하지 않는다. 평가자끼리 일치하더라도 같은 오류를 공유할 수 있다.

## SPC: 공정능력과 희귀 사건

`node scripts/barcode-bqa.mjs spc --mode ppk --in capability.json`

- 동일한 점수 3.0 10건, LSL 2.0을 입력하던 v0.9.0 결과는 약 4.5×10^15이었다. 필요한 꼬리 폭이 0 또는 수치적으로 정의되지 않으면 `ppk:null`, `status:"degenerate_tail"`.
- 꼬리 표본 수 제한: 독립 표본에서 0.135% 꼬리에 한 번 이상 관측될 확률 95%가 되기 위한 필요 표본(한쪽 2,218, 양쪽 Bonferroni 적용)을 기준으로, 미달 시 `ppk:null`, `empiricalPpk`는 비확정 서술값, `status:"insufficient_tail_support"`. 충분하더라도 `descriptive_only`, `capabilityEstablished:false`. 한 건 이상 꼬리 관측 가능성은 분위수 정밀도·안정 공정·독립성을 입증하지 않는다.
- Laney p′ 기준군이 모두 0 또는 모두 1이면 분산 추정 불능으로 `status:"degenerate_baseline"`, 경계/경보 null. 기존 정상적인 기준군의 계산은 바뀌지 않았다.

`node scripts/barcode-bqa.mjs spc --mode rare --in rare.json`

```json
{"trials": 100, "failures": 0, "independentTrials": true, "alpha": 0.05}
```

고정 개수 독립 Bernoulli 시험 조건부 양측 구간. 100건 중 실패 0건이어도 상한 약 3.62%이며 실패율 0임을 입증하지 않는다. 독립성 미선언 또는 분모 0이면 구간 null. 반복적 중간 확인에는 기존 anytime-valid 경로를 따로 사용한다.

`node scripts/barcode-bqa.mjs spc --mode g --in gaps.json`

```json
{"outcomes":[0,1,0,0,1,1,0],"options":{"p0":0.01,"alpha":0.05,"startsAfterEvent":false}}
```

실패가 1/true, 정상 0/false. 외부에서 고정한 기준 확률 p0에서 실패 사이 정상 건수 g의 하위 꼬리 확률 1−(1−p0)^(g+1), 상위 꼬리 확률 (1−p0)^g를 각각 alpha/2에 대조한다. 첫 실패 이전은 기준 실패 직후 시작함을 명시하지 않으면 좌측 검열, 마지막 미완료 간격은 우측 검열이며 경보에서 제외한다. 이는 개별 간격의 정확 기하분포 꼬리 확률일 뿐 반복 경보 전체의 오류율 보장은 아니다. 현장 확률이나 기준 공정이 검증되지 않았다면 결과는 진단 자료에 한한다.

## 검증

`node --test test/v0100-msa-spc-evidence.test.mjs test/v090-aim-sarif-spc-msa.test.mjs`

기준 원본에서 재현한 순서 의존, 불량 클래스 분모 누락, 0 분산 Ppk를 경계 시험에 넣었다. 구간은 무실패/전실패의 닫힌 형태와 독립 수치 기준(20건 중 5건), g-chart는 기하분포 닫힌 형태로 확인한다. 현장 측정 및 ISO 인증을 검증한 것이 아니다.
