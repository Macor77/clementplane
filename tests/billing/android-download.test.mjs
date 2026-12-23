import test from 'node:test';
import assert from 'node:assert/strict';
import {confirmation,monitorDownloads} from './android/downloads.mjs';

const name='Facturation-recette.json';
const item='<node text="'+name+'" package="com.android.chrome" />';
const button='<node text="Download" package="com.android.chrome" resource-id="com.android.chrome:id/positive_button" clickable="true" enabled="true" bounds="[10,80][90,110]" />';

test('Only confirm the single Chrome control for the expected download',()=>{
  assert.deepEqual(confirmation(item+button),['50','95']);
  for(const sample of [button,item+button+button,item+button+'Replace',item+button+'permissioncontroller',
    item.replace('json','pdf')+button,item+button.replace('chrome','other'),
    item+button.replace('Download','Allow'),item+button.replace('80','900')]){
    assert.equal(confirmation(sample),null);
  }
});

test('A download must be new, unique and unchanged even after closing the browser',async()=>{
  let names='',hash='f'.repeat(64),removed=0;
  const downloads=monitorDownloads((cmd,...args)=>{
    if(cmd==='ls')return names;
    assert.equal(args[0],'/sdcard/Download/'+name);
    if(cmd==='sha256sum')return hash+'  '+name;
    assert.equal(cmd,'rm');
    removed++;
    names='';
  });
  downloads.empty();
  names=name;
  assert.throws(downloads.empty);
  assert.throws(downloads.clear);
  await assert.rejects(downloads.check(null));
  await downloads.check(hash);
  names+='\nFacturation-recette (1).json';
  assert.throws(downloads.clear);
  names=name;
  hash='a'.repeat(64);
  assert.throws(downloads.clear);
  assert.equal(removed,0);
  hash='f'.repeat(64);
  downloads.clear();
  assert.equal(removed,1);
  assert.throws(downloads.clear);
});
