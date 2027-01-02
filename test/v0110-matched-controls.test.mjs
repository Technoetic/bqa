import test from "node:test";
import assert from "node:assert/strict";
import {buildMatchedControlSample as plan, clopperPearsonLowerBound} from "../lib/core/index.mjs";

const row = (arm, covariates, extra={}) => ({arm,covariates,outcome:arm==="treatment"?"PASS":"NO_READ",...extra});
const opts = {matchKeys:["printer","stock"]};
const eligible = (r) => r.buckets.filter(b => b.comparisonEligible);
const ids = (n) => ({eventId:"event-secret-"+n,labelId:"label-secret-"+n});

test("typed tuple keys separate old delimiter collision, numeric/string, and boolean/string values", () => {
  const result = plan([
    row("treatment",{printer:"a|stock:b",stock:"c"}),
    row("control",{printer:"a",stock:"b|stock:c"}),
    row("treatment",{printer:"P",stock:3}),
    row("control",{printer:"P",stock:"3"}),
    row("treatment",{printer:"P",stock:false}),
    row("control",{printer:"P",stock:"false"}),
  ],opts);
  assert.equal(result.buckets.length,6);
  assert.equal(eligible(result).length,0);
  assert.equal(result.totals.unmatchedTreatment,3);
  assert.equal(result.totals.unmatchedControl,3);
  assert.equal(result.totals.matchedControlSelected,0);
  assert.equal(result.coverage.excludedRows,0);
  assert.equal(new Set(result.buckets.map(b => b.bucketKey)).size,6);
  assert.ok(result.buckets.every(b => b.treatment.n?b.control.fprr===null:b.treatment.fprr===null));
});

test("missing, null, blank and inherited covariates never match literal na", () => {
  const result = plan([
    row("treatment",{}),
    row("treatment",{printer:null,stock:"x"}),
    row("treatment",{printer:" ",stock:"x"}),
    row("treatment",Object.create({printer:"na",stock:"na"})),
    row("control",{printer:"na",stock:"na"}),
    row("treatment",{printer:NaN,stock:"x"}),
    row("treatment",{printer:[],stock:"x"}),
  ],opts);
  assert.equal(result.coverage.exclusions.missingCovariates,4);
  assert.equal(result.coverage.exclusions.invalidCovariates,2);
  assert.equal(result.buckets.length,1);
  assert.equal(result.totals.unmatchedControl,1);
  assert.equal(result.totals.treatment,0);
});

test("legacy stratum keys require exact nonempty arity, preserve string types and report inferred arms", () => {
  const result = plan([
    {stratumKey:"P|film",outcome:"PASS"},
    {stratumKey:"P|film",outcome:"PASS",arm:"control"},
    {stratumKey:"P",outcome:"PASS",arm:"treatment"},
    {stratumKey:"P|film|extra",outcome:"PASS",arm:"treatment"},
    {stratumKey:"P|",outcome:"PASS"},
    {stratumKey:"P|film",outcome:"PASS",arm:"other"},
    {stratumKey:"P|film",outcome:"PASS",arm:null},
    {stratumKey:"P|film",outcome:"UNKNOWN",arm:"control"},
  ],opts);
  assert.equal(result.coverage.eligibleRows,2);
  assert.equal(result.coverage.exclusions.ambiguousLegacyStratum,2);
  assert.equal(result.coverage.exclusions.missingCovariates,1);
  assert.equal(result.coverage.exclusions.unknownArms,2);
  assert.equal(result.coverage.exclusions.invalidOutcomes,1);
  assert.equal(result.coverage.legacyTreatmentArmRows,1);
  assert.equal(result.coverage.legacyStratumRows,2);
  assert.equal(eligible(result).length,1);
  assert.equal(result.buckets[0].control.n,1);
  assert.equal(result.confidence.status,"descriptive_only");
});

test("tolerance bins are distinct from literal strings, finite safe bin indices only", () => {
  const result = plan([
    row("treatment",{printer:"P",stock:3}),
    row("control",{printer:"P",stock:3.1}),
    row("control",{printer:"P",stock:"12"}),
    row("control",{printer:"P",stock:Number.MAX_VALUE}),
  ],{...opts,tolerances:{stock:0.25}});
  assert.equal(result.coverage.exclusions.invalidCovariates,1);
  assert.equal(eligible(result).length,1);
  assert.equal(eligible(result)[0].control.n,1);
  assert.equal(result.totals.unmatchedControl,1);
  assert.equal(result.buckets.length,2);
});

test("all event and physical label duplicates are excluded, across arms and buckets, even if one row is invalid", () => {
  const result = plan([
    row("treatment",{printer:"P",stock:"A"},{eventId:5,labelId:"L1"}),
    row("control",{printer:"Q",stock:"B"},{triggerId:"5",physicalLabelId:"L2"}),
    row("treatment",{printer:"R",stock:"C"},{eventId:"E1",labelId:"L3"}),
    row("control",{printer:"R",stock:"C"},{eventId:"E2",physicalLabelId:"L3"}),
    row("treatment",{printer:"P",stock:"A"},{eventId:"E3",labelId:"L4"}),
    row("unknown",{}, {eventId:"E3",labelId:"L5"}),
    row("treatment",{printer:"P",stock:"A"},ids(1)),
    row("control",{printer:"P",stock:"A"},ids(2)),
  ],opts);
  assert.equal(result.coverage.duplicateEventIdRows,4);
  assert.equal(result.coverage.duplicateLabelIdRows,2);
  assert.equal(result.coverage.exclusions.duplicateIdentities,6);
  assert.equal(result.coverage.eligibleRows,2);
  assert.equal(eligible(result).length,1);
  assert.equal(result.totals.matchedTreatment,1);
  assert.equal(result.confidence.status,"descriptive_only");
  const output = JSON.stringify(result);
  assert.ok(!output.includes("event-secret"));
  assert.ok(!output.includes("label-secret"));
});

test("identities absent or explicitly invalid are distinct; same-row aliases are not duplicates", () => {
  const result = plan([
    row("treatment",{printer:"P",stock:"A"},{eventId:"E",triggerId:"E",labelId:"L"}),
    row("control",{printer:"P",stock:"A"},{eventId:null,labelId:{} }),
    row("control",{printer:"P",stock:"A"}),
    row("control",{printer:"P",stock:"A"},{eventId:"E2",labelId:"L2",physicalLabelId:"L2"}),
  ],opts);
  assert.equal(result.coverage.exclusions.invalidIdentities,1);
  assert.equal(result.coverage.duplicateEventIdRows,0);
  assert.equal(result.coverage.duplicateLabelIdRows,0);
  assert.equal(result.coverage.missingEventIdRows,1);
  assert.equal(result.coverage.missingLabelIdRows,1);
  assert.equal(eligible(result)[0].control.n,2);
});

test("only declared independent representative sampling with clean identities permits conditional bounds", () => {
  const data = [
    row("treatment",{printer:"P",stock:"A"},ids(1)),
    row("control",{printer:"P",stock:"A"},ids(2)),
    row("control",{printer:"P",stock:"A"},{...ids(3),outcome:"PASS"}),
    row("control",{printer:"P",stock:"B"},ids(4)),
  ];
  const plain = plan(data,opts);
  assert.equal(plain.buckets.find(b=>b.comparisonEligible).treatment.lcl95,null);
  const conditional = plan(data,{...opts,assumeIndependentRepresentativeObservations:true});
  assert.equal(conditional.confidence.status,"conditional_declared_sampling");
  assert.equal(conditional.confidence.independenceVerified,false);
  assert.equal(conditional.confidence.representativenessVerified,false);
  const matched = conditional.buckets.find(b=>b.comparisonEligible);
  assert.equal(matched.treatment.lcl95,clopperPearsonLowerBound(1,0));
  assert.equal(matched.control.lcl95,clopperPearsonLowerBound(2,1));
  assert.equal(conditional.buckets.find(b=>!b.comparisonEligible).control.lcl95,null);
  for (const broken of [
    [...data,row("control",{printer:"P",stock:"A"})],
    [...data,row("unknown",{printer:"P",stock:"A"},ids(5))],
    [...data,row("control",{printer:"P",stock:"A"},ids(2))],
    [...data,{...ids(5),outcome:"PASS",covariates:{printer:"P",stock:"A"}}],
  ]) {
    const result=plan(broken,{...opts,assumeIndependentRepresentativeObservations:true});
    assert.equal(result.confidence.status,"descriptive_only");
    assert.ok(result.buckets.every(b=>b.control.lcl95===null&&b.treatment.lcl95===null));
  }
});

test("coverage reconciles and unmatched counts distinguish sample cap from absent counterparts", () => {
  const data = [
    row("treatment",{printer:"P",stock:"A"}),
    row("treatment",{printer:"P",stock:"A"}),
    row("control",{printer:"P",stock:"A",payload:"secret-payload",unused:"private-extra"}),
    row("control",{printer:"P",stock:"A"}),
    row("control",{printer:"P",stock:"A"}),
    row("control",{printer:"P",stock:"B"}),
    row("treatment",{printer:"P",stock:"C"}),
    null,
  ];
  const result = plan(data,{...opts,nPerKey:1,seed:123});
  assert.deepEqual(result,plan(data,{...opts,nPerKey:1,seed:123}));
  assert.equal(result.coverage.providedRows,8);
  assert.equal(result.coverage.eligibleRows,7);
  assert.equal(result.coverage.excludedRows,1);
  assert.equal(Object.values(result.coverage.exclusions).reduce((a,b)=>a+b,0),1);
  assert.equal(result.totals.matchedTreatment,2);
  assert.equal(result.totals.matchedControlSelected,1);
  assert.equal(result.totals.matchedControlAvailable,3);
  assert.equal(result.totals.unmatchedControl,1);
  assert.equal(result.totals.unmatchedTreatment,1);
  assert.equal(result.totals.controlSelected,2);
  assert.equal(result.totals.controlUnselected,2);
  assert.ok(!JSON.stringify(result).includes("secret-payload"));
  assert.ok(!JSON.stringify(result).includes("private-extra"));
  for(const b of result.buckets) assert.equal(Object.keys(b.covariates).length,2);
});

test("invalid matching configuration fails before allocation", () => {
  for (const bad of [
    {matchKeys:[]},
    {matchKeys:Array(1)},
    {matchKeys:["printer","printer"]},
    {matchKeys:["printer",null]},
    {tolerances:{stock:0}},
    {tolerances:{notAField:1}},
    {treatmentArm:"control"},
    {controlArm:" "},
    {assumeIndependentRepresentativeObservations:"true"},
  ]) assert.throws(()=>plan([],{...opts,...bad}),/INVALID_CONTROL_OPTIONS/);
});
