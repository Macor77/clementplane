import React from 'react';
import ReactDOM from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { installRecipeGuard } from './transport';
import RecipePanel from './RecipePanel';

installRecipeGuard();

const unavailableRoute = /^\/(?:dossier-invite\.html|dossiers-recus|google-calendar-callback\.html|microsoft-calendar-callback\.html|invitation-of|proposition|revalidation)(?:\/|$)/;

async function startRecipe() {
  const root = ReactDOM.createRoot(document.getElementById('root'));
  if (unavailableRoute.test(window.location.pathname)) {
    root.render(<main>
      <h1>Lien indisponible dans la recette</h1>
      <p>Les accès invités et les retours des agendas externes sont désactivés dans cet aperçu.</p>
      <a href="/formateur/planning">Ouvrir le planning de recette</a>
    </main>);
    return;
  }
  const [{ default: App }, { default: ErrorBoundary }, { AuthProvider }] = await Promise.all([
    import('../../src/App.jsx'),
    import('../../src/ErrorBoundary.jsx'),
    import('../../src/context/AuthContext.jsx'),
  ]);
  const router = createBrowserRouter([{
    path: '*',
    element: <AuthProvider><App /></AuthProvider>,
  }]);
  root.render(
    <React.StrictMode>
      <RecipePanel />
      <ErrorBoundary><RouterProvider router={router} /></ErrorBoundary>
    </React.StrictMode>
  );
}

void startRecipe();
