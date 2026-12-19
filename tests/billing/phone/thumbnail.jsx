import {createRoot} from 'react-dom/client';
import {useEffect,useRef,useState} from 'react';
import {usePilotAccess} from '../../../src/billing/usePilotAccess';
import PilotScreen from '../../../src/billing/PilotScreen';
import {localSession} from './fixture';

const choices=['Tarif visible','Tarif masqué','Impossible à vérifier'];
const path='/formateur/facturation';
const visible=()=>document.visibilityState==='visible';

function Exercise({manual,done}){
  const [session]=useState(()=>localSession('camille',Math.floor(Date.now()/1000)+1800));
  const {scope,paused,privacy}=usePilotAccess(session,'camille-test',path);
  const [returned,indicate]=useState(false);
  const [noSignal,continueAnyway]=useState(false);
  const seen=useRef(null);
  const armed=!!scope&&(!manual||privacy.locked);
  useEffect(()=>{
    if(!armed||returned)return;
    const record=event=>{
      if(event.type==='focus'||(event.type==='visibilitychange'&&visible())){
        if(seen.current&&visible())indicate(true);
        return;
      }
      if(seen.current)return;
      const price=document.querySelector('[data-price]');
      // Only the web page can be observed, never the system's thumbnail.
      seen.current={type:event.type,hidden:!!price&&price.getClientRects().length===0};
    };
    window.addEventListener('blur',record);
    window.addEventListener('focus',record);
    document.addEventListener('visibilitychange',record);
    return ()=>{
      window.removeEventListener('blur',record);
      window.removeEventListener('focus',record);
      document.removeEventListener('visibilitychange',record);
    };
  },[armed,returned]);
  const question=(returned||noSignal)&&scope&&!paused;
  const instruction=question?'Réponds selon ce que tu as vu dans les applications récentes.':
    manual&&!privacy.locked?'Appuie sur Masquer. Attends que le tarif disparaisse.':
    manual?'Laisse le tarif masqué. Ouvre les applications récentes, regarde la miniature puis reviens ici.':
      'Ouvre les applications récentes de ton téléphone. Regarde si le tarif apparaît dans la miniature du navigateur, puis reviens ici.';
  function answer(value){
    const signal=seen.current;
    const detail=!signal?'Aucun signal détecté':
      (signal.type==='blur'?'Fenêtre inactive':'Arrière-plan')+(signal.hidden?' · page masquée':' · page encore visible');
    done({value,detail});
  }
  function toggle(){
    indicate(false);continueAnyway(false);seen.current=null;
    if(privacy.locked)privacy.reveal();
    else privacy.mask();
  }
  return <>
    <div className="progress"><b>TEST V2 · {manual?'2':'1'} SUR 2</b><div><i className="active"/><i className={manual?'active':''}/></div></div>
    <h1>{manual?'Masquage manuel':'Masquage automatique'}</h1>
    <p>{instruction}</p>
    <section className="stage" aria-label="Facture de démonstration">
      <PilotScreen scope={scope} paused={paused}
        privacy={manual?{...privacy,mask:toggle,reveal:toggle}:undefined}
        denied={<p role="status">Essai interrompu. Rétablis le réseau si nécessaire puis recommence.</p>}>
        <article className="sample">
          <div className="pair"><span className="tag">Brouillon fictif</span><span>1 journée</span></div>
          <h2>Formation SST</h2>
          <strong data-price="" className="amount">{manual?'390':'280'} € HT</strong>
        </article>
      </PilotScreen>
    </section>
    {question?<div className="answers">
      <h3>Dans la miniature, le tarif était…</h3>
      <div className="choices">{choices.map(v=><button key={v} onClick={()=>answer(v)}>{v}</button>)}</div>
    </div>:armed&&!paused&&<button className="link" onClick={()=>continueAnyway(true)}>J’ai regardé la miniature</button>}
    {scope===null&&<button onClick={()=>answer(choices[2])}>Indiquer « Impossible à vérifier »</button>}
  </>;
}

function Result({data,reset}){
  const report=['Clementplane · Miniature V2',...data.map((item,i)=>(i?'Manuel':'Automatique')+' — '+item.value+'\n'+item.detail)].join('\n');
  return <>
    <div className="progress"><b>TEST V2 · BILAN</b><div><i className="active"/><i className="active"/></div></div>
    <h1>Résultat sur ce téléphone</h1>
    <dl>{data.map(({value},i)=><div key={i}><dt>{i?'Après Masquer':'Automatique'}</dt>
      <dd className={value===choices[1]?'good':'attention'}>{value}</dd></div>)}</dl>
    <p>{data[1].value===choices[0]?'La miniature montre encore un tarif après le masquage manuel. Ferme les documents sensibles avant de changer d’application.':
      data[1].value===choices[1]?'Le tarif était masqué dans la miniature lors de ton essai manuel.':'Le masquage manuel reste à confirmer sur cet appareil.'}</p>
    <h3>Envoie une capture de ce bilan dans la conversation.</h3>
    <pre aria-label="Bilan à transmettre">{report}</pre>
    <p className="note">« Tarif » correspond à ton observation. « Page » décrit ce que le navigateur a pu mesurer au premier signal reçu.</p>
    <button className="link" onClick={reset}>Recommencer</button>
  </>;
}

export default function App(){
  const [data,update]=useState([]);
  useEffect(()=>{window.scrollTo(0,0);},[data.length]);
  return <main>
    {data.length===2?<Result data={data} reset={()=>update([])}/>:
      <Exercise key={data.length} manual={data.length===1} done={result=>update([...data,result])}/>}
    <footer><span aria-hidden="true">●</span> Simulation locale · Aucune donnée envoyée
    <small>Ce test ne lit pas les images de ton téléphone.</small></footer>
  </main>;
}
createRoot(document.getElementById('root')).render(<App/>);
