import { expect, it, vi } from 'vitest';
import { readAllRows } from '../readAllRows';
it('conserve les 1 205 lignes et signale une page incomplète en cas d’erreur', async () => {
  const values = Array.from({length:1205}, (_,i) => i);
  const range = vi.fn((a,b) => Promise.resolve({data:values.slice(a,b+1)}));
  expect(await readAllRows(() => ({range}))).toEqual(values);
  expect(range.mock.calls).toEqual([[0,499],[500,999],[1000,1499]]);
  range.mockImplementationOnce(() => ({data:values.slice(0,500)})).mockImplementationOnce(() => ({error:new Error('Réseau')}));
  await expect(readAllRows(() => ({range}))).rejects.toThrow('Réseau');
});
