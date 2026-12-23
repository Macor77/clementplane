import {displayDate} from '../../services/billing/display.mjs';
import {Field} from './forms';

export default function LinkedSessions({draft,missions,kind,legacy,unresolved,onChange,onRemove}) {
  const links=draft.missions||[];
  if(!links.length)return null;
  function edit(index,patch){
    onChange(links.map((link,i)=>i===index?{...link,...patch}:link));
  }
  return <div className="bill-linked-sessions">
    {unresolved&&<p role="alert">Ce brouillon ne précise pas à quelle ligne correspond chaque session. Choisis sa ligne ou retire le lien seul pour garder le texte et le prix sans facturer la mission.</p>}
    {links.map((link,i)=>{
      const source=missions.find(m=>m.mission_id===link.id&&m.origin===link.origin);
      const name=(source?.title||'Mission liée')+(source?.day?' · '+displayDate(source.day):'');
      const number=link.line_number;
      const needsChoice=legacy?.some(m=>m.origin===link.origin&&m.id===link.id&&!m.line_number);
      const choices=needsChoice?draft.lines.flatMap((line,index)=>{
        const n=index+1;
        if(links.some((m,j)=>j!==i&&m.line_number===n))return [];
        const date=line.service_dates?.[0];
        return [[n,'Ligne '+n+' · '+(line.label||'Sans désignation')+(date?' · '+displayDate(date):'')]];
      }):[];
      return <div className="bill-row" key={link.origin+link.id}>
        <Field label={name} value={link.allocation}
          options={kind==='deposit'?[['partial','Acompte']]:[['partial','Facturation partielle'],['final','Facturation finale']]}
          onChange={allocation=>edit(i,{allocation})}/>
        {needsChoice&&<Field label={'Ligne de '+name} value={number||''} options={[[ '', 'Choisir une ligne'],...choices]}
          onChange={v=>edit(i,{line_number:v?Number(v):undefined})}/>}
        {number?<button type="button" onClick={()=>onRemove(number-1)}>Retirer avec la ligne {number}</button>:
          <button type="button" onClick={()=>onChange(links.filter((_,j)=>i!==j))}>Retirer le lien seul</button>}
      </div>;
    })}
  </div>;
}
