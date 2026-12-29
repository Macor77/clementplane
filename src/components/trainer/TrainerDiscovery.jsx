import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { markTrainerTourOffered, tourPreference as preference } from '../../utils/trainerTourPreference';
import { rememberTrainer, trainerStorage } from '../../utils/trainerNavigation';
import { SectionIcon } from './TrainerNavigation';

const steps = [
  ['agenda','Agenda','Retrouve tes interventions et tes disponibilités. Touche une journée pour voir son détail ou y ajouter une mission.'],
  ['missions','Missions','Réponds aux propositions des organismes, complète tes bilans et suis ton chiffre d’affaires réalisé.'],
  ['of','Mes OF','Retrouve tes contacts et choisis avec qui partager tes documents ou tes disponibilités.'],
  ['profil','Mon profil','Mets à jour ta fiche et retrouve tes documents professionnels. Ouvre Paramètres pour gérer ton compte et consulter les guides.'],
  ['billing','Facturation','Dès l’ouverture de ton accès, tu pourras créer tes factures à partir de tes missions et suivre tes règlements ici.'],
];
export default function TrainerDiscovery() {
  const { user } = useAuth();
  const key = preference + ':' + user.id;
  const [offer, setOffer] = useState(() => !user.user_metadata?.[preference] && !trainerStorage('localStorage', key, false));
  const [index, setIndex] = useState(null);
  const sent = useRef(false);
  useEffect(() => {
    if (!offer || user.user_metadata?.[preference] || sent.current) return;
    sent.current = true;
    rememberTrainer('localStorage', key, true);
    markTrainerTourOffered(user.id).catch(() => {});
  }, [key, offer, user.id, user.user_metadata]);
  function remember() {
    setOffer(false);
    rememberTrainer('localStorage', key, true);
  }
  useEffect(() => {
    const replay = () => { setOffer(false); setIndex(0); };
    window.addEventListener('cp-trainer-tour', replay);
    return () => window.removeEventListener('cp-trainer-tour', replay);
  }, []);
  if (!offer && index == null) return null;
  if (index == null) return <aside className="tn-tour-offer" aria-label="Découverte de l’espace formateur">
    <span>Découvre ton espace formateur en 5 étapes.</span>
    <button onClick={() => { remember(); setIndex(0); }}>Découvrir</button>
    <button onClick={remember}>Passer</button>
  </aside>;
  const [id, title, copy] = steps[index];
  return <section className="tn-tour" aria-label="Parcours de découverte"><div className="tn-tour-step" aria-live="polite">
    <SectionIcon id={id} /><div><small>Étape {index + 1} sur 5</small><h2>{title}</h2><p>{copy}</p></div></div>
    <div><button onClick={() => { remember(); setIndex(null); }}>Passer le parcours</button>
    <button disabled={!index} onClick={() => setIndex(index - 1)}>Précédent</button>
    <button onClick={() => { if (index === 4) { remember(); setIndex(null); } else setIndex(index + 1); }}>{index === 4 ? 'Terminer' : 'Suivant'}</button></div></section>;
}
