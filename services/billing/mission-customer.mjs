function nameKey(name) {
  return (name||'').trim().normalize('NFC').replace(/\s+/g,' ').toLocaleLowerCase('fr');
}

export function sameMissionCustomer(missions) {
  const orgIds=new Set(missions.map(m=>m.organization_id).filter(Boolean));
  const names=new Set(missions.map(m=>nameKey(m.customer_name)).filter(Boolean));
  return orgIds.size<=1 && names.size<=1;
}

export function suggestedCustomer(missions,customers,directory) {
  if(!missions.length||!sameMissionCustomer(missions))return null;
  const org=missions.find(m=>m.organization_id)?.organization_id;
  const name=nameKey(missions[0].customer_name);
  const links=org?directory.filter(d=>d.organization_id===org):[];
  const linkedIds=new Set(links.map(d=>d.customer_id).filter(Boolean));
  if(linkedIds.size)return linkedIds.size===1?customers.find(c=>linkedIds.has(c.id))||null:null;
  if(!name||missions.some(m=>!m.organization_id&&!nameKey(m.customer_name)))return null;
  if(org&&directory.some(d=>d.organization_id&&d.organization_id!==org&&nameKey(d.organization_name)===name))return null;
  const matches=new Set(customers.filter(c=>nameKey(c.legal_name)===name).map(c=>c.id));
  for(const entry of directory){
    if(entry.customer_id&&nameKey(entry.organization_name)===name)matches.add(entry.customer_id);
  }
  // An explicitly different organisation takes precedence over a similar trading name.
  for(const entry of directory){
    if(org&&entry.organization_id&&entry.organization_id!==org)matches.delete(entry.customer_id);
  }
  return matches.size===1?customers.find(c=>matches.has(c.id))||null:null;
}
