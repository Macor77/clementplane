import {createHmac} from 'node:crypto';

// Standard six-digit TOTP for the fresh, disposable GoTrue enrollment only.
// No external identity, environment-provided key or persisted authenticator.
export function decodeSeed(secret){
  if(typeof secret!=='string'||!/^[A-Z2-7]{16,128}={0,6}$/.test(secret))throw new Error('format TOTP inattendu');
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const seed=Buffer.alloc(Math.floor(secret.replace(/=+$/,'').length*5/8));
  let value=0,bits=0,pos=0;
  for(const c of secret){
    if(c==='=')break;
    value=(value<<5)|alphabet.indexOf(c);
    bits+=5;
    if(bits>=8){
      bits-=8;
      seed[pos++]=(value>>>bits)&255;
    }
  }
  return seed;
}
export function fixtureCode(seed,shift=0){
  const step=Buffer.alloc(8);
  step.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)+shift));
  const mac=createHmac('sha1',seed).update(step).digest();
  const number=mac.readUInt32BE(mac[mac.length-1]&15)&0x7fffffff;
  mac.fill(0);
  return String(number%1000000).padStart(6,'0');
}
