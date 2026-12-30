import { Link, NavLink, Navigate, useLocation, useParams } from 'react-router-dom';
import Settings from '../../pages/Settings';
import DiscoverClementplane from '../../pages/DiscoverClementplane';
import '../../styles/organizationNavigation.css';

function Section({ title, tabs, children, action }) {
  return (
    <div className="of-section">
      <header className="of-section__header">
        <h1>{title}</h1>
        {action}
      </header>
      <nav className="of-section__tabs" aria-label={`Rubriques ${title}`}>
        {tabs.map(({ to, label }) => <NavLink key={to} to={to} end>{label}</NavLink>)}
      </nav>
      {children}
    </div>
  );
}

export function OrganizationAgenda({ children, planning = false }) {
  return <Section title="Agenda" tabs={[
    { to: '/agenda', label: 'Planning' }, { to: '/missions', label: 'Missions' },
  ]} action={planning && <Link className="button button--primary" to="/missions/new">+ Créer une mission</Link>}>
    {children}
  </Section>;
}

export function OrganizationConfiguration() {
  const { tab } = useParams();
  if (!['profil', 'organisme', 'parametres'].includes(tab)) return <Navigate to="/configuration/profil" replace />;
  return <Section title="Configuration" tabs={[
    { to: '/configuration/profil', label: 'Mon profil' },
    { to: '/configuration/organisme', label: 'Mon organisme' },
    { to: '/configuration/parametres', label: 'Paramètres' },
  ]}>
    <Settings section={tab} />
  </Section>;
}

export function OrganizationHelp() {
  const { tab } = useParams();
  if (!['decouvrir', 'contact'].includes(tab)) return <Navigate to="/aide/decouvrir" replace />;
  return <Section title="Aide et ressources" tabs={[
    { to: '/aide/decouvrir', label: 'Découvrir Clementplane' },
    { to: '/aide/contact', label: 'Nous contacter' },
  ]}>
    <DiscoverClementplane audience="organization" section={tab} />
  </Section>;
}

// Bookmarks and emailed links retain their search parameters and anchors.
export function OrganizationRedirect({ to }) {
  const { search, hash } = useLocation();
  const contact = to === '/aide/decouvrir' && hash === '#contact';
  return <Navigate replace to={{ pathname: contact ? '/aide/contact' : to, search, hash: contact ? '' : hash }} />;
}
