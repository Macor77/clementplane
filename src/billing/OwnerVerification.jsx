import {useEffect,useId,useRef,useState} from 'react';
import {supabase} from '../lib/supabaseClient';
import {useAuth} from '../context/AuthContext';
import {sessionIdentity} from '../utils/trainerNavigation';
import {useBillingSignal} from './useBillingSignal';
import {durablePilot} from './config';

// Keep setup material inside this enrollment. Opening a store or an
// authenticator must not create another factor or submit the parent form.
function SetupGuide({factor}){
  const [manual,setManual]=useState(()=>!!factor.secret &&
    !!window.matchMedia?.('(pointer: coarse), (max-width: 700px)').matches);
  const [ready,setReady]=useState(false),[copy,setCopy]=useState('');
  const key=useRef(null),step=useRef(null),guide=useRef(null);
  useEffect(()=>{
    // Leave the keyboard closed and show the instructions above the code.
    guide.current?.focus();
    const hide=()=>{
      if(document.visibilityState!=='visible'&&key.current)key.current.open=false;
    };
    document.addEventListener('visibilitychange',hide);
    return ()=>document.removeEventListener('visibilitychange',hide);
  },[]);
  async function copyKey(){
    if(!factor.secret||document.visibilityState!=='visible')return;
    try{
      await navigator.clipboard.writeText(factor.secret);
      setCopy('done');
      if(key.current)key.current.open=false;
    }catch{
      setCopy('manual');
      if(key.current&&document.visibilityState==='visible')key.current.open=true;
    }
  }
  function changeMethod(){
    setCopy('');
    setManual(!manual);
    step.current?.focus();
  }
  return <div className="bill-setup-guide">
    <h4 tabIndex={-1} ref={guide}>1. Installe une application d’authentification</h4>
    {!ready?<><p>Elle génère un code à six chiffres sur ton téléphone pour protéger ta facturation. Tu peux utiliser Google Authenticator gratuitement.</p>
      <div className="bill-stores">
        <a target="_blank" rel="noopener noreferrer" href="https://play.google.com/store/apps/details?id=com.google.android.apps.authenticator2&hl=fr">Télécharger sur Android</a>
        <a target="_blank" rel="noopener noreferrer" href="https://apps.apple.com/fr/app/google-authenticator/id388497605">Télécharger sur iPhone</a>
      </div>
      <button type="button" className="bill-setup-link" onClick={()=>{setReady(true);step.current?.focus();}}>J’ai déjà une application d’authentification</button>
    </>:<button type="button" className="bill-setup-link" onClick={()=>setReady(false)}>Revoir les liens de téléchargement</button>}
    <h4 ref={step} tabIndex={-1}>2. Ajoute Clementplane dans ton application</h4>
    {manual?<><p>Sur ce téléphone, copie la clé puis ouvre Google Authenticator. Garde cette page ouverte.</p>
      <button type="button" className="bill-primary" onClick={copyKey}>Copier ma clé de configuration</button>
      <div role="status">{copy==='done'?'Clé copiée. Colle-la uniquement dans ton application d’authentification.':
        copy==='manual'?'Copie automatique indisponible. Sélectionne la clé ci-dessous puis choisis « Copier ».':''}</div>
      <details ref={key}><summary>Afficher ma clé</summary><code>{factor.secret}</code></details>
      <ol>
        <li>Touche <strong>+</strong> ou <strong>Ajouter un code</strong>, puis <strong>Saisir une clé de configuration</strong>.</li>
        <li>Nomme le compte <strong>Clementplane</strong> et colle la clé dans <strong>Votre clé</strong>.</li>
        <li>Choisis <strong>Basé sur l’heure</strong>, puis <strong>Ajouter</strong>.</li>
      </ol>
      <button type="button" className="bill-setup-link" onClick={changeMethod}>Utiliser un QR code sur un autre appareil</button>
    </>:<><p>Sur ton téléphone, ouvre Google Authenticator. Touche <strong>+</strong> ou <strong>Ajouter un code</strong>, puis <strong>Scanner un QR code</strong>. Scanne le code affiché ici.</p>
      <img width="200" height="200" alt={durablePilot?'QR code d’inscription du compte Clementplane':'QR code d’inscription du compte d’essai'} src={factor.qr}/>
      {factor.secret&&<button type="button" className="bill-setup-link" onClick={changeMethod}>Je suis sur le même téléphone</button>}
    </>}
    <small>Garde la clé, le QR code et tes codes de vérification privés.</small>
    <h4>3. Reviens dans Clementplane</h4>
    <p>Saisis le code à six chiffres affiché pour Clementplane, puis touche <strong>Valider le code</strong>. Conserve l’application pour les prochaines vérifications.</p>
  </div>;
}

// The server decides when an owner needs a second factor. A verified code
// never retries a write or starts a download on the owner's behalf.
export default function OwnerVerification({onVerified}){
  const {session}=useAuth();
  const screen=useBillingSignal(sessionIdentity(session));
  const [factor,setFactor]=useState(null),[code,setCode]=useState('');
  const [paused,setPaused]=useState(false);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const lock=useRef(false),input=useRef(null),title=useId();
  useEffect(()=>{
    const clear=()=>{if(document.visibilityState!=='visible')setCode('');};
    document.addEventListener('visibilitychange',clear);
    return ()=>document.removeEventListener('visibilitychange',clear);
  },[]);
  useEffect(()=>{if(factor&&(!factor.qr||error)&&!paused&&!busy)input.current?.focus();},[factor,paused,busy,error]);

  async function verify(event){
    event.preventDefault();
    if(lock.current)return;
    if(paused){setPaused(false);return;}
    lock.current=true;
    setBusy(true);setError('');
    try{
      const signal=screen();
      const auth=supabase.auth;
      const {data,error:unavailable}=await auth.getSession();
      signal.throwIfAborted();
      if(unavailable||!session?.user?.id||data.session?.user?.id!==session.user.id||
          sessionIdentity(data.session)!==sessionIdentity(session))throw Error();
      const assurance=await auth.mfa.getAuthenticatorAssuranceLevel();
      signal.throwIfAborted();
      if(assurance.error)throw Error();
      if(assurance.data.currentLevel==='aal2'){
        onVerified();
        return;
      }
      if(!factor){
        const list=await auth.mfa.listFactors();
        signal.throwIfAborted();
        if(list.error)throw Error();
        const active=list.data.totp.find(item=>item.status==='verified');
        if(active){setFactor({id:active.id});return;}
        // A previously abandoned setup may still exist after navigation.
        const setup=await auth.mfa.enroll({
          factorType:'totp',issuer:durablePilot?'Clementplane':'Clementplane · Essai',friendlyName:'Clementplane · '+crypto.randomUUID().slice(0,8),
        });
        signal.throwIfAborted();
        if(setup.error||!setup.data?.totp?.qr_code)throw Error();
        setFactor({id:setup.data.id,qr:setup.data.totp.qr_code,secret:setup.data.totp.secret});
        return;
      }
      if(!/^[0-9]{6}$/.test(code))throw Error();
      setCode('');
      const result=await auth.mfa.challengeAndVerify({factorId:factor.id,code});
      signal.throwIfAborted();
      if(result.error||result.data?.user?.id!==session.user.id)throw Error();
      onVerified();
    }catch{
      setCode('');
      setError(factor?'Code non validé. Vérifie ta connexion et essaie le prochain code de ton application.':
        'Vérification indisponible. Vérifie ta connexion puis réessaie.');
    }finally{
      lock.current=false;
      setBusy(false);
    }
  }

  return <form className="bill-card bill-verification" aria-labelledby={title} onSubmit={verify}>
    <h3 id={title}>Double authentification</h3>
    {!factor||paused?<p role="status">{paused?'Reprends la configuration avec la même application.':
      'Pour sécuriser ta facturation, confirme ton identité avec un code à six chiffres. Une application d’authentification sur ton téléphone génère ce code. Si tu n’en as pas encore, on te guide à l’étape suivante.'}</p>:
      <>
        {factor.qr?<SetupGuide factor={factor}/>:<p>Ouvre ton application d’authentification et utilise le code Clementplane à six chiffres.</p>}
        <label className="bill-field">Code à six chiffres
          <input ref={input} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}"
            required maxLength={6} disabled={busy} value={code} onChange={event=>setCode(event.target.value)}/>
        </label>
      </>}
    {error&&<p role="alert" className="bill-error">{error}</p>}
    <div className="bill-tools">
      <button className="bill-primary" type="submit" disabled={busy}>{paused?'Reprendre la vérification':factor?'Valider le code':'Vérifier mon identité'}</button>
      {factor&&!paused&&<button type="button" disabled={busy} onClick={()=>{setPaused(true);setCode('');setError('');}}>Plus tard</button>}
    </div>
  </form>;
}
