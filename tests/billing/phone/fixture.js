// Build-time substitution in this standalone test only. No Supabase client,
// account, network, application storage or configuration is bundled.
export const billingEnabled=true,durablePilot=false;
export const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
export const grant={account_id:'camille',trainer_id:'camille-test',entity_id:'atelier',permission:'owner'};
let actor='camille',last=0;
export function selectActor(value){actor=value;}
export function readNumber(){return last;}
export const supabase={
  schema(name){
    if(name!=='billing_api')throw Error('Schéma inattendu');
    return {from(table){
      if(table!=='pilot_access')throw Error('Lecture inattendue');
      return {select(){return this;},order(){return this;},async abortSignal(signal){
        const id=actor;
        await wait(450);
        signal.throwIfAborted();
        if(id!==actor)throw Error('Compte modifié');
        last++;
        return {status:200,data:id===grant.account_id?[grant]:[]};
      }};
    }};
  }
};
export function localSession(id,end){
  const payload=btoa(JSON.stringify({sub:id,session_id:'essai-'+id,exp:end}));
  return {user:{id},expires_at:end,access_token:'local.'+payload+'.simulation'};
}
