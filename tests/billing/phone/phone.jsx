import {createRoot} from 'react-dom/client';
import {useEffect,useRef,useState} from 'react';
import {usePilotAccess} from '../../../src/billing/usePilotAccess';
import PilotScreen from '../../../src/billing/PilotScreen';
import {checkBillingAction,useBillingSignal} from '../../../src/billing/useBillingSignal';
import {Field} from '../../../src/billing/forms';
import {localSession,readNumber,selectActor,wait} from './fixture';

const titles=['Reprendre la saisie','Laisser expirer la session','Changer de compte'];
const now=()=>Math.floor(Date.now()/1000);
const showing=()=>document.visibilityState==='visible';
const present=()=>document.querySelector('[data-draft]');
const cash=()=>document.querySelector('[data-draft] select');
const results=['Brouillon masqué et retrouvé','Aperçu du téléphone','Session expirée','Export interrompu au changement de compte'];
const ok='Vérifié',skip='Non testé',failed='À vérifier';
const permissionLabel='Accès fermé';
function Draft({step,prepare,begin,started,onSelect}){
  const [amount,update]=useState('240');
  const signal=useBillingSignal(step);
  return <article data-draft="">
    <div className="pair"><span className="tag">Brouillon</span><span>Camille Martin</span></div>
    <h2>Formation SST</h2><p>Atelier Horizon · 1 journée</p>
    {step===0?<Field label="Tarif de la journée" value={amount}
      options={['240','280'].map(v=>[v,v+' € HT'])}
      onChange={v=>{update(v);onSelect(v);}}/>:<strong className="amount">240 € HT</strong>}
    {step===1&&<button disabled={started} onClick={begin}>{started?'Expiration en cours…':'Faire expirer la session'}</button>}
    {step===2&&<button disabled={started} onClick={()=>prepare(signal())}>{started?'Préparation en cours…':'Tester le changement de compte'}</button>}
  </article>;
}
function Session({actor,end,step,advance}){
  const {scope,paused}=usePilotAccess(localSession(actor,end),actor+'-test','/formateur/facturation');
  return <PilotScreen scope={scope} paused={paused}
    denied={<p className="denied" role="status">{permissionLabel} · {actor==='lou'?'Lou, hors pilote':'Camille'}</p>}>
    <Draft step={step} {...advance}/>
  </PilotScreen>;
}
function Test({step,save}){
  const [actor,setActor]=useState('camille'),[end,deadline]=useState(()=>now()+900);
  const [selected,select]=useState(false),[round,returned]=useState(null);
  const [started,start]=useState(false),[outcome,setOutcome]=useState(null);
  const run=useRef(true);
  useEffect(()=>{
    run.current=true;
    return ()=>{run.current=false;};
  },[]);
  useEffect(()=>{
    if(step!==0||!selected||round!==null)return;
    let before,masked=false,waiting=false;
    const visibility=()=>{
      if(!showing()){
        before=readNumber();
        const field=cash();
        masked=!!field&&field.value==='280'&&!field.getClientRects().length&&
          !!field.closest('[data-pilot-paused][inert]');
        waiting=false;
      }else if(before!==undefined)waiting=true;
    };
    document.addEventListener('visibilitychange',visibility);
    const check=setInterval(()=>{
      if(!waiting||!showing()||readNumber()<=before)return;
      const field=cash();
      if(!field||!field.getClientRects().length)return;
      returned(masked&&field.value==='280');
    },80);
    return ()=>{clearInterval(check);document.removeEventListener('visibilitychange',visibility);};
  },[selected,round,step]);
  async function begin(){
    start(true);
    const expiration=now()+4;
    deadline(expiration);
    await wait(expiration*1000-Date.now()+350);
    if(run.current)setOutcome(showing()&&navigator.onLine!==false&&!present()&&!!document.querySelector('.denied'));
  }
  async function prepare(signal){
    start(true);
    await wait(450);
    if(!run.current)return;
    const uninterrupted=showing()&&!signal.aborted;
    const n=readNumber();
    selectActor('lou');setActor('lou');
    // Simulate a delayed export reply. No file is ever written.
    await wait(1350);
    if(!run.current)return;
    let stopped=false;
    try{checkBillingAction(signal);}catch(e){stopped=e.name==='AbortError'&&signal.aborted;}
    setOutcome(uninterrupted&&stopped&&readNumber()>n&&showing()&&navigator.onLine!==false&&
      !present()&&!!document.querySelector('.denied'));
  }
  function onSelect(value){select(value==='280');returned(null);}
  const instructions=[
    !selected?'Choisis 280 € HT dans le brouillon fictif.':round===null?
      'Ouvre le sélecteur d’applications. Regarde si le tarif apparaît dans la miniature. Passe à une autre application, puis reviens ici.':
      'Le téléphone peut garder sa propre image de l’écran. Indique ce que tu as vu dans la miniature.',
    'Lance le test et reste ici quatre secondes. Le brouillon doit disparaître à la fin de la session fictive.',
    'Un export fictif démarre avec Camille. Le test bascule ensuite sur Lou, qui ne fait pas partie du pilote. Aucun fichier ne sera créé.'
  ];
  return <>
    <h1>{titles[step]}</h1>
    <p className="instructions">{instructions[step]}</p>
    <section className="stage">
      <Session key={actor} {...{actor,end,step}} advance={{prepare,begin,started,onSelect}}/>
    </section>
    <div aria-live="polite">
    {step===0&&selected&&round!==null&&<>
      <p className={round?'ok':'fail'}>{round?'Saisie masquée puis retrouvée.':'Masquage ou reprise à vérifier.'}</p>
      <h3>Le tarif était-il visible dans la miniature ?</h3>
      <div className="choices">{[['Non, il était masqué','Masqué'],['Oui, il était visible','Visible'],['Impossible à voir','Non observé']].map(([label,v])=>
        <button key={v} onClick={()=>save([round?ok:failed,v])}>{label}</button>)}</div>
    </>}
    {step!==0&&outcome!==null&&<>
      <p className={outcome?'ok':'fail'}>{outcome?(step===1?'Brouillon fermé à l’expiration.':'Export bloqué. Lou ne voit pas la facture.'):'Résultat non confirmé. Refaire le test sans quitter cette page.'}</p>
      <button onClick={()=>save([outcome?ok:failed])}>{step===1?'Continuer':'Voir le bilan'}</button>
    </>}
    </div>
    {step===0&&selected&&round===null&&<p className="note">Si rien ne se passe au retour, passe cette étape. Elle apparaîtra comme non testée.</p>}
    {outcome===null&&round===null&&!started&&<button className="link" onClick={()=>save(step===0?[skip,'Non observé']:[skip])}>Passer cette étape</button>}
  </>;
}

function Summary({values,reset}){
  const [copied,confirm]=useState('');
  const report=['Clementplane · Test mobile · Simulation',...results.map((name,i)=>name+' — '+values[i])].join('\n');
  const successful=values.every(v=>v===ok||v==='Masqué');
  async function copy(){
    try{await navigator.clipboard.writeText(report);confirm('Bilan copié.');}
    catch{
      const area=document.querySelector('textarea');if(!area)return;area.focus();area.select();area.setSelectionRange(0,area.value.length);
      confirm('Texte sélectionné. Choisis Copier.');
    }
  }
  return <><h1>Bilan sur cet appareil</h1>
    <p>{successful?'Les trois exercices sont réussis et la miniature masquait le tarif.':'Retrouve les points à vérifier et les étapes non testées ci-dessous.'}</p>
    <dl>{results.map((label,i)=><div key={i}><dt>{label}</dt>
      <dd className={values[i]===ok||values[i]==='Masqué'?'good':'attention'}>{values[i]}</dd></div>)}</dl>
    <p className="note">La miniature correspond à ton observation. Les autres résultats viennent du navigateur. Les comptes et le serveur sont simulés.</p>
    <button onClick={copy}>Copier le bilan</button>
    {copied&&<p className="note" role="status">{copied}</p>}
    {copied!=='Bilan copié.'&&<textarea aria-label="Bilan à copier" readOnly rows="6" value={report}/>}
    <button className="link" onClick={reset}>Recommencer</button>
  </>;
}
export default function App(){
  const [step,move]=useState(0),[values,save]=useState([]),[attempt,restart]=useState(0);
  const [online,setOnline]=useState(navigator.onLine!==false);
  useEffect(()=>{
    const update=()=>setOnline(navigator.onLine!==false);
    window.addEventListener('online',update);window.addEventListener('offline',update);
    return ()=>{window.removeEventListener('online',update);window.removeEventListener('offline',update);};
  },[]);
  useEffect(()=>{window.scrollTo(0,0);const title=document.querySelector('h1');if(title){title.tabIndex=-1;title.focus({preventScroll:true});}},[step,attempt]);
  function next(entries){save([...values,...entries]);selectActor('camille');move(step+1);}
  function reset(){selectActor('camille');save([]);move(0);restart(attempt+1);}
  return <main>
    <div className="progress"><b>{step<3?'EXERCICE '+(step+1)+' SUR 3':'FIN DU TEST'}</b>
      <div>{titles.map((name,i)=><i key={name} className={i<=step?'active':''}/>)}</div></div>
    {step===3?<Summary values={values} reset={reset}/>:!online?
      <><h1>Appareil hors ligne</h1><p>La facturation se ferme hors connexion. Rétablis le réseau pour reprendre ce test. Ce fichier ne contacte aucun serveur.</p></>:
      <Test key={attempt+'-'+step} step={step} save={next}/>}
    <footer><span aria-hidden="true">●</span> Simulation locale · Aucune donnée envoyée
    <small>Le rechargement du fichier efface le bilan.</small></footer>
  </main>;
}
createRoot(document.getElementById('root')).render(<App/>);
