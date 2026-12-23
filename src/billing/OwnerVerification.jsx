import {useEffect,useId,useRef,useState} from 'react';
import {supabase} from '../lib/supabaseClient';
import {useAuth} from '../context/AuthContext';
import {sessionIdentity} from '../utils/trainerNavigation';
import {useBillingSignal} from './useBillingSignal';
import {durablePilot} from './config';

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
  useEffect(()=>{if(factor&&!paused&&!busy)input.current?.focus();},[factor,paused,busy]);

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
    {!factor||paused?<p role="status">Pour cette opération, confirme ton identité avec une application d’authentification.
      {durablePilot&&' Si tu en ajoutes une, conserve-la pour les prochaines vérifications de ton compte Clementplane.'}</p>:
      <>
        {factor.qr?<><p>Ajoute {durablePilot?'ton compte Clementplane':'ce compte d’essai'} dans ton application d’authentification en scannant ce QR code. Garde-le privé.</p>
          <img width="200" height="200" alt={durablePilot?'QR code d’inscription du compte Clementplane':'QR code d’inscription du compte d’essai'} src={factor.qr}/>
          <details><summary>Je suis sur le même téléphone</summary>
            <p>Dans ton application d’authentification, ajoute un compte avec une clé basée sur l’heure. Saisis cette clé sans la partager.</p>
            <code>{factor.secret}</code>
          </details></>:<p>Utilise le code Clementplane de ton application d’authentification.</p>}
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
