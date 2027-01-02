# 통계 근거와 고정 구성비 비교 (v0.11.0)

기존 승인·스캐너 판독·MES 저장·인쇄 규칙과 무외부 의존성 원칙은 유지합니다. 이 분석은 실물 ISO 등급이나 현장 합격률을 인증하지 않습니다.

## P0: 미측정값과 모집단 주장 구분

`BarcodeTelemetryTracker.computeKpis()` 및 `GET /bqa/v1/kpi`의 기존 숫자 필드는 기존 연동을 위해 유지합니다. 숫자 `0`이 미측정의 자리표시자일 수 있으므로 품질 보고서는 새 `kpiEvidence`를 사용하십시오. 이 객체의 `kpis`는 분모가 없는 지표를 `null`로 표시하고 `denominators`는 유효 첫 시도, strata에 속하지 않은 시도, 명시적/미확인 음성 대조 결과, 판독시간 측정 건수를 분리합니다. `farStatus`와 `latencyStatus`는 `measured`, `partial`, `unmeasured`입니다. 생략된 음성 대조 판정은 실제 정상 판정으로 간주하지 않습니다. `e2eFirstPassCommitRate`는 확인된 최초 저장 비율이지 미확인 저장 실패율이 아닙니다. 보존 창과 누적 retry/layer count를 혼합하지 않습니다.

`assessStatisticalReadiness({totalFirstTriggers:2995})`는 이전 버전의 `testable` 대신 `no_claim`을 반환합니다. 신뢰하한의 조건부 해석에는 호출자가 실제 독립성을 `independentVerified:true`로 선언하고 모든 물리 라벨이 다르다는 유효한 `distinctLabels`와 `distinctLots`를 제공해야 합니다. 10건 이상이면 최소 두 로트가 필요합니다. 선언은 실제 표본 독립성·대표성·측정 장비를 인증하지 않습니다. `kpiEvidence.confidence`는 트래커 집계만으로 모집단 신뢰하한을 제공하지 않으며 legacy LCL은 가정에 조건부인 계산값입니다. 진단 overlay의 관측 차이는 탐색적 참고만 제공하며 확인되지 않은 유의확률·신뢰하한을 증거로 표시하지 않습니다.

## P1: 관측 대조군의 매칭

`buildMatchedControlSample(snapshot, {matchKeys:["printer","stock"], nPerKey:3, seed:42})`의 `analysisVersion:2`는 타입과 경계를 갖는 JSON tuple key를 사용합니다. 숫자·문자열·boolean·수치 bin은 각각 구분하고, 미입력/빈 값은 실제 문자열 `na`와 매칭하지 않습니다. 기존 `stratumKey`는 구분자 개수와 키 개수가 정확히 맞을 때만 문자열로 사용합니다. arm 생략 시 기존 treatment 추정을 유지하되 명시합니다. 알 수 없는 arm/결과·불완전/부적격 covariate·중복 물리 labelId/physicalLabelId 또는 eventId/triggerId는 제외하고 수량을 보고합니다. 업무 ID는 호출자가 제공하는 불투명한 식별자이며 GTIN이나 payload와 동일하지 않습니다. 서로 다른 관측이 실제로 독립인지는 검증하지 않습니다. 민감하지 않은 covariate만 구성하십시오; 물리 ID·원본 payload는 보고서에 포함하지 않습니다.

`comparisonEligible`, `coverage`, `totals`로 양쪽이 있는 stratum, 대조 불가 건수, 선택/미선택/제외 건수를 확인합니다. 대조군만 있는 stratum의 과거 선택 개수는 유지되지만 매칭 결과에 합산하지 않습니다. 관측 없는 비율과 기본 LCL은 null입니다. 모든 행의 명시 arm, 유효하고 고유한 물리/이벤트 ID, 제외 행 없음 및 `assumeIndependentRepresentativeObservations:true` 조건에서만 매칭된 bucket의 조건부 LCL을 노출합니다. 허위 선언을 검증할 수 없고 이것은 인과 효과나 대표성의 입증이 아닙니다.

## P2: 고정 가중치로 공정 구성 변화 진단

```sh
node scripts/compare-strata.mjs examples/fixed-mix-comparison.json
```

`compareFixedStrata`는 core와 browser bundle에도 노출됩니다. 입력은 `schemaVersion:1`, 비교 전에 정한 `weights` (`stratum`, 양의 정수 `weight`), `before`/`after` (`stratum`, `trials`, `successes`)입니다. 개수는 음이 아닌 제한 정수 또는 명시적 null입니다. 키 중복, 잘못된 개수는 거부합니다. `crude`는 제공된 원시 구성비, `standardized`는 고정 구성비, 공통 범위·계획 밖 strata·누락·미측정·0 분모는 별도로 기록합니다. 미지원 계획 strata 가중치를 조용히 제외하거나 재정규화하지 않으며 전체 비교 불능이면 null 및 CLI 종료 코드 2입니다. 계획 사전 지정 자체는 입증할 수 없습니다.

| 고정 합성 대조 | 이전 | 이후 |
| --- | ---: | ---: |
| stock-A | 90/100 (90%) | 19/20 (95%) |
| stock-B | 5/10 (50%) | 54/100 (54%) |
| 단순 합계 | 95/110 (86.36%) | 73/120 (60.83%) |
| 같은 1:1 가중치 | 70% | 74.5% |

두 그룹의 판독률이 개선됐으나 표본 구성 변화로 단순 비율의 방향이 반대가 되는 통제입니다. 이 결과는 관측 비교이지 원인 식별, 개선율 보증, 실제 공정 성능이 아닙니다.

기존 [실사 벤치마크](real-image-benchmark.md)는 같은 프레임의 direct/retry-enabled 결과를 `paired`로 교차 집계합니다. 정확 판독의 획득·손실·유지, 위험 합격 변화, 오류와 누락을 분리하여 두 경로의 주변 합계만으로 해석하지 않습니다. 독립 단위가 검증되지 않았으므로 대응 검정의 유의성이나 속도 향상은 주장하지 않습니다.

## 연구 방법론

[NIST 측정 관리](https://www.itl.nist.gov/div898/handbook/mpc/section2/mpc21.htm), [BioQ 측정 근거](https://bioq.bio/docs), [AstroQ 대조군 계약](https://astroq.ai3discovery.com/docs), [배치 효과 논문](https://arxiv.org/abs/2612.29045), [영상 평가 논문](https://arxiv.org/abs/2612.36374) 및 [statsmodels 대응·층화표](https://github.com/statsmodels/statsmodels/blob/main/statsmodels/stats/contingency_tables.py)의 평가 설계만 참고했습니다. 새 라이브러리, 데이터셋, API 또는 자격 증명은 런타임에 포함하지 않습니다.
