import { Link, useLocation } from 'react-router-dom';
import { organizationSection } from '../../utils/organizationNavigation';

export default function OrganizationNavigationLink({ item, onClick }) {
  const { pathname } = useLocation();
  const active = organizationSection(pathname) === item.section;
  return (
    <Link to={item.to} onClick={onClick} aria-current={active ? 'page' : undefined}
      className={`app-nav__link${active ? ' app-nav__link--active' : ''}`}>
      <span className="app-nav__icon" aria-hidden="true">{item.icon}</span>
      <span>{item.label}</span>
    </Link>
  );
}
