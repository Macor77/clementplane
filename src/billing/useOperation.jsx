import { useRef, useState } from 'react';

import OwnerVerification from './OwnerVerification';

export function useOperation(retryNotice) {
  const [verify,setVerify]=useState(false);
  const lock=useRef(false), [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  async function run(work,success='') {
    if(lock.current)return;
    lock.current=true;setBusy(true);setError('');setNotice('');setVerify(false);
    try { await work();setNotice(success); }
    catch(e){
      if(retryNotice&&['BILLING_SETTINGS_MFA_REQUIRED','BILLING_OWNER_MFA_REQUIRED','BILLING_SERIES_MFA_REQUIRED'].includes(e?.billingCode)){
        setVerify(true);
      }else setError(e instanceof Error?e.message:'Opération non confirmée.');
    }
    finally{lock.current=false;setBusy(false);}
  }
  const verification=verify&&<OwnerVerification onVerified={()=>{
    setVerify(false);setNotice('Identité vérifiée. '+retryNotice);
  }}/>;
  return {busy,run,verification,feedback:<>{error&&<p role="alert" className="bill-error">{error}</p>}{notice&&<p role="status">{notice}</p>}</>};
}
