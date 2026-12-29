import test from 'node:test';
import assert from 'node:assert/strict';
import {billingDay} from '../../services/billing/billing-day.mjs';
import {openingNumber,prepareSeries,readReference,validPlan} from '../../services/billing/series-format.mjs';

const dec='2026-12-29',jan='2027-01-01';
const first={mode:'first',prefix:'FA-',min_digits:4,period:'fixed'};
const resume={mode:'resume',last_reference:'FA2026-261',last_issue_date:'2026-12-28'};
const approved=plan=>({...plan,issuer_confirmed:true,previous_stopped:plan.mode==='resume',reconciled:plan.mode==='resume'});
const build=(values,day=dec)=>prepareSeries(values,day).plan;

test('The five example formats advance on the Paris issue day and do not infer a restart',()=>{
  assert.equal(prepareSeries(resume,dec).period,'year');
  assert.equal(prepareSeries(resume,dec).continuation,'262');
  assert.equal(prepareSeries({...resume,last_reference:'FA2026-0261'},dec).continuation,'0262');
  assert.equal(build(resume),null);
  for(const [last_reference,reset_year,restart_width,now,next] of [
    ['FA2026-261',true,1,'FA2026-262','FA2027-1'],
    ['FA2026-261',false,1,'FA2026-262','FA2027-262'],
    ['FA-2026-261',true,3,'FA-2026-262','FA-2027-001'],
    ['2026-12-0261',true,4,'2026-12-0262','2027-01-0001'],
    ['FA-0261',undefined,undefined,'FA-0262','FA-0262'],
    ['0261',undefined,undefined,'0262','0262'],
  ]){
    const fields={...resume,last_reference,reset_year,restart_width};
    const plan=build(fields);
    assert.equal(plan.expected_next,now);
    assert.equal(openingNumber(plan,jan),next);
    assert.equal(build(fields,jan).expected_next,next);
    assert.ok(validPlan(approved(plan),jan));
  }
});

test('Optional zeros start only when the imported year ends',()=>{
  const annual={...resume,reset_year:true};
  const base=build(annual);
  assert.deepEqual(base,{...resume,prefix:'FA',period:'year',separator:'-',reset_year:true,min_digits:1,
    opening_day:dec,expected_next:'FA2026-262'});
  const longer=build({...annual,restart_width:6});
  assert.equal(longer.expected_next,'FA2026-262');
  assert.equal(openingNumber(longer,jan),'FA2027-000001');
  const short=build({...annual,last_reference:'FA2026-0261',restart_width:1});
  assert.equal(short.expected_next,'FA2026-0262');
  assert.equal(openingNumber(short,jan),'FA2027-1');
  assert.equal(build({...annual,last_reference:'FA2026-0261'},jan).expected_next,'FA2027-0001');
  assert.equal(build({...annual,last_reference:'FA2026-9999'}).expected_next,'FA2026-10000');
  assert.equal(build({...annual,last_reference:'FA2026-999999999999998'}).expected_next,'FA2026-999999999999999');
});

test('Year and month advance without monthly restarts and support a slash separator',()=>{
  const imported={...resume,last_reference:'F/2026/10/0042',last_issue_date:'2026-10-28',reset_year:true};
  const plan=build(imported);
  assert.equal(plan.prefix,'F/');
  assert.equal(plan.separator,'/');
  assert.equal(plan.expected_next,'F/2026/12/0043');
  assert.equal(openingNumber(plan,'2029-03-01'),'F/2029/03/0001');
  assert.equal(build({...imported,reset_year:false},'2029-03-01').expected_next,'F/2029/03/0043');
  assert.equal(openingNumber(plan,'2026-12-01'),null);
});

test('First series can be plain, fixed, annual or year/month with no external history',()=>{
  const plain=build({...first,prefix:'',min_digits:1});
  assert.equal(plain.expected_next,'1');
  assert.deepEqual(build(first),{mode:'first',prefix:'FA-',min_digits:4,expected_next:'FA-0001',
    last_reference:null,last_issue_date:null});
  const dated={...first,period:'year',prefix:'FA',separator:'-',min_digits:1};
  assert.equal(build(dated),null);
  const annual=build({...dated,reset_year:true});
  assert.equal(annual.expected_next,'FA2026-1');
  assert.equal(openingNumber(annual,jan),'FA2027-1');
  const monthly=build({...dated,period:'month',separator:'/',prefix:'',min_digits:2,reset_year:false});
  assert.equal(monthly.expected_next,'2026/12/01');
  assert.equal(openingNumber(monthly,'2027-02-01'),'2027/02/01');
  assert.ok(validPlan(approved(monthly),jan));
});

test('A stale preview cannot masquerade as a new opening and the original approval stays readable',()=>{
  const dayBefore=billingDay(0,new Date('2026-12-31T22:59:59Z'));
  const dayAfter=billingDay(0,new Date('2026-12-31T23:00:00Z'));
  assert.equal(dayBefore,'2026-12-31');
  assert.equal(dayAfter,jan);
  const plan=approved(build({...resume,reset_year:true},dayBefore));
  assert.ok(validPlan(plan,dayAfter));
  assert.ok(!validPlan({...plan,opening_day:dayAfter},dayAfter));
  assert.ok(!validPlan(plan,dayBefore.slice(0,8)+'30'));
  assert.ok(!validPlan({...plan,last_issue_date:'2025-12-28'},dayAfter));
  for(const k of ['period','separator','opening_day','reset_year']){
    const bad={...plan};
    delete bad[k];
    assert.ok(!validPlan(bad,dayAfter));
  }
});

test('Fixed historical plans retain their original meaning, even for date-like prefixes',()=>{
  const fixed=approved({...resume,prefix:'FA2026-',min_digits:3,expected_next:'FA2026-262'});
  assert.ok(validPlan(fixed,jan));
  assert.ok(!validPlan({...fixed,reset_year:true},jan));
  const wide=approved({...resume,last_reference:'FA-10000',prefix:'FA-',min_digits:4,expected_next:'FA-10001'});
  assert.ok(validPlan(wide,jan));
  const numeric=build({...resume,last_reference:'0099',reset_year:true});
  assert.ok(!Object.hasOwn(numeric,'period')&&!Object.hasOwn(numeric,'reset_year'));
  assert.equal(numeric.expected_next,'0100');
  assert.ok(!validPlan({...approved(numeric),min_digits:1},jan));
});

test('Reject inconsistent dates, unsupported references, overflow and tampered options',()=>{
  for(const last_reference of ['FA2025-261','2026-11-261','2026/12-261','2026-13-261',
    'F 0001','FA-0000','FA2026-999999999999999','FA-1000000000000000','FA-42Z','12FA-']){
    assert.ok(!build({...resume,last_reference,reset_year:true}),last_reference);
  }
  for(const last_issue_date of ['2026-02-29','2026-12-30','0000-01-01','2026','',undefined]){
    assert.ok(!build({...resume,last_issue_date,reset_year:false}));
  }
  assert.equal(readReference('FA1-0261').prefix,'FA1-');
  for(const [period,limit] of [['year',19],['month',16],['fixed',24]]){
    const opening={...first,period,reset_year:true,separator:'-',prefix:'A'.repeat(limit)};
    assert.ok(build(opening));
    assert.ok(!build({...opening,prefix:opening.prefix+'A'}));
  }
  const plan=approved(build({...resume,reset_year:true}));
  for(const patch of [{issuer_confirmed:false},{reconciled:false},{previous_stopped:false},
    {separator:'_'},{reset_year:'true'},{mode:'other'},{min_digits:0},{min_digits:16},
    {last_reference:'FA2026-262'},{last_reference:'FB2026-261'},{opening_day:'2026-02-29'},
    {expected_next:'FA2026-263'},{period:'day'},{prefix:'FA2'}]){
    assert.ok(!validPlan({...plan,...patch},dec),JSON.stringify(patch));
  }
});
