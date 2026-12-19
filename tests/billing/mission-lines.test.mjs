import test from 'node:test';
import assert from 'node:assert/strict';
import {appendSessions, invoiceLine, linksReady, removeInvoiceLine} from '../../services/billing/mission-lines.mjs';

const first={mission_id:'same',origin:'personal',title:'Atelier',price:180,service_dates:['2026-12-10']};
const second={...first,origin:'organization',price:250};
const draft=()=>({lines:[invoiceLine('standard')],missions:[],notes:'BC'});
const add=(d,selected,kind='invoice')=>appendSessions(d,selected,'standard',kind);

test('Deux titres identiques et un brouillon rouvert après modification du prix et du libellé',()=>{
  const grouped=add(draft(),[first,second]);
  assert.deepEqual(grouped.lines.map(l=>l.unit_price),['180','250']);
  assert.deepEqual(grouped.missions.map(m=>m.line_number),[1,2]);
  grouped.lines[1].label='Intervention modifiée';
  grouped.lines[1].unit_price='275';
  const restored=JSON.parse(JSON.stringify(grouped));
  const kept=removeInvoiceLine(restored,0);
  assert.deepEqual(kept.missions,[{id:'same',origin:'organization',allocation:'final',line_number:1}]);
  assert.equal(kept.lines[0].label,'Intervention modifiée');
  assert.equal(kept.lines[0].unit_price,'275');
  assert.equal(kept.notes,'BC');
  assert.deepEqual(removeInvoiceLine(restored,1).missions,[grouped.missions[0]]);
  assert.equal(restored.missions[1].line_number,2);
  assert.equal(removeInvoiceLine(kept,0).missions.length,0);
});
test('Les frais libres sont indépendants des missions et le retrait renumérote les lignes suivantes',()=>{
  const manual=draft();
  manual.lines[0].service_dates=['2026-12-09'];
  const mixed=add(manual,[first],'deposit');
  assert.equal(mixed.missions[0].allocation,'partial');
  assert.equal(mixed.missions[0].line_number,2);
  const fees={...invoiceLine('standard'),label:'Frais de déplacement',unit_price:'28'};
  const more=add({...mixed,lines:[...mixed.lines,fees]},[second]);
  assert.deepEqual(more.missions.map(m=>m.line_number),[2,4]);
  const kept=removeInvoiceLine(removeInvoiceLine(more,0),0);
  assert.equal(kept.lines[0].label,fees.label);
  assert.deepEqual(kept.missions.map(m=>m.line_number),[2]);
  assert.equal(removeInvoiceLine(kept,0).missions[0].line_number,1);
});
test('Une session dont la désignation et le prix sont effacés garde sa ligne',()=>{
  const d=add(draft(),[{...first,title:'',price:null,service_dates:[]}]);
  const next=add(d,[second]);
  assert.equal(next.lines.length,2);
  assert.equal(next.missions[1].line_number,2);
});
test('Un ancien brouillon ne devine aucune correspondance et les numéros doivent être uniques',()=>{
  const legacy={...draft(),missions:[{id:'same',origin:'personal',allocation:'final'}]};
  const d=add(legacy,[second]);
  assert.equal(d.missions[0].line_number,undefined);
  assert.equal(d.missions[1].line_number,2);
  assert.equal(linksReady(d),false);
  assert.equal(linksReady(draft()),true);
  for(const n of [null,0,-1,'1',1.5,2,3])assert.equal(linksReady({...d,missions:[{line_number:n},d.missions[1]]}),false);
  assert.equal(linksReady({...d,missions:[{line_number:1},d.missions[1]]}),true);
  assert.equal(removeInvoiceLine(d,0).missions[0].line_number,undefined);
});
