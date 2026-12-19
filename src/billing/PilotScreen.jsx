// Preserve the form only while the same scope is being checked. Losing
// permission unmounts the children, including pending download controls.
export default function PilotScreen({scope,paused,denied,children}){
  if(scope===undefined)return <span role="status">Chargement…</span>;
  if(!scope)return denied;
  return <>
    {paused&&<p role="status">Vérification de ton accès à la facturation…</p>}
    <div key={scope} data-pilot-paused={paused?'':undefined} inert={paused||undefined}
      style={{display:paused?'none':'contents'}}>
      {children}
    </div>
  </>;
}
