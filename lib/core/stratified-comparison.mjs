/**
 * Descriptive before/after comparison under a fixed, caller-supplied mix.
 * No inference of independence, intervention effect or ISO grade.
 */
const MAX_STRATA = 10000;
const MAX_COUNT = 1_000_000_000;
const MAX_WEIGHT = 1_000_000_000;
const isRecord = obj => obj !== null && typeof obj === "object" && !Array.isArray(obj);
const isId = id => typeof id === "string" && id.length <= 256 && id.trim() === id && id.length > 0;
const boundedInt = (n,max) => Number.isSafeInteger(n) && n >= 0 && n <= max;
const ratio = (num,den) => den ? num/den : null;
const compareIds = (a,b) => a < b ? -1 : a > b ? 1 : 0;

function ensure(ok, detail) {
  if (!ok) throw new Error("INVALID_STRATIFIED_COMPARISON: "+detail);
}
function keyed(rows, name, validate) {
  ensure(Array.isArray(rows) && rows.length <= MAX_STRATA,name+" must be a bounded array");
  const out=new Map();
  for (const row of rows) {
    ensure(isRecord(row) && isId(row.stratum),name+" requires a nonempty, bounded stratum ID");
    ensure(!out.has(row.stratum),name+" duplicate stratum ID");
    validate(row);
    out.set(row.stratum,row);
  }
  return out;
}
function checkCounts(row) {
  ensure(Object.hasOwn(row,"trials") && Object.hasOwn(row,"successes"),"specify missing counts explicitly as null");
  ensure(row.trials === null || boundedInt(row.trials,MAX_COUNT),"trials must be a bounded integer or null");
  ensure(row.successes === null || boundedInt(row.successes,MAX_COUNT),"successes must be a bounded integer or null");
  ensure(row.trials === null || row.successes === null || row.successes <= row.trials,"successes exceed trials");
  ensure(row.trials !== null || row.successes === null,"successes cannot be known without trials");
}
function describe(row) {
  if (!row) return {status:"missing",trials:null,successes:null,rate:null};
  const {trials,successes}=row;
  if (trials===null || successes===null) return {status:"unknown",trials,successes,rate:null};
  if (!trials) return {status:"zero_denominator",trials,successes,rate:null};
  return {status:"observed",trials,successes,rate:successes/trials};
}
function crude(rows) {
  let trials=0,successes=0,unknown=0,measured=0,zero=0;
  for (const row of rows.values()) {
    const d=describe(row);
    if (d.status==="unknown") { unknown++; continue; }
    trials+=d.trials;
    successes+=d.successes;
    if (d.status==="observed") measured++;
    else zero++;
  }
  return {rows:rows.size,measuredStrata:measured,zeroDenominatorStrata:zero,unknownStrata:unknown,
    measuredTrials:trials,measuredSuccesses:successes,observedOnlyRate:ratio(successes,trials),
    completeSuppliedCounts:unknown===0,
    rate:unknown===0?ratio(successes,trials):null};
}

/**
 * Input: {schemaVersion:1, weights:[{stratum,weight}], before/after:[{stratum,trials,successes}]}.
 * Positive integer relative weights must be declared independently of observed outcomes
 * to be interpreted as a planned reference mix; this cannot be authenticated here.
 * Absent rows, unknown counts and zero denominators prevent any standardization
 * over that side of the specified mix. Never drop them or renormalize.
 */
export function compareFixedStrata(input) {
  ensure(isRecord(input) && input.schemaVersion===1,"unsupported schemaVersion");
  const weights=keyed(input.weights,"weights",row=>{
    ensure(boundedInt(row.weight,MAX_WEIGHT) && row.weight>0,"weight must be a positive bounded integer");
  });
  ensure(weights.size>0,"at least one planned stratum is required");
  const before=keyed(input.before,"before",checkCounts);
  const after=keyed(input.after,"after",checkCounts);
  const ids=[...new Set([...weights.keys(),...before.keys(),...after.keys()])].sort(compareIds);
  const totalWeight=[...weights.values()].reduce((s,w)=>s+w.weight,0);
  const strata=ids.map(stratum=>{
    const weight=weights.get(stratum)?.weight??null;
    const b=describe(before.get(stratum)),a=describe(after.get(stratum));
    return {stratum,planned:weight!==null,weight,weightShare:weight===null?null:weight/totalWeight,before:b,after:a,
      observedBoth:b.status==="observed"&&a.status==="observed",
      rateDelta:b.rate!==null&&a.rate!==null?a.rate-b.rate:null};
  });
  const planned=strata.filter(s=>s.planned);
  const support=side=> {
    const observed=planned.filter(s=>s[side].status==="observed");
    const missing=planned.filter(s=>s[side].status!=="observed");
    const observedWeight=observed.reduce((sum,s)=>sum+s.weight,0);
    return {observedStrata:observed.length,plannedStrata:planned.length,observedWeight,
      plannedWeight:totalWeight,weightCoverage:observedWeight/totalWeight,
      unsupported:missing.map(s=>({stratum:s.stratum,status:s[side].status})),
      rate:missing.length===0?observed.reduce((sum,s)=>sum+s[side].rate*s.weightShare,0):null};
  };
  const b=support("before"),a=support("after");
  const common=planned.filter(s=>s.observedBoth);
  const commonWeight=common.reduce((sum,s)=>sum+s.weight,0);
  const rawBefore=crude(before),rawAfter=crude(after);
  const rawDelta=rawBefore.rate===null||rawAfter.rate===null?null:rawAfter.rate-rawBefore.rate;
  const fixedDelta=b.rate===null||a.rate===null?null:a.rate-b.rate;
  return {schemaVersion:1,scope:"descriptive fixed-mix comparison; no causality, independence, or physical ISO claim",
    weightPlan:{totalWeight,plannedStrata:weights.size,precommitmentVerified:false,renormalizesMissing:false},
    crude:{before:rawBefore,after:rawAfter,rateDelta:rawDelta},
    standardized:{before:b,after:a,rateDelta:fixedDelta,
      status:fixedDelta===null?"incomplete_planned_mix":"complete_planned_mix",
      commonStrata:common.length,commonWeight,commonWeightCoverage:commonWeight/totalWeight,
      directionReversal:rawDelta===null||fixedDelta===null?null:rawDelta*fixedDelta<0},
    unmatched:{beforeOnly:strata.filter(s=>before.has(s.stratum)&&!after.has(s.stratum)).map(s=>s.stratum),
      afterOnly:strata.filter(s=>after.has(s.stratum)&&!before.has(s.stratum)).map(s=>s.stratum),
      outsidePlan:strata.filter(s=>!s.planned).map(s=>s.stratum)},
    strata};
}
