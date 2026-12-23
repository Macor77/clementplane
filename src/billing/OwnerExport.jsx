import {useRef,useState} from 'react';
import {collectExport} from '../../services/billing/export-pages.mjs';
import {rpc} from './client';
import {checkBillingAction} from './useBillingSignal';
import {useOperation} from './useOperation';

export default function OwnerExport({entity,screenSignal}){
  const op=useOperation('Clique à nouveau sur « Exporter les données de l’entreprise ».'),active=useRef(null);
  const [percent,show]=useState(null);
  async function download(){
    const screen=screenSignal(),controller=new AbortController();
    const stop=()=>controller.abort(screen.reason);
    const {signal}=controller;
    active.current=controller;show(null);
    screen.addEventListener('abort',stop,{once:true});
    try{
      const file=await collectExport(entity,rpc,signal,(done,total)=>show(Math.floor(done*100/total)));
      checkBillingAction(signal);
      const link=document.createElement('a');
      const url=URL.createObjectURL(file);
      link.href=url;link.download='Facturation-recette.json';
      try{link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),30000);}
    }catch(error){
      if(signal.aborted)throw new Error(screen.aborted?
        'Export interrompu. Relance-le si tu veux récupérer le dossier.':'Export annulé.');
      throw error;
    }finally{
      screen.removeEventListener('abort',stop);
      active.current=null;
    }
  }
  return <section className="bill-export" aria-label="Export de l’entreprise">
    <button type="button" disabled={op.busy}
      onClick={()=>op.run(download,'Téléchargement lancé. Conserve ce fichier dans un espace privé.')}>
      Exporter les données de l’entreprise
    </button>
    {op.busy&&<>
      <p role="status">{percent===null?'Préparation du dossier…':percent===100?
        'Vérification finale…':'Récupération des pièces · '+percent+' %'}</p>
      <progress aria-label="Récupération des pièces" max="100" value={percent??undefined}/>
      <button type="button" onClick={()=>active.current?.abort()}>Annuler l’export</button>
    </>}
    {op.verification}{op.feedback}
  </section>;
}
