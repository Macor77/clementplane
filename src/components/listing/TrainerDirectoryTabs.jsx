import { NavLink } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { canViewOrganizationDossiers, receivedDossiersPath } from '../../dossier/organizationNavigation';

export default function TrainerDirectoryTabs() {
  const { currentOrganization, organizationRole } = useAuth();
  if (!currentOrganization || !canViewOrganizationDossiers(organizationRole)) return null;

  return (
    <nav className="trainer-directory-tabs" aria-label="Rubriques des formateurs">
      <NavLink end to="/listing">Liste des formateurs</NavLink>
      <NavLink end to={receivedDossiersPath(currentOrganization.id)}>Dossiers reçus</NavLink>
    </nav>
  );
}
