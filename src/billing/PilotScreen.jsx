import { useId, useLayoutEffect, useRef } from 'react';

// The manual mask survives focus, polling and session refresh in this tab.
// An access denial always unmounts the protected form.
export default function PilotScreen({scope,paused,privacy,privacyHint,denied,children}){
  const hintId=useId();
  const container=useRef(null),position=useRef(null);
  const covered=paused||privacy?.locked;
  useLayoutEffect(()=>{
    // Capture before the form collapses. Never scroll another account,
    // a different invoice or a remounted page to the old position.
    if(!scope){position.current=null;return;}
    if(covered)return;
    const saved=position.current;
    position.current=null;
    if(saved&&saved.node===container.current&&saved.url===window.location.href)
      window.scrollTo({top:saved.y,left:saved.x,behavior:'instant'});
    function remember(){
      position.current={node:container.current,url:window.location.href,x:window.scrollX,y:window.scrollY};
    }
    window.addEventListener('cp-billing-masked',remember);
    return ()=>window.removeEventListener('cp-billing-masked',remember);
  },[scope,covered]);
  if(scope===undefined)return <span role="status">Chargement…</span>;
  if(!scope)return denied;
  return <>
    {privacy&&!covered&&privacyHint&&<p id={hintId} className="bill-privacy-hint">{privacyHint}</p>}
    {privacy&&!covered&&<div className="bill-privacy">
      <button type="button" onClick={privacy.mask} aria-describedby={privacyHint?hintId:undefined}
        title="Masquer avant de changer d’onglet ou d’application">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3 3l18 18M10 5.2q7-1 12 6.8a17 17 0 0 1-3 3.8M6.5 6.5Q4 8.3 2 12q8 11 15.5 5.5M9.8 9.8a3.1 3.1 0 0 0 4.4 4.4"/>
        </svg>Masquer
      </button>
    </div>}
    {privacy?.locked?<section className="bill-covered" aria-label="Affichage confidentiel">
      <p role="status">{privacy.revealing?'Vérification de ton accès…':'Facturation masquée'}</p>
      <button type="button" disabled={paused||privacy.revealing} onClick={privacy.reveal}>Réafficher</button>
    </section>:paused&&<p role="status">Vérification de ton accès à la facturation…</p>}
    <div ref={container} key={scope} data-pilot-paused={covered?'':undefined} inert={covered||undefined}
      style={{display:covered?'none':'contents'}}>
      {children}
    </div>
  </>;
}
