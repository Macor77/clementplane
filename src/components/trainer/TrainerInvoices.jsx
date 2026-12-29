import { Link, Navigate, useLocation } from 'react-router-dom';

// This entry point never mounts the private workspace. A click during the
// access check must still take an invited trainer to the protected route.
export default function TrainerInvoices({ checking, hasAccess }) {
  const { search, hash } = useLocation();
  if (checking) return <span role="status">Chargement…</span>;
  if (hasAccess) return <Navigate replace to="/formateur/facturation" />;
  if (search || hash) return <Navigate replace to="/formateur/factures" />;

  return <section className="tn-invoices" aria-labelledby="tn-invoices-title">
    <header className="page-heading"><h1 id="tn-invoices-title">Factures</h1></header>
    <div className="tn-invoices-notice">
      <svg width="142" height="112" viewBox="0 0 142 112" fill="none" aria-hidden="true">
        <circle cx="71" cy="56" r="54" fill="#ebf4ff" />
        <g strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
          <rect x="34" y="24" width="57" height="72" rx="6" transform="rotate(-11 34 24)" fill="#c8dff8" stroke="#81afe3" />
          <path d="M56 12h38l16 16v57a6 6 0 0 1-6 6H56a6 6 0 0 1-6-6V18a6 6 0 0 1 6-6Z" fill="#fff" stroke="#19549c" />
          <path d="M94 12v13a3 3 0 0 0 3 3h13M63 30h14" stroke="#19549c" />
          <path d="M63 45h34M63 55h34M63 65h17" stroke="#81afe3" />
          <circle cx="106" cy="82" r="20" fill="#e1f6f1" stroke="#137666" />
          <path d="M106 71v11l7 4" stroke="#137666" />
        </g>
      </svg>
      <h2>Fonctionnalité en cours de développement</h2>
      <p>Tu pourras bientôt créer tes factures à partir de tes missions, les télécharger en PDF et suivre les règlements de tes clients directement dans Clementplane.</p>
      <Link to="/formateur/planning">Retour à mon agenda</Link>
    </div>
  </section>;
}
