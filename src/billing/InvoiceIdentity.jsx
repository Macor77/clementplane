import {useEffect,useRef,useState} from 'react';
import {Field} from './forms';
import {durablePilot} from './config';

export function InvoiceLogo({logo}) {
  const ref=useRef(null);
  useEffect(()=>{
    if(!logo || !ref.current)return;
    const context=ref.current.getContext('2d'),image=context.createImageData(logo.w,logo.h);
    const bytes=atob(logo.rgb);
    for(let i=0,j=0;i<bytes.length;i+=3,j+=4){
      image.data[j]=bytes.charCodeAt(i);image.data[j+1]=bytes.charCodeAt(i+1);
      image.data[j+2]=bytes.charCodeAt(i+2);image.data[j+3]=255;
    }
    context.putImageData(image,0,0);
  },[logo]);
  return logo?<canvas className="bill-invoice-logo" ref={ref} width={logo.w} height={logo.h} role="img" aria-label="Logo de l’entreprise"/>:null;
}

// Check source dimensions before asking the browser to decode a raster upload.
function dimensions(bytes) {
  const v=new DataView(bytes);
  if(v.byteLength>=24 && v.getUint32(0)===0x89504e47 && v.getUint32(4)===0x0d0a1a0a && v.getUint32(12)===0x49484452)
    return [v.getUint32(16),v.getUint32(20)];
  if(v.byteLength>4 && v.getUint16(0)===0xffd8){
    let pos=2;
    while(pos+8<v.byteLength && v.getUint8(pos++)===255){
      while(pos<v.byteLength && v.getUint8(pos)===255)pos++;
      if(pos+7>=v.byteLength)break;
      const marker=v.getUint8(pos++),length=v.getUint16(pos);
      if(length<2 || pos+length>v.byteLength || marker===0xda)break;
      if([0xc0,0xc1,0xc2].includes(marker))return [v.getUint16(pos+5),v.getUint16(pos+3)];
      pos+=length;
    }
  }
  throw Error('Choisis une image PNG ou JPEG valide.');
}
async function readLogo(file) {
  if(file.size>4*1024*1024)throw Error('Choisis un logo de moins de 4 Mo.');
  const [width,height]=dimensions(await file.arrayBuffer());
  if(!width||!height||width>6000||height>6000||width*height>16000000)throw Error('Le logo est trop grand. Réduis ses dimensions.');
  const image=await createImageBitmap(file);
  try {
    const scale=Math.min(1,320/image.width,128/image.height);
    const w=Math.max(1,Math.round(image.width*scale)),h=Math.max(1,Math.round(image.height*scale));
    const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
    const ctx=canvas.getContext('2d',{alpha:false});ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h);
    ctx.drawImage(image,0,0,w,h);const pixels=ctx.getImageData(0,0,w,h).data;
    let data='';
    for(let i=0;i<pixels.length;i+=4)data+=String.fromCharCode(pixels[i],pixels[i+1],pixels[i+2]);
    return {w,h,rgb:btoa(data)};
  } finally {image.close();}
}

export default function InvoiceIdentity({value,onChange,onProcessing}) {
  const [error,setError]=useState(''),[reading,setReading]=useState(false);
  const field=(key,label,options={})=><Field data-field={key} label={label} value={value[key]} onChange={v=>onChange({[key]:v})} {...options}/>;
  return <div className="bill-identity-fields">
    {!durablePilot&&<div className="bill-logo-field"><div>{value.logo&&<InvoiceLogo logo={value.logo}/>}
      <label className="bill-field">Logo sur les factures<input type="file" accept="image/png,image/jpeg" disabled={reading} onChange={async e=>{
        const file=e.target.files[0];e.target.value='';if(!file)return;
        setError('');setReading(true);onProcessing(true);
        try{onChange({logo:await readLogo(file)});}catch(err){setError(err.message?.startsWith('Choisis')||err.message?.startsWith('Le logo')?err.message:'Impossible de lire ce logo. Choisis une autre image PNG ou JPEG.');}
        finally{setReading(false);onProcessing(false);}
      }}/></label><small>PNG ou JPEG, jusqu’à 4 Mo. Le logo est facultatif.</small>
      {value.logo&&<button type="button" disabled={reading} onClick={()=>{onChange({logo:null});setError('');}}>Retirer le logo</button>}
      {error&&<p role="alert">{error}</p>}</div></div>}
    <div className="bill-settings-grid">
      {field('status','Statut juridique',{options:[['','À préciser'],['ei','Entreprise individuelle (micro-entreprise comprise)'],['company','Société'],['other','Autre structure']]})}
      {value.status==='ei'&&field('civil_name','Prénom et nom de l’entrepreneur',{required:true,maxLength:160})}
      {value.status==='company'&&field('form','Forme juridique',{required:true,maxLength:80,placeholder:'SASU, EURL…'})}
      {value.status==='company'&&field('capital','Capital social (€)',{required:true,type:'number',min:0,max:9999999999999,step:'0.01'})}
      {field('office','Adresse du siège si différente',{maxLength:250})}
      {field('registry','Ville du greffe si immatriculé au RCS',{maxLength:80})}
      {field('siret','SIRET de l’établissement (facultatif)',{pattern:'[0-9]{14}',maxLength:14,inputMode:'numeric'})}
      {field('ape','Code APE / NAF (facultatif)',{pattern:'[0-9]{2}[.]?[0-9]{2}[a-zA-Z]',maxLength:6,placeholder:'85.59A'})}
      {field('nda','Numéro de déclaration d’activité de formation',{pattern:'[0-9]{11}',maxLength:11,required:!!value.region})}
      {field('region','Région d’enregistrement de la déclaration',{maxLength:80,required:!!value.nda})}
    </div><small>{durablePilot?'Renseigne ensemble le numéro de déclaration d’activité et la région d’enregistrement.':'Renseigne le numéro et la région pour les imprimer sur les factures comportant une prestation.'} Le régime de TVA se règle dans l’onglet TVA.</small>
  </div>;
}
