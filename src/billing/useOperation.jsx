import { useRef, useState } from 'react';

export function useOperation() {
  const lock=useRef(false), [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  async function run(work,success='') {
    if(lock.current)return;
    lock.current=true;setBusy(true);setError('');setNotice('');
    try { await work();setNotice(success); }
    catch(e){setError(e instanceof Error?e.message:'Opération non confirmée.');}
    finally{lock.current=false;setBusy(false);}
  }
  return {busy,run,feedback:<>{error&&<p role="alert" className="bill-error">{error}</p>}{notice&&<p role="status">{notice}</p>}</>};
}
