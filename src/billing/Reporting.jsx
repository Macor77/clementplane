import {useEffect,useRef,useState} from 'react';
import {reportRows} from './client';
import {refreshReporting} from '../../services/billing/reporting.mjs';

// Simulation only. The session belongs to the mounted issuer workspace.
// Reopening it reconstructs the reports from the original documents and events.
export default function useReporting(entity,data) {
  const session=useRef(null);
  const [result,setResult]=useState(null);
  useEffect(()=>{
    if(!data)return;
    let active=true;
    refreshReporting(entity,data,reportRows,session.current,()=>active).then(next=>{
      if(!active||!next)return;
      session.current=next;
      setResult({entity,checks:next.checks});
    }).catch(()=>{
      if(active)setResult({entity,failed:true});
    });
    return ()=>{active=false;};
  },[entity,data]);
  return result?.entity===entity?result:null;
}
