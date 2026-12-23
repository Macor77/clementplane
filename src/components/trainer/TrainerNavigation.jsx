import SectionIcon from './SectionIcon';
import { issuerQuery, usePilotScope } from '../../billing/usePilotAccess';
import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTrainerWorkspace } from '../../context/useTrainerWorkspace';
import { useAuth } from '../../context/AuthContext';
import { day, enabled } from '../../dossier/client';
import { rememberTrainer, trainerStorage } from '../../utils/trainerNavigation';

const base = '/formateur/';
const documentSharingTab = 'dossier?vue=partager';
const sectionsFor = (billingEnabled,setup) => [
  { id: 'agenda', title: 'Agenda', tabs: [['Planning','planning'], ['Mes disponibilités','disponibilites?mode=visualiser']] },
  { id: 'missions', title: 'Missions', tabs: [['Propositions reçues','propositions','proposals'], ['Toutes mes missions','missions'], ['Bilans à compléter','bilans','reports'], ['Statistiques','statistiques']] },
  { id: 'of', title: 'Mes OF', tabs: [
    ['Mes contacts', 'mes-of'],
    ...(enabled ? [['Partager mes documents', documentSharingTab]] : []),
    ['Partager mes disponibilités', 'partage-disponibilites'],
  ] },
  { id: 'profil', title: 'Mon profil', mobile: 'Profil', tabs: [['Ma fiche','profil'], ...(enabled ? [['Mes documents','dossier','documents']] : []), ...(billingEnabled ? [['Paramètres','parametres']] : [])] },
  ...(billingEnabled ? [{id:'billing',title:'Facturation',mobile:'Factures',tabs:setup ? [['Mon entreprise','facturation']] :
    [['Factures','facturation'],['Clients','facturation/clients'],['Paramètres de facturation','facturation/parametres']]}] : []),
  ...(!billingEnabled ? [{id:'settings',title:'Paramètres',tabs:[['Mon compte','parametres']]}] : []),
];
export {default as SectionIcon} from './SectionIcon';
function activeTab(pathname, search) {
  const page = pathname.slice(base.length).replace(/\/$/, '');
  const view = new URLSearchParams(search).get('vue');
  if (page === 'dossier' && ['partager','partages'].includes(view)) return documentSharingTab;
  if (page.startsWith('missions/')) return 'missions';
  if (page.startsWith('bilans/')) return 'bilans';
  if (page === 'decouvrir') return 'parametres';
  if (page === 'disponibilites') return 'disponibilites?mode=visualiser';
  return page;
}
function useCurrentSection(setup) {
  const { pathname, search } = useLocation();
  const pilot = usePilotScope();
  const sections = sectionsFor(Boolean(pilot) || setup, setup);
  const tab = activeTab(pathname, search);
  const section = sections.find(item => item.tabs.some(link => link[1] === tab)) || sections[0];
  const company = section.id === 'billing' ? issuerQuery(pilot,search) : '';
  return { tab, sections, section, company };
}
function Counter({ count }) {
  return count > 0 ? <span className="tn-count" aria-label={count + ' à traiter'}>{count}</span> : null;
}
function useCounts() {
  const { pending, pendingRows, documentCount } = useTrainerWorkspace();
  return { proposals: pending.length, reports: pendingRows?.length, documents: documentCount };
}
export function TrainerMenu({ mobile = false, setup = false }) {
  const { section, sections, company } = useCurrentSection(setup);
  const counts = useCounts();
  return <nav className={mobile ? 'tn-bottom' : 'tn-menu'} aria-label={mobile ? 'Navigation mobile formateur' : 'Navigation espace formateur'}>
    {sections.map(item => <Link key={item.id} to={base + item.tabs[0][1] + (item.id === 'billing' ? company : '')} aria-current={section.id === item.id ? 'page' : undefined}>
      <SectionIcon id={item.id} /><span>{mobile && item.mobile ? item.mobile : item.title}</span>
      <Counter count={item.id === 'missions' ? counts.proposals + (counts.reports || 0) : item.id === 'profil' ? counts.documents : 0} />
    </Link>)}
  </nav>;
}
export function TrainerTabs({setup = false}) {
  const { tab, section, company } = useCurrentSection(setup);
  const counts = useCounts();
  if (section.tabs.length < 2) return null;
  return <nav className="tn-tabs" aria-label={'Rubriques ' + section.title}>{section.tabs.map(([label, slug, count]) =>
    <Link key={slug} to={base + slug + company} aria-current={tab === slug ? 'page' : undefined}>{label}<Counter count={counts[count]} /></Link>)}</nav>;
}
export function ProposalBanner() {
  const { pending, banner, dismissBanner } = useTrainerWorkspace();
  if (!banner) return null;
  return <section className="tn-banner" aria-label="Propositions en attente">
    <span aria-hidden="true" className="tn-indicator" />
    <span>Tu as <strong>{pending.length} proposition{pending.length > 1 ? 's' : ''}</strong> de mission{pending.length > 1 ? 's' : ''} en attente de réponse.</span>
    <Link to={base + 'propositions'}>Voir les propositions</Link>
    <button type="button" aria-label="Fermer le bandeau des propositions" onClick={dismissBanner}>×</button>
  </section>;
}
export function ActionSummary() {
  const { user } = useAuth();
  const { banner, pending, pendingRows, documentCount } = useTrainerWorkspace();
  const key = 'cp:actions-open:' + user.id;
  const [open, setOpen] = useState(() => trainerStorage('localStorage', key, !window.matchMedia('(max-width: 760px)').matches));
  const rows = [
    [!banner && pending.length, 'Propositions reçues', 'propositions'],
    [pendingRows?.length, 'Bilans à compléter', 'bilans'],
    [documentCount, 'Documents à renouveler', 'dossier?echeances=1'],
  ].filter(([count]) => count > 0);
  if (!rows.length) return null;
  return <section className="tn-actions"><button type="button" className="tn-actions-toggle" aria-expanded={open} aria-controls="trainer-action-links" onClick={() => {
    rememberTrainer('localStorage', key, !open); setOpen(!open);
  }}><strong>À traiter</strong><span>{rows.reduce((sum, item) => sum + item[0], 0)}</span><span aria-hidden="true">{open ? '▴' : '▾'}</span></button>
    {open && <div id="trainer-action-links">{rows.map(([count, label, slug]) => <Link key={slug} to={base + slug}>{label}<Counter count={count} /></Link>)}</div>}
  </section>;
}
export function QuickAdd() {
  const location = useLocation();
  const [menu, setMenu] = useState(false);
  const primary = /\/formateur\/(planning|missions|propositions|statistiques|bilans|mes-of|profil|dossier|parametres|disponibilites)\/?$/.test(location.pathname);
  if (!primary || location.search.includes('mode=saisie') || location.search.includes('ajouter=') || location.search.includes('vue=partager')) return null;
  return <div className="tn-fab" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setMenu(false); }} onKeyDown={event => {
    if (event.key === 'Escape') { setMenu(false); event.currentTarget.querySelector('button').focus(); }
  }}>
    <button type="button" className="tn-fab-trigger" aria-expanded={menu} aria-label="Ajout rapide" onClick={() => setMenu(!menu)}>{menu ? '×' : '+'}</button>
    {menu && <nav aria-label="Ajout rapide" className="tn-fab-list">
      <Link to={base + 'missions/nouvelle'}>Ajouter une mission</Link>
      <Link to={base + 'disponibilites?mode=saisie&jour=' + day()}>Ajouter une disponibilité</Link>
      {enabled && <Link to={base + 'dossier?ajouter=1'}>Ajouter un document</Link>}
    </nav>}
  </div>;
}
