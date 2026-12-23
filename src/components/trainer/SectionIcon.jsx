const paths = {
  billing: 'M6 3h12v18l-3-2-3 2-3-2-3 2z M9 7h6 M9 11h6 M9 15h3',
  agenda: 'M4 5h16v16H4z M4 10h16 M8 3v4 M16 3v4',
  missions: 'M3 8h18v12H3z M8 8V5h8v3 M3 12q9 5 18 0 M10 14h4',
  of: 'M4 21V5l10-2v18 M14 9h6v12 M2 21h20 M7 8h1 M10 7h1 M7 12h1 M10 11h1 M8 21v-4h3v4',
  profil: 'M15.5 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0 M4 21v-2a8 7 0 0 1 16 0v2',
  settings: 'M4 6h7 M15 6h5 M4 12h2 M10 12h10 M4 18h10 M18 18h2 M11 3v6 M6 9v6 M14 15v6',
};
export default function SectionIcon({ id }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[id]} /></svg>;
}
