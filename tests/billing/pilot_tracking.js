// Injected into the classic script in pilot_demo.html by buildDemo().
// The host supplies these bindings and uses the functions listed below.
/* global amount, btn, cents, contacts, current:writable, directoryTools, due, esc, get, ico, item, jobs, linked, listTools, modal, move, movementTools, page, paid, people, picked:writable, pop, sim, tag, unbilled, user, withoutDraft */
/* exported current, boot, dashboard, draftCards, filterList, followUp, issue, movement, movements, saveInvoice, serviceBlocked, trackingAction */
// Exercices locaux séparés par profil, sans persistance.
const demoDay='2026-12-18';
const frenchDay=day=>day.split('-').reverse().join('/');
const choices=(list,value)=>list.map(([k,label])=>`<option value="${esc(k)}" ${value===k?'selected':''}>${esc(label)}</option>`).join('');
function invoice(i,num,ht=jobs[i][3],date=demoDay,dueDate='2027-01-17'){
 return {job:i,num,ht,gross:Math.round(ht*1.2),date,dueDate,client:jobs[i][1],email:contacts[i][2],
  label:jobs[i][0],reference:'',vat:20,quantity:1,day:jobs[i][2],payments:[],credit:false,
  delivery:'À transmettre',log:[{day:date,label:'Facture fictive créée'}],reminders:[],proofs:[],events:[],caseFile:null};
}
function record(d,label,day=demoDay){d.log.push({day,label})}
function boot(){
 const a=invoice(1,'DEMO-002',35000,'2026-12-10','2026-12-15');
 const b=invoice(2,'DEMO-001',50000,'2026-12-08','2026-12-17');
 const c=invoice(3,'DEMO-000',18000,'2026-11-18','2026-12-10');
 c.day='18 nov. 2026';c.job=null;c.label='Atelier de prévention';c.delivery='Remise simulée';
 c.caseFile={kind:'Litige commercial',description:'Bon de commande à vérifier.'};
 record(c,'Remise simulée','2026-11-18');record(c,'Litige commercial · Bon de commande à vérifier.','2026-12-11');
 a.reference='BC-240';b.delivery='Remise simulée';record(b,b.delivery,b.date);
 for(const [d,value,day] of [[a,12000,'2026-12-14'],[b,60000,'2026-12-11']]){
  d.payments.push({value,day,method:'Virement',ref:'',cancelled:false});
  record(d,'Virement fictif de '+amount(value),day);
 }
 return [[a,b,c],[invoice(3,'DEMO-001')],[]].map(docs=>({docs,clients:[
   ...jobs.map((j,i)=>({name:j[1],email:contacts[i][2]})),
   {name:'Institut des Deux Services',email:'services@example.invalid',scenario:'many'}
  ],inactive:new Set(),link:false,filter:{...listTools.initialList},drafts:new Map()}));
}
function dashboard(){
 const f=sim().filter;
 return `<section class="panel dashboard"><div class="row"><h2>Mes factures</h2>${btn('clearFilters','Réinitialiser les filtres','link')}</div>
  <div class="selectors">
  <label>Période d’émission<select data-filter="period">${choices(listTools.invoicePeriods,f.period)}</select></label>
  <label>Rechercher<input data-filter="search" type="search" placeholder="N°, client ou référence" value="${esc(f.search)}"></label>
  <label>Trier par<select data-filter="sort">${choices([['recent','Date d’émission'],['client','Client'],['balance','Solde décroissant'],['due','Échéance']],f.sort)}</select></label></div>
  <div id="calendar-range" class="selectors" ${f.period==='custom'?'':'hidden'}>
   <label>Du<input type="date" data-filter="from" value="${f.from}"></label>
   <label>Au<input type="date" data-filter="to" value="${f.to}"></label></div>
  <div id="results">${results()}</div></section>`;
}
function results(){
 const {docs,filter}=sim(),period=listTools.issuePeriod(filter,demoDay);
 if(period?.error)return `<p role="status">${esc(period.error)}</p>`;
 const documents=docs.map((d,i)=>({id:i,entity_id:user,number:d.num,customer_name:d.client,
  reference:d.reference,issued_on:d.date,issued_at:d.date,status:'issued',kind:'invoice'}));
 const balances=docs.map((d,i)=>({id:i,entity_id:user,paid:paid(d)/100,gross:d.gross/100,
  applied:d.credit?d.gross/100:0,remaining:due(d)/100,due_date:d.dueDate,suspended:!!d.caseFile}));
 const {rows,totals,counts}=listTools.invoiceOverview({documents,balances},demoDay,period);
 const visible=listTools.selectInvoices(rows,filter);
 const metrics=[['billed','Facturé TTC'],['paid','Encaissé'],['open','Reste dû'],['late','En retard'],['disputed','En litige ou impayé']];
 return `<div class="indicators">${metrics.map(([k,label])=>`<div><small>${label}</small><strong class="sum-${k}">${amount(Math.round(totals[k]*100))}</strong></div>`).join('')}</div>
 <small>Totaux de la période. Une même somme peut être en retard et en litige.</small>
 <div class="pills">${listTools.invoiceViews.filter(([k])=>k!=='draft').map(([k,label])=>
  `<button data-act="view:${k}" aria-pressed="${filter.view===k}">${label} · ${counts[k]}</button>`).join('')}</div>
 <small role="status">${visible.length?visible.length+' facture'+(visible.length===1?'':'s'):'Aucun résultat. Essaie une autre période ou un autre filtre.'}</small>
 ${visible.map(({d:{id},state})=>{
   const d=docs[id],last=d.reminders.at(-1);
   return `<article class="entry"><div><button class="link number" data-act="detail:${id}">${d.num}</button>
    <strong>${esc(d.client)}</strong><small>${frenchDay(d.date)}${d.reference?' · '+esc(d.reference):''}</small></div>
    <div>${d.credit?status(d):tag(state.label,({paid:'green',late:'red',partial:'amber'})[state.tone])}
     ${d.caseFile?tag(esc(d.caseFile.kind),'amber'):''}
     <small>${esc(d.delivery)}${last?' · Relance du '+frenchDay(last.day):''}</small></div>
    <div><small>Reste dû sur ${amount(d.gross)}</small><b>${amount(due(d))}</b>
    <small>Échéance du ${frenchDay(d.dueDate)}</small></div>
    <button class="follow" data-act="follow:${id}" aria-label="Suivi de ${d.num}">Suivi ${ico('more')}</button></article>`;
 }).join('')}`;
}
function filterList(){
 get('main').querySelectorAll('[data-filter]').forEach(el=>{
  el.addEventListener('input',()=>{
   sim().filter[el.dataset.filter]=el.value;
   get('calendar-range').hidden=sim().filter.period!=='custom';
   get('results').innerHTML=results();
  });
 });
}
function movements(d){
 if(!d.events.length)return '';
 const {rows,netCents}=movementTools.previewMovements({entity:people[user][2],invoice:d.num,events:d.events});
 return `<div class="amountbox"><strong>Encaissements simulés · SUPER PDP</strong>
 ${rows.map(row=>`<div class="row"><small>${row.source?'Correction du règlement '+row.source:'Règlement '+row.id}</small><b>${row.amountCents<0?'−':'+'}${amount(Math.abs(row.amountCents))}</b></div>`).join('')}
 <p>Net simulé · ${amount(netCents)}</p><small>Seuls les mouvements simulés après remise apparaissent ici. Aucune déclaration réelle.</small></div>`;
}
function movement(d,index,undo=false){
 const payment=d.payments[index];
 if(undo?!payment.simulated:(!linked()||d.delivery!=='Remise simulée'))return;
 const id=String(index+1);
 d.events.push({entity:people[user][2],invoice:d.num,id:undo?'annulation-'+id:id,source:undo?id:null,
  kind:undo?'correction':'payment',cents:payment.value,state:'confirmed'});
 payment.simulated=true;
}
function followUp(d){
 const active=d.caseFile,rest=due(d),last=d.reminders.at(-1);
 return `<section class="panel ${active?'alertcase':''}" id="tracking" tabindex="-1">
  <h2>Suivi de la facture</h2>
  <p>Échéance du ${frenchDay(d.dueDate)} · ${rest?'Reste dû '+amount(rest):'Soldée'}</p>
  <p>${last?'Dernière relance simulée le '+frenchDay(last.day)+' à '+esc(last.to):'Aucune relance enregistrée.'}</p>
  ${active?`<h3>${esc(active.kind)} · Suivi en cours</h3><p>${esc(active.description)}</p>
  <p>Les relances sont suspendues. Le solde reste disponible dans le tableau.</p>
  <div class="stack">${btn('note','Ajouter une note interne')+btn('endCase','Terminer le suivi','link')}</div>`:
  rest?`<div class="stack">${btn('remind','Relancer le client','primary')+btn('openCase','Signaler un litige ou un impayé','danger')}</div>`:''}
  </section>
  <section class="panel"><div class="row"><h2>Justificatifs</h2>${btn('proof','Ajouter','link','plus')}</div>
  <small>Utilise uniquement des fichiers fictifs. Ils restent en mémoire sur cet appareil.</small>
  ${d.proofs.map((p,i)=>item('file',esc(p.name),frenchDay(p.day),btn('download:'+i,'Télécharger','link'))).join('')}</section>
  <section class="panel"><h2>Historique</h2>${d.log.slice().reverse().map(v=>item('clock',esc(v.label),frenchDay(v.day),'')).join('')}</section>`;
}
const trimValue=id=>get(id).value.trim();
function validInputs(){
 for(const el of get('modal').querySelectorAll('input,textarea,select')){
  if(el.closest('[hidden]'))continue;
  if(el.required&&!el.value.trim())el.value='';
  if(!el.reportValidity())return false;
 }
 return true;
}
function showTracking(){
 const panel=get('tracking');
 panel.focus({preventScroll:true});panel.scrollIntoView({block:'start'});
}
function saved(d,message){
 record(d,message);pop();move('detail',message);showTracking();
}
function trackingAction(key,id,d){
 if(page==='billing'){
  if(key==='follow'){current=Number(id);move('detail');showTracking();return true}
  if(key==='clearFilters'){sim().filter={...listTools.initialList};move('billing');return true}
  if(key==='view'){
   sim().filter.view=id;get('results').innerHTML=results();
   get('results').querySelector('[aria-pressed=true]').focus({preventScroll:true});return true;
  }
 }
 if(page!=='detail'||!d)return false;
 const canChase=due(d)>0&&!d.caseFile;
 if(key==='remind'&&canChase){
  const last=d.reminders.at(-1);
  modal('Relancer le client',`<p>${last?'Dernière relance simulée le '+frenchDay(last.day)+' · '+esc(last.to):'Première relance'} · Aucun e-mail ne sera envoyé.</p>
  <div class="stack"><label>Destinataire fictif<input id="to" type="email" required maxlength="160" value="${esc(d.email)}"></label>
  <label>Objet<input id="subject" required maxlength="250" value="Règlement de la facture ${d.num}"></label>
  <label>Message<textarea id="message" rows="6" required maxlength="2000">Bonjour,

Sauf erreur de ma part, le solde de la facture ${d.num} est de ${amount(due(d))}. Pouvez-vous me confirmer la date prévue de règlement ?

Bien cordialement,
${people[user][0]}</textarea></label></div>`,btn('sendMock','Simuler l’envoi maintenant','primary'));
 }else if(key==='sendMock'&&canChase){
  if(validInputs()){
   const r={day:demoDay,to:trimValue('to'),subject:trimValue('subject'),body:trimValue('message')};
   d.reminders.push(r);saved(d,'Relance simulée · '+r.to+' · '+r.subject+' · '+r.body);
  }
 }else if(key==='openCase'&&canChase){
  modal('Signaler un litige ou un impayé',`<p>Les relances seront suspendues. Le solde de ${amount(due(d))} restera dû.</p>
   <div class="stack"><label>Nature<select id="kind">${['Impayé','Litige commercial','Sauvegarde','Redressement judiciaire','Liquidation judiciaire'].map(k=>`<option>${k}</option>`).join('')}</select></label>
   <div id="procedure" class="stack" hidden><label>Mandataire et coordonnées<input id="agent" maxlength="160"></label>
   <label>Date du jugement<input id="judgment" type="date" max="${demoDay}"></label>
   <label>Créance déjà déclarée (€)<input id="claimed" type="number" step=".01" min="0" max="9999999"></label></div>
   <label>Observations<textarea id="observations" maxlength="800"></textarea></label>
   <label>Référence du justificatif<input id="evidence" maxlength="100"></label></div>`,btn('startCase','Confirmer le signalement','primary'));
  get('kind').onchange=()=>{get('procedure').hidden=get('kind').selectedIndex<2};
 }else if(key==='startCase'&&canChase){
  if(validInputs()){
   const kind=trimValue('kind'),extra=get('procedure').hidden?[]:[trimValue('agent'),trimValue('judgment')&&'Jugement du '+frenchDay(trimValue('judgment')),trimValue('claimed')&&'Créance déclarée '+amount(Math.round(Number(trimValue('claimed'))*100))];
   const description=[...extra,trimValue('observations'),trimValue('evidence')].filter(Boolean).join(' · ');
   d.caseFile={kind,description};saved(d,[kind,description].filter(Boolean).join(' · '));
  }
 }else if(['note','endCase'].includes(key)&&d.caseFile){
  const closing=key==='endCase';
  modal(closing?'Terminer le suivi':'Ajouter une note interne',
   `<p>${closing?(due(d)?'Tu pourras de nouveau relancer le client. Le solde restera de '+amount(due(d))+'.':'La facture est soldée.')+' Les notes et les justificatifs seront conservés.':'Seule ton entreprise pourra consulter cette note.'}</p>
   <div class="stack"><label>${closing?'Pourquoi termines-tu ce suivi ?':'Note interne'}<textarea id="note" rows="4" required maxlength="800"></textarea></label></div>`,
   btn(closing?'finish':'saveNote',closing?'Confirmer la fin du suivi':'Enregistrer la note','primary'));
 }else if(['finish','saveNote'].includes(key)&&d.caseFile){
  if(validInputs()){
   if(key==='finish')d.caseFile=null;
   saved(d,(key==='finish'?'Suivi terminé':'Note interne')+' · '+trimValue('note'));
  }
 }else if(key==='proof'){
  modal('Ajouter un justificatif fictif','<div class="stack"><label>PDF, JPEG ou PNG · 5 Mo maximum<input type="file" id="file" accept=".pdf,.png,.jpeg,.jpg" required></label><p role="alert" id="file-warning"></p></div>',btn('saveProof','Conserver dans la démo','primary'));
 }else if(key==='saveProof'){
  const file=get('file').files[0];
  const type={'application/pdf':/\.pdf$/i,'image/png':/\.png$/i,'image/jpeg':/\.jpe?g$/i}[file?.type];
  if(!type||!type.test(file.name)||file.size<1||file.size>5000000||d.proofs.length>=5){
   get('file-warning').textContent='Choisis un PDF, un PNG ou un JPEG de 5 Mo maximum. Limite de cinq fichiers par facture.';
  }else{
   d.proofs.push({file,name:file.name,day:demoDay});saved(d,'Justificatif ajouté · '+file.name);
  }
 }else if(key==='download'&&d.proofs[id]){
  const {file,name}=d.proofs[id],a=document.createElement('a');
  a.href=URL.createObjectURL(file);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
 }else return false;
 return true;
}
const draftTitle=d=>esc(jobs[d.job][0])+' · '+esc(d.day);
const draftSummary=d=>`${esc(d.client)} · ${amount(d.gross)} TTC${d.service?' · '+esc(d.service):''}`;
function draftRow(d){
 const actions=`<div class="actions">${btn('resume:'+d.job,'Reprendre le brouillon','primary')+btn('discard:'+d.job,'Supprimer','link')}</div>`;
 return item('file',draftTitle(d),draftSummary(d),actions);
}
function draftCards(){
 const drafts=[...sim().drafts.values()];
 return drafts.length?`<section class="panel"><h2>${drafts.length===1?'Brouillon en cours':'Brouillons en cours · '+drafts.length}</h2>${drafts.map(draftRow).join('')}</section>`:'';
}
// Keep this recorded sample out of the clients that can receive an invoice.
const publicIndex=-2;
const publicBuyer={name:'SUPER PDP · exemple public',scenario:'public-example',email:''};
const publicNumber='853322915';
const publicRoutes=directoryTools.activeAddresses(publicNumber,{data:[
 '0225:853322915','0225:853322915_85332291500010'
].map(identifier=>({identifier,is_active:true,company:{number:publicNumber}}))})
 .map(address=>({address,label:address===publicNumber?'Entreprise':'Établissement'}));
function publicRecipient(d){
 return `<fieldset class="buyer-example public-example" id="public-addresses" hidden>
  <legend>Adresse de réception</legend>
  <strong>Exemple enregistré le 18 décembre 2026</strong>
  <p>Pour un même SIREN, le client peut indiquer son entreprise ou un établissement précis. Choisis l’adresse qu’il t’a communiquée.</p>
  ${publicRoutes.map(({address,label})=>`<label>
   <input type="radio" name="public-route" value="${address}" ${d.clientIndex===publicIndex&&d.endpoint===address?'checked':''}>
   <span><strong>${label}</strong>
    <span>${address===publicNumber?'SIREN '+publicNumber:'SIRET '+address.slice(publicNumber.length+1)}</span>
    <code>${address}</code></span>
  </label>`).join('')}
  <small>Exemple hors ligne. Tu peux conserver le brouillon. L’émission est désactivée, même en simulation.</small>
 </fieldset>`;
}
// Synthetic recipient choices. These examples never query a directory and
// never change the link of the issuing company.
const directoryExamples={
 one:{number:'000000009',services:[['','Service comptable']]},
 many:{number:'000000010',services:[['_COMPTA','Service comptable'],['_FORMATION','Service formation']]},
 missing:{number:'000000011',services:[]}
};
function demoAddresses(scenario){
 const {number,services}=directoryExamples[scenario];
 const entry=(suffix,is_active)=>({company:{number},identifier:'0225:'+number+suffix,is_active});
 const rows=[...services.map(([suffix])=>entry(suffix,true)),entry('_ANCIEN',false)];
 return directoryTools.activeAddresses(number,{data:rows}).map(address=>({
  address,label:services.find(([suffix])=>number+suffix===address)[1]
 }));
}
function recipientExample(d){
 const examples=[['one','Une adresse'],['many','Plusieurs services'],['missing','Aucune adresse active']];
 return `<div id="buyer-example" class="buyer-example">
  <strong>Réception du client</strong>
  <p>${linked()?'Ton entreprise est déjà reliée. Le client garde sa propre plateforme.':'Le client garde sa plateforme. Tu peux gérer le dépôt toi-même.'}</p>
  <label>Annuaire fictif · cas à essayer<select id="scenario">${choices(examples,d.scenario||'one')}</select></label>
  <small id="sample-siren"></small>
  <label id="service-choice">Service indiqué par le client<select id="service">${choices([['','Choisir le service'],...demoAddresses('many').map(s=>[s.label,s.label])],d.service||'')}</select></label>
  <div role="status" id="destination"></div>
  <button type="button" class="link" id="directory-test">Simuler une coupure</button></div>`;
}
function unavailableFor(index,address){
 return index>=0&&sim().inactive.has(index+'/'+address);
}
function serviceBlocked(d){
 return d.scenario&&unavailableFor(d.clientIndex,d.endpoint);
}
function recipientState(){
 const k=Number(trimValue('client'));
 const sample=k===publicIndex;
 get('public-addresses').hidden=!sample;
 get('contact-email').hidden=sample;
 get('apply').hidden=sample;
 if(sample){
  get('recipient').hidden=true;
  const selected=get('public-addresses').querySelector('input:checked')?.value;
  const route=publicRoutes.find(row=>row.address===selected);
  return {ready:false,scenario:publicBuyer.scenario,service:route?.label,endpoint:route?.address};
 }
 const scenario=k===-1?trimValue('scenario'):sim().clients[k].scenario;
 get('recipient').hidden=!scenario;get('scenario').disabled=k!==-1;
 if(!scenario)return {ready:true};
 const interrupted=get('directory-test').dataset.offline==='yes';
 const number=directoryExamples[scenario].number;
 const rows=interrupted?[]:demoAddresses(scenario);
 const many=rows.length>1;
 const service=scenario==='many'?trimValue('service'):'';
 get('service-choice').hidden=!many;
 get('sample-siren').textContent='SIREN de démonstration · '+number;
 get('directory-test').textContent=interrupted?'Relire l’annuaire fictif':'Simuler une coupure';
 const selected=many?rows.find(row=>row.label===service)?.address:rows[0]?.address;
 for(const option of get('service').options){
  const row=rows.find(entry=>entry.label===option.value);
  option.disabled=!!row&&unavailableFor(k,row.address);
  if(option.value)option.textContent=option.value+(option.disabled?' · inactif':'');
 }
 const inactive=!!selected&&unavailableFor(k,selected);
 const endpoint=inactive?undefined:selected;
 get('destination').classList.toggle('found',!!endpoint);
 get('destination').textContent=interrupted?'Recherche interrompue. Tes saisies sont conservées. Relis l’annuaire ou garde le brouillon.':
  inactive?'Cette adresse est inactive. Vérifie le service avec le client ou garde le brouillon.':
  endpoint?(many?'Service sélectionné':'Une adresse fictive trouvée')+' · '+endpoint:
  (many?'Demande au client quel service doit recevoir la facture.':'Aucune adresse de réception trouvée. Vérifie le SIREN avec le client.')+' Tu peux garder le brouillon.';
 return {ready:!!endpoint,scenario,service,endpoint};
}
function issue(i){
 if(!unbilled().includes(i))return;
 const existing=sim().drafts.get(i);
 picked=i;
 const d=existing||invoice(i,''),index=d.clientIndex??i;
 modal(existing?'Reprendre le brouillon':'Nouvelle facture',`<p>${people[user][1]} · Données fictives uniquement</p>
 <div class="stack">
 <label>Mission réalisée<select id="choosejob" ${existing?'disabled':''}>${choices((existing?[i]:withoutDraft()).map(k=>[k,jobs[k][0]]),i)}</select></label>
 <small>${d.day} · ${jobs[i][1]}</small>
 <small id="job-locked" hidden>Pour passer à une autre mission sans perdre tes saisies, garde cette facture en brouillon.</small>
 <label>Client facturé<select id="client">${choices([...sim().clients.map((c,k)=>[k,c.name]),[-1,'Créer un nouveau client'],[publicIndex,publicBuyer.name]],index)}</select></label>
 <label id="other-client" ${index===-1?'':'hidden'}>Nom du client<input id="company" required maxlength="100" value="${index===-1?esc(d.client):''}"></label>
 <label id="contact-email">Contact de facturation<input id="email" type="email" maxlength="160" required value="${esc(d.email)}"></label>
 ${publicRecipient(d)}
 <div id="recipient" ${index===-1?'':'hidden'}>${recipientExample(d)}</div>
 <label>Bon de commande ou référence<input id="reference" maxlength="80" value="${esc(d.reference)}"></label>
 <label>Libellé de la prestation<input id="label" required maxlength="160" value="${esc(d.label)}"></label>
 <label>Quantité<input id="quantity" type="number" step="1" min="1" max="999" value="${d.quantity}" required></label>
 <label>Prix unitaire HT en euros<input id="money" inputmode="decimal" required value="${(d.unit??d.ht)/100}"></label>
 <label>TVA<select id="vat">${choices([[20,'20 %'],[0,'Exonéré']],d.vat)}</select></label>
 <label>Échéance<input id="due" type="date" min="${demoDay}" value="${d.dueDate}" required></label>
 <div class="amountbox" id="projection" role="status"></div><small>La simulation laisse le tarif de la mission inchangé.</small></div>`,
 '<button class="primary" data-act="confirmIssue" id="apply">Émettre en simulation</button>'+btn('saveDraft','Garder en brouillon'));
 const job=get('choosejob');
 job.onchange=e=>issue(Number(e.target.value));
 if(job.options.length>1)job.closest('.stack').addEventListener('input',event=>{
  if(event.target===job)return;
  job.disabled=true;get('job-locked').hidden=false;
 });
 get('client').onchange=e=>{
  const k=Number(e.target.value);get('other-client').hidden=k!==-1;
  get('email').value=sim().clients[k]?.email||'';
  for(const option of get('public-addresses').querySelectorAll('input'))option.checked=false;
  get('directory-test').dataset.offline='no';
  get('service').value='';get('scenario').value=sim().clients[k]?.scenario||'one';update();
 };
 function update(){
  const price=invoicePrice();
  const {ready}=recipientState();get('apply').disabled=!price||!ready;
  get('projection').textContent=price?'Total HT · '+amount(price.ht)+'   /   Total TTC · '+amount(price.gross):'Vérifie la quantité et le tarif. Le total HT doit être compris entre 0,01 € et 99 999,99 €.';
 }
 get('company').oninput=()=>{get('service').value='';update()};
 get('scenario').onchange=()=>{get('service').value='';update()};
 get('service').onchange=update;
 get('directory-test').onclick=()=>{
  const button=get('directory-test');
  button.dataset.offline=button.dataset.offline==='yes'?'no':'yes';update();
 };
 for(const field of ['money','quantity','vat'])get(field).oninput=update;
 update();
}
function invoicePrice(){
 const quantity=Number(trimValue('quantity')),unit=cents(trimValue('money')),vat=Number(trimValue('vat')),ht=quantity*unit;
 if(!Number.isInteger(quantity)||quantity<1||quantity>999||!unit||ht>9999999||![20,0].includes(vat))return null;
 return {ht,unit,quantity,vat,gross:ht+Math.round(ht*vat/100)};
}
function saveInvoice(draft){
 const price=invoicePrice();
 if(!price||!validInputs()||!unbilled().includes(picked))return;
 const k=Number(trimValue('client')),num='DEMO-'+String(Math.max(...sim().docs.map(d=>Number(d.num.split('-')[1])))+1).padStart(3,'0');
 const {ready,scenario,service,endpoint}=recipientState();
 if(!draft&&(k===publicIndex||!ready))return;
 const client=k===publicIndex?publicBuyer:k===-1?{name:trimValue('company'),scenario}:sim().clients[k];
 const d={...invoice(picked,draft?'':num),...price,client:client.name,clientIndex:k,scenario,service,endpoint,
  email:trimValue('email'),reference:trimValue('reference'),label:trimValue('label'),dueDate:trimValue('due')};
 pop();
 if(draft){sim().drafts.set(picked,d);return move('billing','Brouillon conservé · '+jobs[picked][0]+'.')}
 if(k===-1)d.clientIndex=sim().clients.push({...client,email:d.email})-1;
 sim().drafts.delete(picked);sim().docs.unshift(d);current=0;sim().filter={...listTools.initialList};
 move('detail','Facture fictive créée. Aucun envoi effectué.');
}
