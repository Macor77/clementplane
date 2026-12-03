import { blockNotice } from './transport';
import { addProposal, userId } from './state';
import './panel.css';

export default function RecipePanel() {
  return <aside className="recipe-panel" aria-label="Commandes de recette">
    <details>
      <summary>Recette · données fictives</summary>
      <p>Utilisez uniquement des données de test. Les modifications restent dans cet onglet jusqu’au rechargement.</p>
      <p>Les services de compte, les e-mails, la synchronisation d’agenda et les liens publics sont indisponibles.</p>
      <a href="/recette-test.png" download>Fichier pour le dépôt de test</a>
      <button type="button" onClick={() => {
        addProposal();
        window.dispatchEvent(new CustomEvent('cp-trainer-change', { detail: 'proposal' }));
        blockNotice('Une nouvelle proposition fictive est disponible.');
      }}>Simuler une proposition</button>
      <button type="button" onClick={() => {
        if (window.confirm('Réinitialiser les données de cet onglet ?')) {
          localStorage.removeItem('trainer_navigation_tour_v1:' + userId);
          for (const key of Object.keys(sessionStorage)) {
            if (key.startsWith('cp:proposal-banner:' + userId + ':')) sessionStorage.removeItem(key);
          }
          window.location.replace('/formateur/planning');
        }
      }}>Réinitialiser la recette</button>
    </details>
    <div id="recipe-notice" role="status" />
  </aside>;
}
