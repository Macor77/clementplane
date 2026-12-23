import { useLayoutEffect, useRef } from 'react';

// Keep the same form mounted while rechecking access on return.
export default function PilotScreen({scope:viewKey,paused,denied,children}){
  const container=useRef(null),position=useRef(null);
  useLayoutEffect(()=>{
    // Capture before the form collapses. Never scroll another account,
    // a different invoice or a remounted page to the old position.
    if(!viewKey){position.current=null;return;}
    if(paused)return;
    const saved=position.current;
    position.current=null;
    if(saved&&saved.node===container.current&&saved.url===window.location.href)
      window.scrollTo({top:saved.y,left:saved.x,behavior:'instant'});
    function remember(){
      if(document.visibilityState!=='visible')
        position.current={node:container.current,url:window.location.href,x:window.scrollX,y:window.scrollY};
    }
    // Capture before the access listener pauses the financial view.
    document.addEventListener('visibilitychange',remember,true);
    return ()=>document.removeEventListener('visibilitychange',remember,true);
  },[viewKey,paused]);
  if(viewKey===undefined)return <span role="status">Chargement…</span>;
  if(!viewKey)return denied;
  return <>
    {paused&&<p role="status">Vérification de ton accès à la facturation…</p>}
    <div ref={container} key={viewKey} data-pilot-paused={paused?'':undefined} inert={paused||undefined}
      style={{display:paused?'none':'contents'}}>
      {children}
    </div>
  </>;
}
