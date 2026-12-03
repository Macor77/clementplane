import { parseCalendarDay } from '../../utils/trainerCalendar';
import { savedTrainerDraft } from '../../utils/trainerEvents';
import { useTrainerWorkspace } from '../../context/useTrainerWorkspace';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { getPersonalMission, savePersonalMission } from '../../services/personalMissionService';
import { getMyTrainerOrganizations } from '../../services/trainerOrganizationsService';
import { getMyTrainerAvailability } from '../../services/trainerAvailabilityService';
import { findMissionConflicts, shouldSuggestOrganization } from '../../utils/personalMissions';
import '../../styles/personalMissions.css';
const blank = () => ({title:'',formation:'',client_name:'',site_name:'',address:'',postal_code:'',city:'',private_notes:'',fee:'',fee_unit:'mission',dates:[{date:'',heure_debut:'',heure_fin:''}]});
export default function PersonalMissionForm() {
  const {id}=useParams(); const navigate=useNavigate(); const stableId=useRef(id || crypto.randomUUID());
  const savingRef=useRef(false);
  const [params] = useSearchParams();
  const { agenda, agendaError } = useTrainerWorkspace();
  const [form,setForm]=useState(() => {
    const initial = blank();
    const day = params.get('jour');
    if (!id && parseCalendarDay(day) && day >= '2000-01-01' && day < '2100-01-01') initial.dates[0].date = day;
    return initial;
  }); const [revision,setRevision]=useState(null);
  const [loading,setLoading]=useState(Boolean(id)); const [saving,setSaving]=useState(false);
  const [error,setError]=useState(''); const [loadError,setLoadError]=useState('');
  const [contacts,setContacts]=useState([]); const missions=agenda || []; const [manual,setManual]=useState([]);
  const [warning,setWarning]=useState(''); const [contactWarning,setContactWarning]=useState('');
  useEffect(()=>{
    let active=true;
    getMyTrainerOrganizations().then(rows=>{if(active)setContacts(rows);}).catch(()=>{if(active)setContactWarning('Carnet Mes OF indisponible : vous pouvez saisir le nom librement.');});
    if(id) getPersonalMission(id).then(row=>{
      if(!active)return;
      if(row.status==='cancelled'){setLoadError('Cette mission est annulée et ne peut plus être modifiée.');return;}
      setForm({...row,fee:row.fee ?? '',fee_unit:row.fee_unit || 'mission'});setRevision(row.revision);
    }).catch(e=>{if(active)setLoadError(e.message);}).finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[id]);
  const dateKey=form.dates.map(d=>d.date).filter(Boolean).sort().join(',');
  useEffect(()=>{
    let active=true; const days=dateKey.split(',').filter(Boolean);
    if(!days.length){setManual([]);return;}
    getMyTrainerAvailability({startDay:days[0],endDay:days.at(-1)}).then(rows=>{if(active)setManual(rows.filter(r=>days.includes(r.day)&&r.status==='indispo'));})
      .catch(()=>{if(active)setWarning('La vérification des indisponibilités est indisponible. Consultez votre planning.');});
    return()=>{active=false;};
  },[dateKey]);
  const set=(name,value)=>setForm(f=>({...f,[name]:value}));
  const dateSet=(index,name,value)=>setForm(f=>({...f,dates:f.dates.map((d,i)=>i===index?{...d,[name]:value}:d)}));
  const conflicts=findMissionConflicts(form.dates,missions,id);
  async function submit(event){
    const submittedForm = event.currentTarget; event.preventDefault(); if(savingRef.current)return;
    savingRef.current=true;setSaving(true);setError('');
    try{const row=await savePersonalMission({id:stableId.current,revision,input:form});savedTrainerDraft(submittedForm);const suggestedOrganization=revision==null&&shouldSuggestOrganization(form.client_name,contacts)?form.client_name.trim():'';navigate(`/formateur/missions/personnelles/${row.id}`,{replace:true,state:{saved:true,suggestedOrganization}});}
    catch(e){setError(e.message);}
    finally{savingRef.current=false;setSaving(false);}
  }
  return <div className="page-container personal-mission-page">
    <div className="page-heading"><div><p className="page-eyebrow">MISSION PERSONNELLE</p><h1>{id?'Modifier ma mission':'Ajouter une mission'}</h1><p>Votre intervention, même si votre client n’utilise pas Clementplane.</p></div></div>
    <Link to={id?`/formateur/missions/personnelles/${id}`:'/formateur/missions'}>← Retour aux missions</Link>
    {loading?<p role="status">Chargement…</p>:loadError?<p role="alert">{loadError}</p>:<form onSubmit={submit} className="personal-mission-form">
      <p className="personal-mission-info">Ces informations restent privées. Aucun contact ne reçoit de message. Une intervention, même courte, bloque la journée entière dans vos disponibilités partagées.</p>
      <fieldset disabled={saving}><legend>Votre intervention</legend>
        <label>Client final *<input required maxLength={200} value={form.title} onChange={e=>set('title',e.target.value)} placeholder="Ex. Entreprise Dupont" /></label>
        <label>Formation<input maxLength={200} value={form.formation} onChange={e=>set('formation',e.target.value)} placeholder="Ex. SST, incendie…" /></label>
        {contacts.length>0&&<label>Reprendre un donneur d’ordre depuis Mes OF<select defaultValue="" onChange={e=>{const c=contacts.find(c=>c.id===e.target.value);if(c)set('client_name',c.organization_name);}}><option value="">Choisir un contact (facultatif)</option>{contacts.map(c=><option key={c.id} value={c.id}>{c.organization_name}</option>)}</select><small>Seul le nom est copié ; aucun compte OF n’est associé à la mission.</small></label>}
        {contactWarning&&<p role="status">{contactWarning}</p>}
        <label>Donneur d’ordre<input maxLength={200} value={form.client_name} onChange={e=>set('client_name',e.target.value)} /></label>
      </fieldset>
      <fieldset disabled={saving}><legend>Lieu de la formation</legend>
        <label>Nom du site<input maxLength={200} value={form.site_name} onChange={e=>set('site_name',e.target.value)} placeholder="Ex. Théâtre de Chelles, siège social, agence…" /><small>Facultatif. Cette information ne sert pas au calcul des distances.</small></label>
        <label>Adresse<input maxLength={300} value={form.address} onChange={e=>set('address',e.target.value)} placeholder="Ex. 10 rue de la Formation (facultatif)" /><small>Facultative. Si elle n’est pas renseignée, Clementplane utilisera le code postal et la ville pour le calcul de proximité.</small></label>
        <div className="personal-mission-location-grid"><label>Code postal *<input required maxLength={20} value={form.postal_code} onChange={e=>set('postal_code',e.target.value)} placeholder="93200" /></label><label>Ville *<input required maxLength={200} value={form.city} onChange={e=>set('city',e.target.value)} placeholder="Saint-Denis" /></label></div>
      </fieldset>
      <fieldset disabled={saving}><legend>Dates et horaires</legend><p>Au moins une date. Les horaires sont facultatifs ; si vous les précisez, renseignez le début et la fin.</p>
        {form.dates.map((d,i)=><div className="personal-mission-date" key={i}>
          <label>Date {i+1} *<input aria-label={`Date ${i+1}`} type="date" required min="2000-01-01" max="2100-12-31" value={d.date} onChange={e=>dateSet(i,'date',e.target.value)}/></label>
          <label>Début<input aria-label={`Début ${i+1}`} type="time" value={d.heure_debut||''} onChange={e=>dateSet(i,'heure_debut',e.target.value)}/></label>
          <label>Fin<input aria-label={`Fin ${i+1}`} type="time" value={d.heure_fin||''} onChange={e=>dateSet(i,'heure_fin',e.target.value)}/></label>
          <button type="button" className="button button--soft" aria-label={`Retirer la date ${i+1}`} disabled={form.dates.length===1} onClick={()=>set('dates',form.dates.filter((_,n)=>n!==i))}>Retirer</button>
        </div>)}
        <button type="button" className="button button--soft" disabled={form.dates.length>=100} onClick={()=>set('dates',[...form.dates,{date:'',heure_debut:'',heure_fin:''}])}>Ajouter une date</button>
      </fieldset>
      {(warning||agendaError||manual.length>0||conflicts.length>0)&&<aside className="personal-mission-warning" role="status"><strong>Vérifiez votre disponibilité</strong>
        {(warning||agendaError)&&<p>{warning||agendaError}</p>}{manual.map(r=><p key={r.day}>Indisponibilité déjà déclarée le {r.day}.</p>)}
        {conflicts.map((c,i)=><p key={i}>Chevauchement le {c.date} avec « {c.mission.mission_title} »{c.mission.status==='accepte'?' (option)':''}.</p>)}
        <p>Vous pouvez enregistrer la mission ; les autres engagements sont conservés.</p></aside>}
      <fieldset disabled={saving}><legend>Informations privées (facultatif)</legend>
        <div className="personal-mission-fee"><label>Rémunération HT (€)<input type="number" min="0" max="99999999.99" step="0.01" value={form.fee} onChange={e=>set('fee',e.target.value)}/></label>
        <label>Unité<select value={form.fee_unit} onChange={e=>set('fee_unit',e.target.value)}><option value="mission">Pour la mission</option><option value="day">Par jour</option><option value="hour">Par heure</option></select></label></div>
        <label>Notes privées<textarea rows={4} maxLength={5000} value={form.private_notes} onChange={e=>set('private_notes',e.target.value)}/></label>
        <small>Mission confirmée ne signifie pas réalisée ou payée. Évitez les données sensibles sur les apprenants.</small>
      </fieldset>
      {error&&<div className="alert alert--error" role="alert">{error}</div>}
      <div className="personal-mission-actions"><button disabled={saving} className="button button--primary" type="submit">{saving?'Enregistrement…':id?'Enregistrer les modifications':'Enregistrer la mission'}</button><span>Connexion nécessaire pour enregistrer.</span></div>
    </form>}
  </div>;
}
