import {setTimeout as delay} from 'node:timers/promises';

const name='Facturation-recette.json';
const directory='/sdcard/Download';
const file=directory+'/'+name;

// Only an explicit Chrome download confirmation for this exact fixture is
// eligible. Never accept device permissions, sign-in or an overwrite prompt.
export function confirmation(xml){
  if(/overwrite|replace|already exists|remplacer|existe déjà|permissioncontroller/i.test(xml))return null;
  const nodes=xml.match(/<node\b[^>]*>/g)||[];
  const chrome=nodes.filter(n=>n.includes('package="com.android.chrome"'));
  if(!chrome.some(n=>n.includes('text="'+name+'"')))return null;
  const buttons=chrome.filter(n=>/ text="(?:Download|Télécharger)"/i.test(n)&&
    / resource-id="com\.android\.chrome:id\/(?:positive_button|download_button)"/.test(n)&&
    n.includes('clickable="true"')&&n.includes('enabled="true"'));
  if(buttons.length!==1)return null;
  const box=buttons[0].match(/ bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
  if(!box)return null;
  const [x,y,right,bottom]=box.slice(1).map(Number);
  if(x>=right||y>=bottom||right>1080||bottom>2400)return null;
  return [String(Math.floor((x+right)/2)),String(Math.floor((y+bottom)/2))];
}

// The driver supplies only a shell bound to its fresh, disposable emulator.
// The file, its bytes, the digest and the native UI never enter CI logs.
export function monitorDownloads(shell){
  const list=()=>shell('ls','-1A',directory).split('\n').filter(n=>n&&n!=='.nomedia'&&n!=='.thumbnails');
  const empty=()=>{if(list().length)throw new Error('Dossier de téléchargement non vide avant autorisation');};
  const same=expected=>{
    const names=list();
    return names.length===1&&names[0]===name&&shell('sha256sum',file).split(/\s/)[0]===expected;
  };
  let verified=null;
  const check=async expected=>{
    if(typeof expected!=='string'||!/^[a-f0-9]{64}$/.test(expected))throw new Error('Empreinte de référence absente');
    let confirmed=false;
    for(let i=0;i<36;i++){
      if(same(expected)){
        await delay(550);
        if(!same(expected))throw new Error('Téléchargement instable');
        verified=expected;
        return;
      }
      if(!confirmed&&(i===6||i===16)){
        const path='/data/local/tmp/cp-download-dialog.xml';
        try{
          shell('uiautomator','dump',path);
          const point=confirmation(shell('cat',path));
          if(point){
            shell('input','tap',...point);
            confirmed=true;
          }
        }finally{shell('rm','-f',path);}
      }
      await delay(350);
    }
    const names=list();
    if(!names.length)throw new Error('Aucun téléchargement Android après autorisation');
    if(names.length>1)throw new Error('Téléchargement Android multiple ou partiel');
    throw new Error(names[0]===name?'Fichier enregistré différent de l’export':'Nom du téléchargement inattendu');
  };
  const clear=()=>{
    if(!verified||!same(verified))throw new Error('Export non retrouvé après fermeture');
    shell('rm',file);
    empty();
  };
  return {empty,check,clear};
}
