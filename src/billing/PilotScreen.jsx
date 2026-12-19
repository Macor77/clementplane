// The manual mask survives focus, polling and session refresh in this tab.
// An access denial always unmounts the protected form.
export default function PilotScreen({scope,paused,privacy,denied,children}){
  if(scope===undefined)return <span role="status">Chargement…</span>;
  if(!scope)return denied;
  const covered=paused||privacy?.locked;
  return <>
    {privacy&&!covered&&<div className="bill-privacy">
      <button type="button" onClick={privacy.mask} title="Masquer avant de changer d’application">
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
    <div key={scope} data-pilot-paused={covered?'':undefined} inert={covered||undefined}
      style={{display:covered?'none':'contents'}}>
      {children}
    </div>
  </>;
}
