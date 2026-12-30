import { useEffect, useRef, useState } from 'react';
import { APP_ORIGIN, CONTENT_DATE, commonFaq, partnerFaq, guides, getSitePage, tutorialVideos, tutorialPlaylistUrl } from './content';
import { applySiteMetadata } from './metadata';
import './site.css';
import PartnerProgram, { PartnerInvite } from './PartnerProgram';

const navItems = [['/formateurs-independants', 'Formateurs'], ['/organismes-de-formation', 'Organismes'], ['/tutoriels', 'Tutoriels'], ['/tarifs', 'Tarifs'], ['/nouveautes', 'Nouveautés']];
const trainerUrl = `${APP_ORIGIN}/inscription`;
const organizationUrl = `${APP_ORIGIN}/inscription-organisme`;

function Arrow() { return <span aria-hidden="true">↗</span>; }
function AudienceBadges({ audiences }) {
  return <div className="site-audience-labels">{audiences.map(audience => <span className={`site-audience-badge site-audience-badge-${audience}`} key={audience}>{audience === 'trainer' ? 'Formateurs indépendants' : 'Organismes de formation'}</span>)}</div>;
}

function Header({ page, preview }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef(null);
  const accountDialog = useRef(null);
  useEffect(() => {
    if (!menuOpen) return;
    const close = event => { if (event.key === 'Escape') { setMenuOpen(false); menuButton.current?.focus(); } };
    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  }, [menuOpen]);
  const links = navItems.map(([href, label]) => <a data-audience={href === '/formateurs-independants' ? 'trainer' : href === '/organismes-de-formation' ? 'organization' : undefined} href={href} key={href} aria-current={page?.path === href ? 'page' : undefined}>{label}</a>);
  return <>
    <a className="site-skip" href="#contenu">Aller au contenu</a>
    {preview && <div className="site-preview">Aperçu du nouveau site · Les liens de connexion et d’inscription ouvrent l’application actuelle.</div>}
    <header className="site-header"><div className="site-container site-header-inner">
      <a className="site-logo" href="/" aria-label="Clementplane — accueil"><img src="/brand/clementplane-logo.svg" width="168" height="38" alt="Clementplane" /></a>
      <nav className="site-desktop-nav" aria-label="Navigation du site">{links}</nav>
      <div className="site-header-actions"><a className="site-login" href={`${APP_ORIGIN}/connexion`}>Connexion</a><button type="button" className="site-button site-button-small" onClick={() => accountDialog.current?.showModal()}>Créer mon compte</button><button ref={menuButton} type="button" className="site-menu-button" aria-label="Menu du site" aria-expanded={menuOpen} aria-controls="site-mobile-menu" onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? '×' : '☰'}</button></div>
    </div><nav id="site-mobile-menu" className="site-mobile-nav" aria-label="Navigation mobile" hidden={!menuOpen}>{links}<a href={`${APP_ORIGIN}/connexion`}>Se connecter</a><a href="/contact">Nous contacter</a></nav></header>
    <dialog ref={accountDialog} className="site-account-dialog" aria-labelledby="site-account-title">
      <button className="site-dialog-close" type="button" aria-label="Fermer le choix du profil" onClick={() => accountDialog.current?.close()}>×</button>
      <p className="site-eyebrow">Bienvenue dans Clementplane</p><h2 id="site-account-title">Quel espace souhaitez-vous créer ?</h2>
      <div className="site-account-choices"><a className="site-audience-trainer" href={trainerUrl}><span>Je suis formateur indépendant</span><p>Mon agenda, mes missions, mes documents et mon activité.</p><strong>Créer mon espace formateur <Arrow /></strong></a><a className="site-audience-organization" href={organizationUrl}><span>Je suis un organisme de formation</span><p>Mon réseau de formateurs et le suivi de mes missions.</p><strong>Créer mon espace OF <Arrow /></strong></a></div>
      <p className="site-small">Vous avez les deux activités ? Utilisez la même adresse e-mail pour vos deux profils.</p>
      <a href={`${APP_ORIGIN}/connexion`}>J’ai déjà un compte</a>
    </dialog>
  </>;
}

function Footer() {
  return <footer className="site-footer" id="contact"><div className="site-container"><div className="site-footer-grid"><div><a href="/" aria-label="Clementplane — accueil"><img src="/brand/clementplane-logo-light.svg" width="178" height="40" alt="Clementplane" /></a><p>L’espace de travail des formateurs indépendants et de leurs organismes partenaires.</p></div><div><strong>Votre espace</strong><a href="/formateurs-independants">Pour les formateurs</a><a href="/organismes-de-formation">Pour les organismes</a><a href="/tarifs">Tarifs et accès</a><a href={`${APP_ORIGIN}/connexion`}>Se connecter</a></div><div><strong>Pour vous accompagner</strong><a href="/tutoriels">Tous les tutoriels</a><a href="/formateurs-partenaires">Formateurs partenaires</a><a href="/tutoriels/installer-sur-mobile">Installer sur mobile</a><a href="/nouveautes">Les nouveautés</a></div><div><strong>Clementplane</strong><a href="/a-propos">Notre histoire</a><a href="/contact">Nous contacter</a><a href="mailto:contact@clementplane.fr">contact@clementplane.fr</a></div></div><div className="site-footer-bottom"><span>© Clementplane · Alter Prévention</span><nav aria-label="Informations légales"><a href="https://www.clementplane.fr/mentions-legales">Mentions légales</a><a href="https://www.clementplane.fr/cgu">CGU</a><a href="https://www.clementplane.fr/confidentialite">Confidentialité</a><a href="https://www.clementplane.fr/traceurs">Traceurs</a></nav></div></div></footer>;
}

function Screen({ name = 'agenda-desktop', alt, eager = false, caption = true }) {
  return <figure className="site-screen"><div className="site-window-bar" aria-hidden="true"><i /><i /><i /><span>Clementplane</span></div><a href={`/landing/current/${name}.jpg`} target="_blank" rel="noreferrer" aria-label={`Agrandir : ${alt}`}><img src={`/landing/current/${name}.jpg`} alt={alt} width={name.includes('mobile') ? 390 : 1440} height={name === 'agenda-desktop' ? 1060 : 900} loading={eager ? 'eager' : 'lazy'} fetchPriority={eager ? 'high' : undefined} /></a>{caption && <figcaption>Interface Clementplane · données de démonstration</figcaption>}</figure>;
}

function Phone({ name, alt, label, eager = false, caption = true }) {
  return <figure className="site-mobile-visual">
    {label && <div className="site-phone-label">{label}</div>}
    <div className="site-phone"><Screen name={name} alt={alt} eager={eager} caption={false} /></div>
    {caption && <figcaption>Interface Clementplane · données de démonstration</figcaption>}
  </figure>;
}

function MobileShowcase() {
  return <div className="site-mobile-showcase">
    <p className="site-eyebrow">Votre quotidien, depuis votre téléphone</p>
    <div className="site-device-pair">
      <Phone name="proposals-mobile" label="Vos missions" alt="Propositions de mission Clementplane sur mobile, avec dates et accès au détail" eager caption={false} />
      <Phone name="statistics-mobile" label="Votre activité" alt="Statistiques Clementplane sur mobile : chiffre d’affaires réalisé, frais et missions" caption={false} />
    </div>
    <p className="site-device-caption">Interface Clementplane · données de démonstration</p>
    <a className="site-text-link" href="/tutoriels/installer-sur-mobile">Sur Android et iPhone <Arrow /></a>
  </div>;
}

function SectionHeading({ label, title, children }) { return <div className="site-section-heading">{label && <p className="site-eyebrow">{label}</p>}<h2>{title}</h2>{children && <p>{children}</p>}</div>; }
function FeatureList({ items }) { return <ul className="site-checks">{items.map(item => <li key={item}><span aria-hidden="true">✓</span>{item}</li>)}</ul>; }

function Signup({ audience }) {
  return <section className="site-signup" id="commencer"><div className="site-container"><p className="site-eyebrow">Votre prochain pas</p><h2>{audience === 'trainer' ? 'Un espace pour votre quotidien de formateur.' : audience === 'organization' ? 'Votre réseau. Vos missions. Un même espace.' : 'Votre prochaine mission commence ici.'}</h2><p>Créez votre espace et commencez avec vos propres contacts.</p><div className="site-actions">{audience !== 'organization' && <a className="site-button site-button-white" href={trainerUrl}>Créer mon espace formateur <Arrow /></a>}{audience !== 'trainer' && <a className={`site-button ${audience ? 'site-button-white' : 'site-button-outline-light'}`} href={organizationUrl}>Créer mon espace OF <Arrow /></a>}</div><a className="site-signup-terms" href="/tarifs">Voir les fonctionnalités incluses et les conditions d’accès</a></div></section>;
}

function Faq({ items = commonFaq, title = 'Les réponses à vos premières questions.' }) {
  return <section className="site-section site-container" id="faq"><div className="site-faq-layout"><SectionHeading label="En toute clarté" title={title}>Une question particulière ? <a href="/contact">Écrivez-nous.</a></SectionHeading><div className="site-faq">{items.map(([question, answer]) => <details key={question}><summary>{question}<span aria-hidden="true">+</span></summary><p>{answer}</p></details>)}</div></div></section>;
}

function Home() {
  return <>
    <section className="site-hero site-hero-home"><div className="site-container site-hero-grid"><div><p className="site-eyebrow">Formateurs indépendants & organismes de formation</p><h1>Votre activité de formateur,<br /><em>organisée au même endroit.</em></h1><p className="site-lead">Gérez vos missions, partagez vos disponibilités et centralisez vos documents professionnels avec Clementplane.</p><p className="site-founder-note">Créé par Vincent Macor, professionnel de la formation, Clementplane évolue avec les besoins du terrain.</p><div className="site-actions"><a className="site-button site-button-trainer" href="/formateurs-independants">Découvrir mon espace <Arrow /></a><a className="site-button site-button-organization" href="/organismes-de-formation">Je suis un organisme <Arrow /></a></div><p className="site-hero-note"><span aria-hidden="true">✓</span> Planning, missions et documents <span>·</span> Ordinateur et mobile</p></div><MobileShowcase /></div></section>
    <div className="site-benefit-strip"><div className="site-container"><span>Un agenda pour toutes vos missions</span><span>Des documents partagés à votre main</span><span>Un réseau privé pour chaque OF</span></div></div>
    <section className="site-section site-container" id="fonctionnalites"><SectionHeading label="Du temps pour votre métier" title="Les informations utiles, au bon endroit.">Clementplane accompagne le travail entre formateurs et organismes, de la disponibilité au bilan de mission.</SectionHeading><div className="site-four-grid">{[
      ['01', 'Organisez votre planning', 'Vos disponibilités et vos missions, y compris celles que vous ajoutez vous-même.', '/formateurs-independants#agenda', 'Découvrir l’agenda'],
      ['02', 'Suivez vos missions', 'Proposition, réponse, affectation : chaque étape reste facile à retrouver.', '/organismes-de-formation#missions', 'Voir le parcours mission'],
      ['03', 'Partagez vos justificatifs', 'Un dossier professionnel à jour, avec les pièces choisies pour chaque destinataire.', '/tutoriels/dossier-professionnel', 'Découvrir le dossier'],
      ['04', 'Gardez une vue sur l’activité', 'Bilans, CA réalisé et frais détaillés pour mieux suivre votre activité de formateur.', '/tutoriels/statistiques-et-frais', 'Comprendre les statistiques'],
    ].map(([n, title, text, url, link]) => <article className="site-feature" key={n}><span className="site-feature-number">{n}</span><h3>{title}</h3><p>{text}</p><a href={url}>{link} <Arrow /></a></article>)}</div></section>
    <section className="site-section site-soft site-audience-trainer" id="formateurs"><div className="site-container site-split"><div><AudienceBadges audiences={['trainer']} /><h2>Un espace utile dès votre première mission.</h2><p>Vous travaillez avec plusieurs organismes ? Retrouvez votre activité dans un même espace, même si certains partenaires n’utilisent pas Clementplane.</p><FeatureList items={['Ajoutez vos missions et partagez vos disponibilités.', 'Préparez vos documents et suivez leurs échéances.', 'Consultez votre CA réalisé et le détail de vos frais.']} /><a className="site-text-link" href="/formateurs-independants">Découvrir mon espace formateur <Arrow /></a></div><Phone name="statistics-mobile" alt="Suivi d’activité Clementplane sur téléphone : chiffre d’affaires et frais réalisés" /></div></section>
    <section className="site-section site-container site-audience-organization" id="of"><div className="site-split site-split-reverse"><Screen name="organization-desktop" alt="Recherche de formateurs dans le réseau privé d’un organisme" /><div><AudienceBadges audiences={['organization']} /><h2>Votre réseau mérite une vue d’ensemble.</h2><p>Retrouvez les profils adaptés à votre mission et suivez vos échanges jusqu’à l’affectation du formateur.</p><FeatureList items={['Importez et organisez votre réseau privé.', 'Recherchez par compétence, disponibilité et distance.', 'Retrouvez les justificatifs et les bilans partagés.']} /><a className="site-text-link" href="/organismes-de-formation">Découvrir mon espace organisme <Arrow /></a></div></div></section>
    <section className="site-section site-container"><div className="site-trust"><div><p className="site-eyebrow">Une collaboration qui respecte chacun</p><h2>Vous choisissez ce que vous partagez.</h2></div><div><p>Chaque organisme garde son réseau et ses informations internes. Le formateur choisit ses documents et leurs destinataires ; ses missions personnelles et ses frais restent privés.</p><a href="https://www.clementplane.fr/confidentialite">Comprendre la confidentialité <Arrow /></a></div></div></section>
    <section className="site-section site-soft" id="tutoriels"><div className="site-container"><SectionHeading label="Prise en main" title="Quelques minutes pour commencer.">Des guides concrets pour vos premières actions.</SectionHeading><GuideCards items={guides.slice(0, 3)} /><div className="site-section-end"><a className="site-text-link" href="/tutoriels">Voir tous les tutoriels <Arrow /></a><a className="site-text-link" href="/tutoriels/installer-sur-mobile">Installer sur mon téléphone <Arrow /></a></div></div></section>
    <PartnerInvite /><Faq items={[commonFaq[0], commonFaq[1], partnerFaq[0], partnerFaq[1]]} /><Signup />
  </>;
}

function Audience({ organization = false }) {
  return <>
    <section className="site-hero"><div className="site-container site-hero-grid"><div><AudienceBadges audiences={[organization ? 'organization' : 'trainer']} /><h1>{organization ? <>Votre réseau de formateurs.<br /><em>Des missions bien suivies.</em></> : <>Votre métier : former.<br /><em>Votre activité, à portée de main.</em></>}</h1><p className="site-lead">{organization ? 'Rassemblez vos contacts, consultez leurs disponibilités et gardez le fil de vos propositions jusqu’à l’affectation.' : 'Formations courtes en entreprise, interventions pour plusieurs OF : gardez vos missions, vos documents et votre activité à portée de main, depuis votre téléphone.'}</p><div className="site-actions"><a className="site-button" href={organization ? organizationUrl : trainerUrl}>Créer mon espace {organization ? 'OF' : 'formateur'} <Arrow /></a><a className="site-button site-button-secondary" href="/tutoriels">Voir les tutoriels</a></div><p className="site-hero-note"><a href="/tarifs">Voir ce qui est inclus</a></p></div>{organization ? <Screen name="organization-desktop" alt="Le réseau privé de formateurs de l’organisme" eager /> : <MobileShowcase />}</div></section>
    {organization ? <>
      <section className="site-section site-container"><SectionHeading label="Votre réseau professionnel" title="Trouvez les profils adaptés à votre besoin.">Partez des formateurs que vous connaissez, importez vos contacts et utilisez les critères utiles à votre mission.</SectionHeading><div className="site-three-grid">{[['Un réseau privé', 'Conservez vos contacts, notes et informations internes dans l’espace de votre organisme.'], ['Des critères concrets', 'Consultez les compétences, les disponibilités et la distance par rapport au lieu de la mission.'], ['Un contexte commun', 'Retrouvez les informations du formateur et vos échanges depuis sa fiche et les missions.']].map(([title, text]) => <article className="site-feature" key={title}><h3>{title}</h3><p>{text}</p></article>)}</div></section>
      <section className="site-section site-soft" id="missions"><div className="site-container"><SectionHeading label="Du besoin à l’affectation" title="Chaque étape de la mission reste visible." /><ol className="site-steps-row">{[['Créez la mission', 'Lieu, dates, horaires et compétences attendues.'], ['Proposez-la', 'Choisissez les profils et le mode de contact.'], ['Suivez les réponses', 'Retrouvez l’acceptation ou le refus du formateur.'], ['Confirmez l’affectation', 'L’affectation finalise la mission et actualise le planning.']].map(([title, text], i) => <li key={title}><span>{String(i + 1).padStart(2, '0')}</span><h3>{title}</h3><p>{text}</p></li>)}</ol><p className="site-callout">Une proposition acceptée attend encore votre affectation définitive. Vous gardez la main sur le formateur retenu.</p><a className="site-text-link" href="/tutoriels/accept-and-assign">Voir le parcours complet des deux côtés <Arrow /></a></div></section>
      <section className="site-section site-container"><div className="site-split"><div><p className="site-eyebrow">Documents & réalisations</p><h2>Les informations partagées, faciles à retrouver.</h2><p>Depuis la fiche formateur ou « Dossiers reçus », consultez et téléchargez les justificatifs qu’il a choisis pour votre organisme.</p><p>Sur vos missions, retrouvez les bilans déclarés : réalisations, durées, effectifs et observations partagées. Les dépenses et difficultés privées restent dans l’espace du formateur.</p><a className="site-text-link" href="/tutoriels/dossier-professionnel">Comprendre le partage des documents <Arrow /></a></div><Screen name="documents-desktop" alt="Dossier professionnel avec justificatifs et échéances" /></div></section>
    </> : <>
      <section className="site-section site-container" id="agenda"><SectionHeading label="Votre planning de formateur" title="Toutes vos missions ont leur place.">Ajoutez vos propres interventions et retrouvez les missions confiées par vos organismes partenaires. Vos missions personnelles restent privées.</SectionHeading><div className="site-three-grid">{[['Un agenda central', 'Passez du mois à la semaine ou à la liste pour préparer vos prochaines interventions.'], ['Des disponibilités partagées', 'Mettez vos disponibilités à jour et préparez leur partage avec vos contacts OF.'], ['Google Agenda et Outlook', 'Retrouvez vos missions dans votre agenda Google ou Outlook / Microsoft 365, selon les connexions accessibles à votre compte. Les modifications se font dans Clementplane.']].map(([title, text]) => <article className="site-feature" key={title}><h3>{title}</h3><p>{text}</p></article>)}</div><div className="site-section-end"><a className="site-text-link" href="/tutoriels/partager-disponibilites">Partager mes disponibilités <Arrow /></a><a className="site-text-link" href="/tutoriels/google-agenda">Connecter mon agenda <Arrow /></a></div></section>
      <section className="site-section site-soft"><div className="site-container site-split"><Phone name="documents-mobile" alt="Documents professionnels Clementplane sur téléphone : CV et attestation RC professionnelle" /><div><p className="site-eyebrow">Votre dossier professionnel</p><h2>Vos justificatifs prêts à être partagés.</h2><p>CV, diplômes, attestation RC professionnelle, déclaration d’activité… Centralisez vos pièces et renseignez leurs échéances.</p><FeatureList items={['Vous seul ajoutez et remplacez vos documents.', 'Vous choisissez les pièces et les destinataires.', 'Vos OF peuvent consulter et télécharger les pièces partagées.']} /><a className="site-text-link" href="/tutoriels/dossier-professionnel">Préparer mon dossier <Arrow /></a></div></div></section>
      <section className="site-section site-container"><div className="site-split"><div><p className="site-eyebrow">Votre suivi d’activité</p><h2>Des chiffres pour comprendre votre activité.</h2><p>Complétez vos bilans et consultez le CA des formations réalisées, les durées, les effectifs et les frais engagés.</p><p>Choisissez une période, ouvrez le détail par mission et consultez vos dépenses par catégorie. Les montants HT et TTC restent séparés.</p><a className="site-text-link" href="/tutoriels/statistiques-et-frais">Explorer les statistiques et les frais <Arrow /></a></div><Phone name="statistics-mobile" alt="Statistiques et frais privés du formateur dans Clementplane sur téléphone" /></div></section>
      <section className="site-section site-soft" id="sur-mobile"><div className="site-container site-install-panel">
        <div className="site-install-brand"><img src="/icons/clementplane-icon-192.png" width="104" height="104" alt="Clementplane" loading="lazy" /><span>Android &amp; iPhone</span></div>
        <div><p className="site-eyebrow">Toujours à portée de main</p><h2>Clementplane sur<br />votre écran d’accueil.</h2><p>Ajoutez Clementplane à l’écran d’accueil de votre téléphone pour retrouver votre espace entre deux formations. Votre compte et vos informations restent les mêmes sur mobile et sur ordinateur.</p><a className="site-button" href="/tutoriels/installer-sur-mobile">Installer sur mon téléphone <Arrow /></a><p className="site-small">Connexion Internet nécessaire pour consulter et modifier les données.</p></div>
      </div></section>
    </>}
    {!organization && <><section className="site-section site-container"><SectionHeading label="Du planning au suivi" title="Une continuité dans votre activité.">Préparez vos missions, renseignez ce qui a été réalisé et retrouvez les informations utiles pour la suite.</SectionHeading><div className="site-three-grid">{[['Missions', 'Organisez vos interventions, leurs dates et les informations de vos organismes partenaires.'], ['Réalisations', 'Complétez vos bilans et suivez votre activité réalisée ainsi que vos frais privés.']].map(([title, text]) => <article className="site-feature" key={title}><span className="site-badge">Disponible</span><h3>{title}</h3><p>{text}</p></article>)}<article className="site-feature site-feature-pilot"><span className="site-badge site-badge-pilot">Facturation · Accès pilote</span><h3>Facturation</h3><p>Le parcours de facturation prolonge le suivi des missions pour les comptes admis au pilote. Il est offert pendant cette phase.</p><a href="/tarifs">Voir les conditions d’accès <Arrow /></a></article></div></section><PartnerInvite /></>}
    <Faq items={organization ? [commonFaq[0], commonFaq[2], commonFaq[3], commonFaq[4]] : [commonFaq[1], commonFaq[2], partnerFaq[0], partnerFaq[1], ['Puis-je déjà facturer avec Clementplane ?', 'La facturation est offerte pendant la phase pilote. Elle reste réservée aux comptes admis, selon les fonctions activées pour leur entreprise. L’ouverture générale n’est pas encore annoncée.']]} /><Signup audience={organization ? 'organization' : 'trainer'} />
  </>;
}

function PageIntro({ label, title, children }) { return <section className="site-page-intro site-container"><p className="site-eyebrow">{label}</p><h1>{title}</h1><p className="site-lead">{children}</p></section>; }

function GuideCards({ items }) {
  return <div className="site-three-grid">{items.map(guide => <article className={`site-guide-card ${guide.audiences.length === 1 ? `site-audience-${guide.audiences[0]}` : ''}`} key={guide.id}><AudienceBadges audiences={guide.audiences} /><div className="site-guide-meta"><span>{guide.category}</span><span>{guide.duration}</span></div><h3><a href={`/tutoriels/${guide.id}`}>{guide.title}</a></h3><p>{guide.introduction}</p><a className="site-text-link" href={`/tutoriels/${guide.id}`}>Lire le guide <Arrow /></a></article>)}</div>;
}

function VideoTutorials() {
  return <section className="site-section site-soft" id="videos" aria-labelledby="site-videos-title"><div className="site-container"><p className="site-eyebrow">Tutoriels vidéo</p><h2 id="site-videos-title" tabIndex="-1">Les gestes expliqués en vidéo.</h2><p className="site-lead">Disponibilités, documents, installation sur mobile… Retrouvez les démonstrations sur la chaîne ClementPlane.</p><div className="site-video-grid">{tutorialVideos.map(video => <article className="site-video-card" key={video.id}><div className="site-video-top"><span className="site-video-play" aria-hidden="true">▶</span><span>{video.topic}</span>{video.pilot && <span className="site-badge site-badge-pilot">Accès pilote</span>}</div><AudienceBadges audiences={video.audiences} /><h3>{video.title}</h3>{video.pilot && <p>Pour les comptes admis au pilote facturation.</p>}<a className="site-text-link" href={`https://www.youtube.com/shorts/${video.id}`} target="_blank" rel="noreferrer" aria-label={`Voir la vidéo : ${video.title} (YouTube, nouvel onglet)`}>Voir la vidéo sur YouTube <Arrow /></a></article>)}</div><a className="site-button site-button-secondary" href={tutorialPlaylistUrl} target="_blank" rel="noreferrer">Voir toute la playlist YouTube <Arrow /></a></div></section>;
}

function Tutorials() {
  const [audience, setAudience] = useState('all');
  const selected = guides.filter(guide => audience === 'all' || guide.audiences.includes(audience));
  return <><PageIntro label="Tutoriels Clementplane" title="Une action. Un guide. C’est parti.">Les étapes utiles pour prendre votre espace en main, à votre rythme.</PageIntro><nav className="site-container site-tutorial-jumps" aria-label="Choisir le format du tutoriel"><a className="site-button" href="#videos"><span aria-hidden="true">▶</span> Voir les tutoriels vidéo <span aria-hidden="true">↓</span></a><a className="site-button site-button-secondary" href="#guides">Consulter les guides pas à pas</a></nav><section id="guides" className="site-container site-section"><div className="site-filter" role="group" aria-label="Filtrer les tutoriels par profil">{[['all', 'Tous les guides'], ['trainer', 'Formateurs'], ['organization', 'Organismes']].map(([value, label]) => <button key={value} type="button" data-audience={value} aria-pressed={audience === value} onClick={() => setAudience(value)}>{label}</button>)}</div><p className="site-small" role="status">{selected.length} guides disponibles · Parcours relus le 30 décembre 2026</p><GuideCards items={selected} /></section><VideoTutorials /><Signup /></>;
}

function Guide({ guide }) {
  return <><div className="site-container site-breadcrumb"><a href="/">Accueil</a><span aria-hidden="true">/</span><a href="/tutoriels">Tutoriels</a><span aria-hidden="true">/</span><span>{guide.category}</span></div><article className="site-container site-guide-article"><header><AudienceBadges audiences={guide.audiences} /><p className="site-eyebrow">{guide.category} · {guide.duration}</p><h1>{guide.title}</h1><p className="site-lead">{guide.introduction}</p><p className="site-small">Équipe Clementplane · Parcours vérifié sur la version actuelle le <time dateTime={CONTENT_DATE}>30 décembre 2026</time></p></header><ol className="site-guide-steps">{guide.steps.map((step, i) => <li key={step.title}><span className="site-step-index">{String(i + 1).padStart(2, '0')}</span><div><h2>{step.title}</h2><p>{step.description}</p>{step.consequence && <p className="site-guide-consequence">{step.consequence}</p>}{step.image && <img src={step.image} alt={`Interface de démonstration : ${step.title}`} loading="lazy" width="1200" height="750" />}</div></li>)}</ol>{guide.pdf && <p><a className="site-button site-button-secondary" href={guide.pdf} target="_blank" rel="noreferrer">Télécharger le guide PDF <Arrow /></a></p>}<div className="site-callout"><strong>Besoin d’un coup de main ?</strong><p><a href="/contact">Contactez Clementplane</a> en précisant l’étape qui vous pose question.</p></div><a className="site-text-link" href="/tutoriels">← Tous les tutoriels</a></article><Signup audience={guide.audiences.length === 1 ? guide.audiences[0] : undefined} /></>;
}

function Access() {
  return <><PageIntro label="Tarifs & accès" title="Une offre qui évolue avec vos besoins.">Accès actuellement offert pendant la phase de lancement.</PageIntro><section className="site-section site-container site-section-first"><div className="site-two-grid"><article className="site-access-card site-audience-trainer"><AudienceBadges audiences={['trainer']} /><h2>Votre activité au même endroit.</h2><FeatureList items={['Agenda et missions personnelles', 'Disponibilités et partage avec vos OF', 'Propositions et missions confirmées', 'Dossier professionnel et partages choisis', 'Bilans, statistiques et frais privés', 'Connexions aux agendas et installation mobile']} /><a className="site-button" href={trainerUrl}>Créer mon espace formateur <Arrow /></a></article><article className="site-access-card site-audience-organization"><AudienceBadges audiences={['organization']} /><h2>Votre réseau, vos collaborations.</h2><FeatureList items={['Réseau privé et import de formateurs', 'Recherche par compétence, disponibilité et distance', 'Création et propositions de missions', 'Suivi des réponses et affectations', 'Documents partagés par les formateurs', 'Bilans des missions de votre organisme']} /><a className="site-button" href={organizationUrl}>Créer mon espace OF <Arrow /></a></article></div><div className="site-pilot-box"><span className="site-badge site-badge-pilot">Facturation · Accès pilote</span><h2>Facturation offerte pendant la phase pilote.</h2><p>La facturation reste accessible aux comptes admis au pilote, selon les fonctions activées pour leur entreprise.</p><p>À ce stade, seule la fonctionnalité de facturation est envisagée comme payante à l’avenir. Aucun prix ni périmètre payant définitif n’est arrêté.</p><p>Le programme Formateurs partenaires prévoit deux mois d’observation, dont le démarrage reste à fixer. Son bilan ne déclenchera aucun paiement automatique. Les futures conditions seront annoncées avant toute souscription.</p><a href="/tutoriels#videos">Voir le tutoriel de paramétrage <Arrow /></a></div><p className="site-small">Situation au 30 décembre 2026. Retrouvez le cadre d’utilisation dans les <a href="https://www.clementplane.fr/cgu">CGU</a>.</p></section><Faq items={[commonFaq[1], partnerFaq[3], partnerFaq[1], commonFaq[4]]} /></>;
}

function News() {
  const updates = [
    ['Décembre 2026', 'Accès pilote', 'La facturation se prépare avec les premiers utilisateurs.', 'Un parcours progressif accompagne l’identification de l’entreprise, les paramètres et la numérotation. Les droits restent limités aux comptes admis ; les opérations disponibles dépendent de leur activation.', '/tarifs'],
    ['Décembre 2026', 'Disponible', 'Un partage des disponibilités plus simple sur mobile.', 'Préparez la période et les organismes destinataires depuis le haut de la page. Un lien vous ramène à la saisie des disponibilités lorsque vous souhaitez les modifier.', '/tutoriels/partager-disponibilites'],
    ['3 décembre 2026', 'Disponible', 'L’Agenda devient votre point de départ.', 'Les propositions en attente et les actions à traiter restent visibles. Retrouvez vos missions, vos OF et votre profil depuis une navigation adaptée au mobile.', '/formateurs-independants'],
    ['2 décembre 2026', 'Disponible', 'Votre dossier professionnel rejoint Clementplane.', 'Ajoutez vos justificatifs, renseignez leurs échéances et choisissez les pièces accessibles à chaque organisme ou adresse invitée.', '/tutoriels/dossier-professionnel'],
    ['17 novembre 2026', 'Disponible', 'Votre activité se lit aussi dans les chiffres.', 'Consultez votre CA réalisé, le détail de vos frais, les évolutions et les bilans restant à compléter, depuis votre ordinateur ou votre téléphone.', '/tutoriels/statistiques-et-frais'],
    ['Agendas connectés', 'Selon le compte', 'Google Agenda et Outlook / Microsoft 365.', 'Les missions peuvent être copiées vers un calendrier dédié. Google Agenda est disponible ; Outlook reste soumis à l’activation du compte.', '/tutoriels/google-agenda'],
    ['14 octobre 2026', 'Disponible', 'Retrouvez vos missions dans Google Agenda.', 'Une connexion facultative crée un calendrier dédié. Les mises à jour partent de Clementplane ; vos rendez-vous personnels Google ne sont pas importés.', '/tutoriels/google-agenda'],
  ];
  return <><PageIntro label="Clementplane évolue" title="Clementplane avance avec vous.">Les fonctionnalités disponibles aujourd’hui et les prochaines évolutions nourries par les retours du terrain.</PageIntro><section className="site-container site-news-list">{updates.map(([date, status, title, text, link]) => <article key={title}><div className="site-news-date">{date}<span className={`site-badge ${status === 'Disponible' ? '' : 'site-badge-pilot'}`}>{status}</span></div><div><h2>{title}</h2><p>{text}</p><a href={link}>En savoir plus <Arrow /></a></div></article>)}</section><Signup /></>;
}

function About() {
  return <><PageIntro label="À propos de Clementplane" title="Né du quotidien de la formation.">Un projet construit à partir des besoins des organismes de formation et des formateurs indépendants.</PageIntro><section className="site-container site-prose"><h2>Une idée issue des collaborations de terrain.</h2><p>Vincent Macor dirige Alter Prévention, un organisme de formation qui travaille avec des formateurs indépendants. Clementplane est né de ce quotidien : retrouver les disponibilités, proposer une mission, suivre les réponses et garder les bonnes informations à portée de main.</p><p>Le projet a progressivement intégré l’agenda personnel du formateur, les bilans d’activité, les frais et le dossier professionnel.</p><h2>Deux publics, une collaboration mieux organisée.</h2><p>Le formateur dispose d’un espace utile pour sa propre activité, avec ou sans partenaire inscrit. L’organisme conserve son réseau privé et suit les missions confiées à ses intervenants.</p><h2>Des évolutions expliquées et progressives.</h2><p>Les retours d’usage nourrissent les améliorations. La page <a href="/nouveautes">Nouveautés</a> distingue les fonctions disponibles de celles encore proposées à un groupe pilote.</p><h2>Contribuer, si vous le souhaitez.</h2><p>Le programme <a href="/formateurs-partenaires">Formateurs partenaires</a> permet d’échanger directement avec Vincent sur les usages du quotidien. Il est facultatif : vous pouvez utiliser Clementplane sans participer. Les retours orientent les priorités sans garantir le développement de chaque suggestion.</p><h2>Un interlocuteur pour vos questions.</h2><p>Clementplane est édité par Alter Prévention. Vous pouvez nous écrire à <a href="mailto:contact@clementplane.fr">contact@clementplane.fr</a> ou utiliser le <a href="/contact">formulaire de contact</a>.</p><div className="site-prose-links"><a href="https://www.clementplane.fr/mentions-legales">Mentions légales</a><a href="https://www.clementplane.fr/confidentialite">Protection de vos informations</a></div></section><Signup /></>;
}

function Contact({ preview }) {
  const [form, setForm] = useState({ firstName: '', lastName: '', email: '', profile: 'organization', message: '', website: '' });
  const [status, setStatus] = useState({ state: 'idle', message: '' });
  const startedAt = useRef(null);
  const submitting = useRef(false);
  useEffect(() => { startedAt.current = Date.now(); }, []);
  function change(event) { if (submitting.current) return; setForm(current => ({ ...current, [event.target.name]: event.target.value })); setStatus({ state: 'idle', message: '' }); }
  async function submit(event) {
    event.preventDefault();
    if (preview || submitting.current) return;
    submitting.current = true; setStatus({ state: 'submitting', message: '' });
    try {
      const { submitPublicContact } = await import('../services/publicContactService');
      await submitPublicContact({ ...form, startedAt: startedAt.current });
      setForm({ firstName: '', lastName: '', email: '', profile: 'organization', message: '', website: '' });
      setStatus({ state: 'success', message: 'Merci. Votre message a bien été transmis à Clementplane.' });
      startedAt.current = Date.now();
    } catch { setStatus({ state: 'error', message: 'Votre message n’a pas pu être envoyé. Votre saisie est conservée. Réessayez ou écrivez à contact@clementplane.fr.' }); }
    finally { submitting.current = false; }
  }
  return <><PageIntro label="Contact" title="Parlons de votre besoin.">Une question sur Clementplane ou une difficulté dans votre espace ? Écrivez-nous.</PageIntro><section className="site-container site-contact-layout"><aside><h2>Un échange direct.</h2><p>Précisez votre profil et ce que vous souhaitez faire. Pour une difficulté, indiquez la page concernée et le message affiché.</p><a className="site-text-link" href="mailto:contact@clementplane.fr">contact@clementplane.fr</a><p className="site-small">N’envoyez pas de mot de passe, de code de connexion ni de document confidentiel dans ce formulaire.</p><a href="/tutoriels">Consulter les tutoriels <Arrow /></a></aside><form className="site-contact-form" onSubmit={submit}>{preview && <p className="site-callout">Le formulaire est présenté pour la revue. L’envoi est désactivé dans cet aperçu.</p>}<div className="site-form-row"><label>Prénom<input name="firstName" autoComplete="given-name" value={form.firstName} onChange={change} maxLength="100" required /></label><label>Nom<input name="lastName" autoComplete="family-name" value={form.lastName} onChange={change} maxLength="100" required /></label></div><label>E-mail<input name="email" type="email" autoComplete="email" value={form.email} onChange={change} maxLength="254" required /></label><label>Vous êtes<select name="profile" value={form.profile} onChange={change}><option value="organization">Un organisme de formation</option><option value="trainer">Un formateur indépendant</option><option value="other">Autre</option></select></label><label>Votre message<textarea name="message" rows="6" value={form.message} onChange={change} maxLength="5000" required /></label><label className="site-honeypot" aria-hidden="true">Site internet<input name="website" tabIndex="-1" autoComplete="off" value={form.website} onChange={change} /></label><p className="site-small">Vos coordonnées servent à traiter votre demande. <a href="https://www.clementplane.fr/confidentialite">En savoir plus sur vos données.</a></p><button className="site-button" type="submit" disabled={preview || status.state === 'submitting'}>{status.state === 'submitting' ? 'Envoi en cours…' : 'Envoyer mon message'}</button><noscript><p>Pour nous écrire, utilisez <a href="mailto:contact@clementplane.fr">contact@clementplane.fr</a>. Le formulaire nécessite JavaScript.</p></noscript>{status.message && <p className={`site-form-status site-form-${status.state}`} role={status.state === 'error' ? 'alert' : 'status'}>{status.message}</p>}</form></section></>;
}

export default function PublicSite({ path = '/', preview = false }) {
  const page = getSitePage(path);
  useEffect(() => { if (page) return applySiteMetadata(page, preview); }, [page, preview]);
  let body;
  switch (page?.key) {
    case 'home': body = <Home />; break;
    case 'trainers': body = <Audience />; break;
    case 'organizations': body = <Audience organization />; break;
    case 'tutorials': body = <Tutorials />; break;
    case 'guide': body = <Guide guide={page.guide} />; break;
    case 'access': body = <Access />; break;
    case 'partners': body = <PartnerProgram preview={preview} />; break;
    case 'news': body = <News />; break;
    case 'about': body = <About />; break;
    case 'contact': body = <Contact preview={preview} />; break;
    default: body = <PageIntro label="Page introuvable" title="Retrouvons le bon chemin."><a href="/">Revenir à l’accueil de Clementplane</a></PageIntro>;
  }
  return <div className={`site-public ${['trainers', 'partners'].includes(page?.key) ? 'site-audience-trainer' : page?.key === 'organizations' ? 'site-audience-organization' : ''}`} id="top"><Header page={page} preview={preview} /><main id="contenu" tabIndex="-1">{body}</main><Footer /></div>;
}
