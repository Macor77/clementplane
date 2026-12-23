// Independent, read-only inspection. Neither the session nor its contents
// leave the browser. A missing database must not pass the logout check.
export async function sessionMatches(email){
  const legacy=/^sb-.*-auth-token(?:$|-user$|-code-verifier$)/;
  if([localStorage,sessionStorage].some(storage=>Object.keys(storage).some(k=>legacy.test(k))))return false;
  const db=await new Promise((resolve,reject)=>{
    const req=indexedDB.open('clementplane-local-auth',1);
    req.onupgradeneeded=()=>req.transaction.abort();
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(new Error('Stockage absent'));
  });
  try{
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction('session','readonly');
      const store=tx.objectStore('session');
      const keys=store.getAllKeys(),value=store.get('sb-127-auth-token');
      tx.onabort=()=>reject(new Error('Lecture interrompue'));
      tx.oncomplete=()=>{
        if(email===null)return resolve(keys.result.length===0);
        const entries=keys.result.filter(k=>/^sb-.*-auth-token$/.test(k));
        if(entries.length!==1||!value.result)return resolve(false);
        try{
          const data=JSON.parse(value.result);
          resolve(!!data.access_token&&!!data.user?.id&&data.user.email===email);
        }catch{resolve(false);}
      };
    });
  }finally{db.close();}
}
