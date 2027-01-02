import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fixturePhysicalEvidence} from './calibration-provenance-fixture.mjs';
import {assessPredictorReliability, classifyVerificationBasis, calibrateConformalGradeInterval, analyzeFailureCooccurrence, overlayLabelDiagnostics} from '../lib/core/index.mjs';
import * as browser from '../dist/mes-barcode-bqa.mjs';

const mk = (n, substrate = 'paper', phys = 3, offset=0) => Array.from({length:n}, (_,i)=>({
  ...fixturePhysicalEvidence(i+offset), symbology:'CODE128', substrate, moduleDots:3,
  predictedGrade:3,physicalIsoGrade:phys,measuredByVerifier:true}));
const paired = (pairs, stratum={})=>[assessPredictorReliability(stratum,pairs),calibrateConformalGradeInterval(3,pairs,{stratum})];
const physical = (extra={})=>({type:'iso_verifier', ...fixturePhysicalEvidence(0),overallGrade:3.2,isCertification:true,...extra});

test('bare declared calibrated verifier and dual reader cannot promote; incomplete or contradictory provenance is rejected',()=>{
  for(const r of [{basis:'calibrated_iso_verifier'}, {basis:'dual_independent_reader'},physical({recordedAt:undefined}),physical({calibrationValidUntil:'2025-12-01'}),physical({overallGrade:3.23}),physical({labelId:''}),physical({verifierDeviceId:''}),physical({predicted:true})]){
    const out=classifyVerificationBasis([r],{claimedStatus:'iso_certified'});
    assert.equal(out.hasPhysicalIsoVerifier,false);assert.equal(out.weakBasisPromotion,true);assert.equal(out.isCertification,false);
  }
  const ok=classifyVerificationBasis([physical()],{claimedStatus:'iso_graded'});assert.equal(ok.strongestRank,4);assert.equal(ok.isCertification,false);
  const duplicate=classifyVerificationBasis([physical(),physical({recordId:'other'})],{claimedStatus:'iso_graded'}); assert.equal(duplicate.measuredCount,0);
  const result={recordId:'dual1',labelId:'label-1',basis:'dual_independent_reader',readersAgreed:true,readerResults:[{readerId:'R1',runId:'run1',labelId:'label-1',recordedAt:'2026-01-01',ok:true,payloadDigest:'a'.repeat(64)},{readerId:'R2',runId:'run2',labelId:'label-1',recordedAt:'2026-01-01',ok:true,payloadDigest:'a'.repeat(64)}]};
  const unpinned=classifyVerificationBasis([result]);
  assert.equal(unpinned.strongestRank,0);
  assert.equal(unpinned.readerChecks[0].agreement,true);
  assert.equal(unpinned.readerChecks[0].independent,false);
  for(const delta of [{readerId:'R1'},{runId:'run1'},{payloadDigest:'b'.repeat(64)},{labelId:'other'}]) assert.equal(classifyVerificationBasis([{...result,readerResults:[result.readerResults[0],{...result.readerResults[1],...delta}]}]).strongestRank,0);
});

test('bare and duplicate paired records cannot manufacture calibration sample size',()=>{
  const bare=Array.from({length:20},()=>({predictedGrade:3,physicalIsoGrade:3,measuredByVerifier:true}));
  for(const pairs of [bare, Array(10).fill(mk(1)[0]),mk(10).map(x=>({...x,runId:'same-run'}))]){
    const [r,c]=paired(pairs); assert.equal(r.verdict,'unmeasured');assert.equal(c.estimable,false);assert.equal(r.nMatched,c.nCalibration);
  }
  const rows=mk(10); const [r,c]=paired(rows);assert.equal(r.verdict,'reliable');assert.equal(c.estimable,true);assert.equal(r.nMatched,10);assert.equal(c.nCalibration,10);
  const repeated=[...rows,{...rows[0],substrate:'film'}];const [r2,c2]=paired(repeated,{substrate:'paper'});assert.equal(r2.nMatched,9);assert.equal(c2.nCalibration,9);assert.equal(c2.duplicateRecords,1);
  const contradictory=mk(10).map(r=>({...r,verifierRecord:{...fixturePhysicalEvidence(20),overallGrade:1}}));assert.equal(paired(contradictory)[0].nMatched,0);
});

test('same stratum in core, CLI and browser avoids 109-row pooled precision',()=>{
  const rows=[...mk(9,'paper',1),...mk(100,'film',3,9)]; const query={substrate:'paper'};
  const [r,c]=paired(rows,query);assert.equal(r.verdict,'unreliable');assert.equal(r.mae,2);assert.equal(r.nMatched,9);assert.equal(c.nCalibration,9);assert.equal(c.excludedStratum,100);assert.deepEqual([c.lowerGrade,c.upperGrade],[1,4]);
  assert.deepEqual(browser.assessPredictorReliability(query,rows),r);assert.deepEqual(browser.calibrateConformalGradeInterval(3,rows,{stratum:query}),c);
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bqa080-'));try{
    const f=path.join(dir,'input.json');fs.writeFileSync(f,JSON.stringify({stratum:query,predictedGrade:3,calibrationPairs:rows}));const out=spawnSync(process.execPath,['scripts/barcode-bqa.mjs','calibrate','--in',f,'--json'],{encoding:'utf8'});assert.equal(out.status,0,out.stderr);const result=JSON.parse(out.stdout);assert.deepEqual(result.reliability,r);assert.deepEqual(result.conformalInterval,c);
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
});

test('diagnose passes identical selected stratum to both calibration functions',async()=>{
  const rows=[...mk(9,'paper',1),...mk(100,'film',3,9)];
  const result=await overlayLabelDiagnostics({payload:'TEST080',symbology:'CODE128',moduleDots:3,printerProfileId:'toshiba-bfv4-gs-203',labelSpecId:'70x30'},{includeStress:false,calibrationPairs:rows,calibrationStratum:{substrate:'paper'}});
  const rel=result.panels.find(p=>p.id==='predictor_reliability');assert.equal(rel.status,'ok');assert.equal(rel.metrics.reliability.nMatched,9);assert.equal(rel.metrics.conformalInterval.nCalibration,9);
});

const spec={withCondition:{group:'target'},assumeWithinRunExchangeability:true,permutations:200,seed:42};
const positive=()=>Array.from({length:48},(_,i)=>({eventId:`e${i}`,runId:`r${Math.floor(i/12)}`,group:i%12<6?'target':'rest',outcome:i%12<5?'FAIL':'PASS'}));
test('UNKNOWN is not a failure and absent denominator is null, no run evidence means no claim',()=>{
  const events=Array.from({length:40},(_,i)=>({group:i<20?'target':'rest',outcome:i<20?'UNKNOWN':'PASS'}));const r=analyzeFailureCooccurrence(events,spec);
  assert.equal(r.unknownCount,20);assert.equal(r.counts.targetFails,0);assert.equal(r.counts.targetN,0);assert.equal(r.rates.targetFailureRate,null);assert.equal(r.permutationNull.pValue,null);assert.equal(r.readiness.claimAllowed,false);
  const mixed=analyzeFailureCooccurrence([{group:'target',outcome:'PASS',failed:true},{outcome:'FAIL'},{group:'target',failed:false}],spec);assert.equal(mixed.unknownCount,2);assert.equal(mixed.measuredCount,1);assert.equal(mixed.counts.targetFails,0);
});
test('permutations require complete unique runs, event identity and explicit conditional assumption',()=>{
  const rows=positive();const r=analyzeFailureCooccurrence(rows,spec);assert.equal(r.readiness.claimAllowed,true);assert.equal(r.permutationNull.method,'within_run_block_permutation');assert.equal(r.permutationNull.significant,true);assert.deepEqual(r,analyzeFailureCooccurrence(rows,spec));
  for(const bad of [rows.map(x=>({...x,runId:undefined})),rows.map(x=>({...x,eventId:undefined})),rows.map(x=>({...x,eventId:'same'})), rows.map(x=>({...x,runId:`${x.runId}-${x.group}`}))]){const b=analyzeFailureCooccurrence(bad,spec);assert.equal(b.readiness.claimAllowed,false);assert.equal(b.permutationNull.pValue,null);}
  assert.equal(analyzeFailureCooccurrence(rows,{...spec,assumeWithinRunExchangeability:false}).permutationNull.pValue,null);
});
