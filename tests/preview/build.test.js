import { describe, expect, it } from 'vitest';
import { recipeEnabled } from './build';

describe('activation du build de recette', () => {
  const branch = 'feature/v1.9.0-navigation-formateur';

  it('limite la recette Vercel à la branche de prévisualisation autorisée', () => {
    expect(recipeEnabled({ VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: branch })).toBe(true);
    expect(recipeEnabled({ VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'autre-branche', CLEMENTPLANE_LOCAL_RECIPE: '1' })).toBe(false);
    expect(recipeEnabled({ VERCEL_ENV: 'production', VERCEL_GIT_COMMIT_REF: branch, CLEMENTPLANE_LOCAL_RECIPE: '1' })).toBe(false);
    expect(recipeEnabled({ VERCEL: '1', VERCEL_GIT_COMMIT_REF: branch, CLEMENTPLANE_LOCAL_RECIPE: '1' })).toBe(false);
  });

  it('exige une activation explicite hors Vercel', () => {
    expect(recipeEnabled({})).toBe(false);
    expect(recipeEnabled({ VERCEL_GIT_COMMIT_REF: branch })).toBe(false);
    expect(recipeEnabled({ CLEMENTPLANE_LOCAL_RECIPE: '1' })).toBe(true);
    expect(recipeEnabled({ CLEMENTPLANE_LOCAL_RECIPE: 'true' })).toBe(false);
  });
});
