import {decodeSeed,fixtureCode} from '../fixture_totp.mjs';
import {setTimeout as delay} from 'node:timers/promises';

// Check the actual in-memory JSON. Chrome also saves it to Android Downloads.
// No identity, QR code, enrollment key or file ever goes to a test log.
export async function exportJourney({evaluate,wait,click,log,invoice,downloads}){
  const assert=(ok,label)=>{if(!ok)throw new Error(label);};
  const action='Exporter les données de l’entreprise';
  const field='.bill-verification input[autocomplete="one-time-code"]';
  const put=async code=>evaluate(([selector,value])=>{
    const input=document.querySelector(selector);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value);
    input.dispatchEvent(new Event('input',{bubbles:true}));
  },[field,code]);
  await evaluate(([entity,id])=>{
    const state={files:0,correct:false,digest:null};
    const original=URL.createObjectURL;
    URL.createObjectURL=function(value){
      const url=original.call(URL,value);
      if(value instanceof Blob && value.type.startsWith('application/json')){
        state.files++;
        void value.text().then(async text=>{
          const data=JSON.parse(text);
          const doc=data.documents?.[0];
          const bytes=await crypto.subtle.digest('SHA-256',await value.arrayBuffer());
          state.digest=Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
          state.correct=data.format==='clementplane-billing-fixture-v1'&&data.entity?.id===entity&&
            data.documents?.length===1&&doc?.id===id&&doc.status==='issued'&&
            doc.snapshot?.number==='QA-0001'&&doc.snapshot?.amounts?.gross===480&&
            data.archives?.length===1&&data.archives[0].document_id===id;
        }).catch(()=>{state.correct=false;});
      }
      return url;
    };
    window.__cpExport=state;
    window.__cpReset=()=>{URL.createObjectURL=original;delete window.__cpExport;delete window.__cpReset;};
  },[invoice.searchParams.get('emetteur'),invoice.searchParams.get('piece')]);
  try{
    downloads?.empty();
    await click(action);
    await wait('Second facteur non demandé',()=>!!document.querySelector('.bill-verification'));
    assert(await evaluate(()=>window.__cpExport.files===0),'Export prématuré');
    await click('Vérifier mon identité');
    await wait('Enrôlement indisponible',selector=>{
      return !!document.querySelector('.bill-verification details')&&!!document.querySelector(selector);
    },field);
    await click('Utiliser un QR code sur un autre appareil');
    await wait('QR indisponible',()=>{
      const qr=document.querySelector('.bill-verification img');
      return !!qr?.complete&&qr.naturalWidth>0;
    });
    await put('12');
    await click('Plus tard');
    await click('Reprendre la vérification');
    await wait('Champ du code non vidé',selector=>document.querySelector(selector)?.value==='',field);
    log('Export bloqué sans second facteur, reprise sans conservation du code');
    await click('Afficher ma clé','.bill-verification summary');
    const seed=decodeSeed(await evaluate(()=>document.querySelector('.bill-verification details[open] code')?.textContent));
    try{
      const valid=new Set([-2,-1,0,1,2].map(shift=>fixtureCode(seed,shift)));
      const wrong=['102435','212345','368901','428941','567810','697831'].find(code=>!valid.has(code));
      await put(wrong);
      await click('Valider le code');
      await wait('Refus du code de test non confirmé',()=>document.querySelector('.bill-verification [role=alert]')?.textContent.startsWith('Code non validé'));
      assert(await evaluate(()=>window.__cpExport.files===0),'Export après code refusé');
      if(Date.now()%30000>26000)await delay(4100);
      await put(fixtureCode(seed));
      await click('Valider le code');
      await wait('Validation locale indisponible',()=>!document.querySelector('.bill-verification')&&
        document.querySelector('.bill-export')?.textContent.includes('Identité vérifiée'));
    }finally{seed.fill(0);}
    assert(await evaluate(()=>window.__cpExport.files===0),'Export sans demande explicite');
    downloads?.empty();
    log('Code incorrect refusé et second facteur vérifié sans export automatique');
    await click(action);
    await wait('Dossier généré différent de la facture consultée',()=>window.__cpExport.correct);
    assert(await evaluate(()=>window.__cpExport.files===1),'Plusieurs fichiers produits');
    log('Un seul dossier en mémoire, une seule facture et une archive conformes à QA-0001');
    if(downloads){
      await downloads.check(await evaluate(()=>window.__cpExport.digest));
      log('Chrome a enregistré dans Téléchargements un seul fichier identique au dossier vérifié');
    }
  }finally{await evaluate(()=>window.__cpReset?.());}
}
