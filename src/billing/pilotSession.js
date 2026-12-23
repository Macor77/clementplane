// The server authenticates every request. This additional local deadline
// can only shorten display time, never extend the server's permission.
export function pilotDeadline(session){
  try{
    const token=session.access_token.split('.');
    if(token.length!==3||!token[2])return 0;
    const body=JSON.parse(atob(token[1].replace(/-/g,'+').replace(/_/g,'/')));
    if(!body.session_id||typeof body.session_id!=='string'||!body.sub||body.sub!==session.user.id||
        !Number.isSafeInteger(body.exp)||!Number.isSafeInteger(session.expires_at))return 0;
    const end=Math.min(body.exp,session.expires_at)*1000;
    return Number.isSafeInteger(end)&&end>0?end:0;
  }catch{return 0;}
}
