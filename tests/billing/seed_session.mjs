// Only the mock-session Playwright scenarios seed state. The phone lab
// signs in through GoTrue and must never import this module.
export async function setTestSession({value,event}){
  if(!/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(location.origin))throw new Error('Origine inattendue');
  const key='sb-127-auth-token';
  const db=await new Promise((resolve,reject)=>{
    const open=indexedDB.open('clementplane-local-auth',1);
    open.onupgradeneeded=()=>open.result.createObjectStore('session');
    open.onerror=()=>reject(new Error('Base indisponible'));
    open.onsuccess=()=>resolve(open.result);
  });
  try{
    await new Promise((resolve,reject)=>{
      const tx=db.transaction('session','readwrite',{durability:'strict'});
      tx.onabort=()=>reject(new Error('Préparation interrompue'));
      tx.objectStore('session').put(JSON.stringify(value),key);
      tx.oncomplete=()=>resolve();
    });
  }finally{db.close();}
  if(event){
    const channel=new BroadcastChannel(key);
    channel.postMessage({event,session:value});
    channel.close();
  }
}

export async function seedSession(context,base,value){
  if(base!=='http://127.0.0.1:4279')throw new Error('Origine inattendue');
  const page=await context.newPage();
  try{
    // Empty local document, no application code running during the transaction.
    await page.route('**/*',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><title>Test</title>'}));
    await page.goto(base+'/__session_test');
    await page.evaluate(setTestSession,{value});
  }finally{await page.close();}
  await context.addInitScript(()=>sessionStorage.setItem('timeforma_active_space','trainer'));
}
