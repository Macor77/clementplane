/** Keep the same stable ordering on every page of a PostgREST query. */
export async function readAllRows(query) {
  const rows = [];
  for (let from = 0; ; from += 500) {
    const { data, error } = await query().range(from, from + 499);
    if (error) throw error;
    if (!Array.isArray(data)) throw new Error('Données indisponibles.');
    rows.push(...data);
    if (data.length < 500) return rows;
  }
}
