import { getPublicTutorials } from '../content/tutorialLibrary.js';

export const SITE_ORIGIN = 'https://www.clementplane.fr';
export const APP_ORIGIN = 'https://app.clementplane.fr';
export const CONTENT_DATE = '2026-12-30';

export const commonFaq = [
  ['À qui s’adresse Clementplane ?', 'Clementplane accompagne d’abord les formateurs indépendants qui interviennent pour plusieurs organismes, notamment sur des formations courtes en entreprise. Ils organisent leurs missions, disponibilités, documents et suivi d’activité. Les organismes disposent aussi d’un espace pour leur réseau privé et leurs propositions de missions.'],
  ['Quels sont les tarifs de Clementplane ?', 'L’accès est actuellement offert pendant la phase de lancement. La facturation est également offerte pendant sa phase pilote, selon les conditions d’accès de ce pilote. Les futures offres restent à définir ; aucun prix ni passage automatique au payant n’est annoncé.'],
  ['Puis-je l’utiliser si mes partenaires ne sont pas inscrits ?', 'Oui. Un formateur peut ajouter ses propres missions et partager ses disponibilités avec ses contacts. Il peut aussi partager une sélection de justificatifs avec une adresse e-mail invitée. Un OF peut proposer une mission à un formateur qui n’a pas encore de compte.'],
  ['Qui peut voir mes informations ?', 'Chaque OF garde son réseau et ses informations internes privés. Les missions personnelles et les dépenses du formateur restent privées. Pour ses documents, le formateur choisit les pièces et les destinataires. Un OF ne voit que les justificatifs et les informations qui lui sont accessibles.'],
  ['Puis-je avoir un espace formateur et un espace OF ?', 'Oui. Vous pouvez créer ou rattacher les deux profils avec la même adresse e-mail. Un seul compte permet alors de passer d’un espace à l’autre.'],
  ['Puis-je utiliser Clementplane sur mon téléphone ?', 'Oui. Clementplane s’utilise dans le navigateur et s’ajoute à l’écran d’accueil sur Android et iPhone depuis app.clementplane.fr. Une connexion Internet reste nécessaire pour consulter et modifier vos données.'],
];

export const partnerFaq = [
  ['Clementplane est-il entièrement en pilote ?', 'Non. Clementplane est un outil professionnel déjà utilisable. Les fonctionnalités encore en validation sont identifiées, notamment la facturation, dont l’accès reste limité aux comptes admis au pilote.'],
  ['Faut-il être partenaire pour utiliser Clementplane ?', 'Non. Le programme Formateurs partenaires est facultatif. Vous pouvez créer votre compte et utiliser Clementplane sans candidater, rejoindre un groupe ou participer aux échanges.'],
  ['Que demande le programme Formateurs partenaires ?', 'Une utilisation de Clementplane pour vos missions habituelles et des retours réguliers pendant deux mois, avec un échange individuel d’environ 15 minutes par mois. Le démarrage reste à fixer. Vincent étudiera les candidatures pour réunir des profils variés.'],
  ['Clementplane restera-t-il gratuit ?', 'L’accès est actuellement offert pendant le lancement, sans promesse de gratuité permanente. La facturation est offerte en pilote. Les futures offres seront définies après observation des usages ; le bilan du programme ne déclenchera aucun paiement automatique.'],
];

export const quickGuides = [
  {
    id: 'partager-disponibilites', title: 'Ajouter et partager ses disponibilités', audiences: ['trainer'], duration: '3 min', category: 'Disponibilités',
    introduction: 'Mettez votre planning professionnel à jour et préparez le partage avec vos organismes partenaires.',
    steps: [
      { title: 'Renseigner ses disponibilités', description: 'Depuis votre Agenda, ouvrez la saisie des disponibilités. Choisissez les journées et le statut souhaité, puis attendez la confirmation de l’enregistrement.' },
      { title: 'Préparer ses contacts', description: 'Dans « Mes OF », retrouvez ou ajoutez les organismes avec lesquels vous travaillez.' },
      { title: 'Choisir la période et les destinataires', description: 'Ouvrez « Partager mes disponibilités ». Sélectionnez le mois puis les OF concernés. Le lien en haut de page vous permet de revenir à la saisie si une mise à jour est nécessaire.' },
      { title: 'Vérifier puis partager', description: 'Relisez la période et les destinataires avant de confirmer. Une mission affectée ou personnelle rend le créneau concerné indisponible ; les détails des missions personnelles restent privés.' },
    ],
  },
  {
    id: 'dossier-professionnel', title: 'Préparer et partager son dossier professionnel', audiences: ['trainer', 'organization'], duration: '4 min', category: 'Documents',
    introduction: 'Centralisez vos justificatifs et choisissez les pièces accessibles à chaque partenaire.',
    steps: [
      { title: 'Ouvrir ses documents', description: 'Dans « Mon profil » (ou « Profil » sur mobile), ouvrez « Mes documents ». Le dépôt peut demander une vérification d’identité et l’acceptation de l’annexe relative aux documents.' },
      { title: 'Ajouter un justificatif', description: 'Déposez un PDF ou une photo JPEG/PNG. Renseignez le type de pièce, son intitulé et son échéance lorsqu’elle existe.' },
      { title: 'Choisir le partage', description: 'Dans « Mes OF », ouvrez « Partager mes documents ». Choisissez un organisme ou une adresse invitée, les pièces concernées et la durée du partage.' },
      { title: 'Mettre à jour et gérer les accès', description: 'Remplacez une pièce lorsque nécessaire et choisissez les destinataires à prévenir. Le retrait d’un partage bloque les prochains accès ; les copies déjà téléchargées restent chez leurs destinataires.' },
    ],
  },
  {
    id: 'statistiques-et-frais', title: 'Suivre son activité réalisée et ses frais', audiences: ['trainer'], duration: '4 min', category: 'Activité',
    introduction: 'Complétez vos bilans pour retrouver des chiffres utiles sur vos formations réalisées.',
    steps: [
      { title: 'Compléter le bilan d’une mission', description: 'Ouvrez une mission puis son bilan. Confirmez sa réalisation et renseignez les durées, les apprenants entièrement et partiellement formés et le montant déclaré.' },
      { title: 'Renseigner les dépenses', description: 'Dans la partie privée du bilan, ajoutez les frais par catégorie : repas, hébergement, carburant ou autre dépense. Attendez la confirmation de sauvegarde.' },
      { title: 'Consulter les statistiques', description: 'Depuis « Missions », ouvrez les statistiques et choisissez la période. Le CA réalisé correspond aux formations confirmées réalisées, avec les montants HT et TTC séparés.' },
      { title: 'Explorer et compléter', description: 'Ouvrez les chiffres pour consulter le détail des missions ou des frais. Retrouvez les bilans à compléter et les aides « ? ». Le CA réalisé ne représente pas vos encaissements ; vos dépenses et difficultés restent privées.' },
    ],
  },
  {
    id: 'google-agenda', title: 'Synchroniser ses missions avec Google Agenda ou Outlook', audiences: ['trainer'], duration: '3 min', category: 'Agenda',
    introduction: 'Retrouvez vos missions dans un calendrier Clementplane dédié sur Google Agenda ou Outlook / Microsoft 365, selon les connexions accessibles à votre compte.',
    steps: [
      { title: 'Ouvrir les paramètres', description: 'Depuis « Mon profil » (ou « Profil » sur mobile), ouvrez « Paramètres ». Retrouvez les rubriques Google Agenda et, lorsque votre compte y a accès, Outlook / Microsoft 365.' },
      { title: 'Choisir Google ou Microsoft', description: 'Utilisez « Connecter Google » ou « Connecter Microsoft » dans la rubrique concernée. Sélectionnez votre compte et relisez les autorisations. Pour Microsoft 365 professionnel, les règles de votre organisation peuvent exiger un accord administrateur. Sur mobile, terminez le parcours dans le même navigateur.' },
      { title: 'Retrouver le calendrier', description: 'Après la dernière synchronisation réussie, ouvrez Google Agenda ou Outlook et affichez le calendrier « Prénom Nom — Clementplane ».' },
      { title: 'Continuer à gérer ses missions dans Clementplane', description: 'Les modifications partent de Clementplane vers l’agenda connecté. Vos rendez-vous personnels Google ou Microsoft ne sont pas importés. La connexion Outlook reste soumise à l’activation de votre compte. Les notes privées et la rémunération sont exclues par défaut.' },
    ],
  },
  {
    id: 'installer-sur-mobile', title: 'Installer Clementplane sur Android ou iPhone', audiences: ['trainer', 'organization'], duration: '2 min', category: 'Mobile',
    introduction: 'Ajoutez Clementplane à votre écran d’accueil pour retrouver votre espace depuis son icône.',
    steps: [
      { title: 'Ouvrir la bonne adresse', description: 'Ouvrez https://app.clementplane.fr dans Chrome sur Android ou Safari sur iPhone, puis connectez-vous à votre compte.' },
      { title: 'Sur Android', description: 'Utilisez « Installer Clementplane » si le bouton apparaît. Sinon, ouvrez le menu ⋮ de Chrome, puis « Installer l’application » ou « Ajouter à l’écran d’accueil ».' },
      { title: 'Sur iPhone ou iPad', description: 'Dans Safari, ouvrez le menu Partager, choisissez « Sur l’écran d’accueil », puis « Ajouter ». Selon la version de Safari, l’emplacement du menu peut varier.' },
      { title: 'Ouvrir Clementplane depuis son icône', description: 'Votre compte et vos missions restent les mêmes. Une connexion Internet est nécessaire pour consulter et modifier les données. Si une ancienne installation ne reçoit plus les nouveautés, remplacez-la depuis l’adresse officielle ci-dessus.' },
    ],
  },
];

// Public guides are reviewed independently of the older illustrated member library.
// Historic screenshots and PDFs are not presented as current production screens.
const reviewedMissionGuides = getPublicTutorials().map(guide => ({
  ...guide,
  steps: guide.steps.map(step => ({ ...step, image: undefined,
    description: step.description
      .replace('Cliquez sur « Voir » pour consulter les informations professionnelles.', 'Cliquez sur le nom du formateur pour ouvrir sa fiche et consulter ses informations professionnelles.')
      .replace('Une proposition envoyée dans Clementplane apparaît dans son espace Missions.', 'Une proposition envoyée dans Clementplane apparaît dans « Missions » → « Propositions reçues ». Un bandeau d’accueil signale les propositions en attente.')
      .replace('Le formateur consulte la mission nécessitant sa réponse.', 'Le formateur ouvre « Missions » → « Propositions reçues », ou utilise le bandeau des propositions en attente depuis son Agenda.')
  })),
}));
export const guides = [...quickGuides, ...reviewedMissionGuides].map(guide => ({
  ...guide, pdf: `/tutorials/current/${guide.id}.pdf`,
}));

export const tutorialPlaylistUrl = 'https://www.youtube.com/playlist?list=PLBtUokogRnQU';
// Titles and public links observed on the ClementPlane playlist on 2026-12-30.
export const tutorialVideos = [
  { id: '8wokejTse0M', title: 'Ajouter et partager ses disponibilités', audiences: ['trainer'], topic: 'Disponibilités', guideId: 'partager-disponibilites' },
  { id: 'YLeHMo6DGqE', title: 'Déposer et partager ses documents professionnels', audiences: ['trainer'], topic: 'Documents', guideId: 'dossier-professionnel' },
  { id: 'snSc_ZAz0mI', title: 'Ajouter ses disponibilités', audiences: ['trainer'], topic: 'Disponibilités', guideId: 'partager-disponibilites' },
  { id: 'dV2ploCTMgM', title: 'Partager ses disponibilités avec les organismes', audiences: ['trainer'], topic: 'Disponibilités', guideId: 'partager-disponibilites' },
  { id: 'nVY3FIJ9lnQ', title: 'Installer Clementplane sur mobile', audiences: ['trainer', 'organization'], topic: 'Android et iPhone', guideId: 'installer-sur-mobile' },
  { id: 'w8Yds6FqGP0', title: 'Installer Clementplane sur iPhone', audiences: ['trainer', 'organization'], topic: 'iPhone', guideId: 'installer-sur-mobile' },
  { id: 'K-mZr3WZwxQ', title: 'Installer Clementplane sur Android', audiences: ['trainer', 'organization'], topic: 'Android', guideId: 'installer-sur-mobile' },
  { id: 'rwJXonCok6g', title: 'Activer et paramétrer sa facturation', audiences: ['trainer'], topic: 'Facturation', pilot: true },
];

export const pages = [
  { path: '/', key: 'home', title: 'Logiciel pour formateurs indépendants | Clementplane', description: 'Organisez vos missions, partagez vos disponibilités et centralisez vos documents. Un logiciel créé par un professionnel de la formation, pour les formateurs et leurs OF.' },
  { path: '/formateurs-independants', key: 'trainers', title: 'Planning et suivi d’activité du formateur indépendant | Clementplane', description: 'Depuis votre téléphone : missions, disponibilités, documents, CA réalisé et frais. Découvrez Clementplane pour les formateurs indépendants, sur mobile et ordinateur.' },
  { path: '/organismes-de-formation', key: 'organizations', title: 'Gérez votre réseau de formateurs et vos missions | Clementplane', description: 'Trouvez les profils adaptés dans votre réseau privé, consultez leurs disponibilités et suivez vos propositions, affectations et documents partagés.' },
  { path: '/tutoriels', key: 'tutorials', title: 'Tutoriels Clementplane pour les formateurs et les OF', description: 'Apprenez à partager vos disponibilités, gérer vos missions, préparer vos documents et installer Clementplane sur mobile avec nos guides pas à pas.' },
  { path: '/tarifs', key: 'access', title: 'Tarifs Clementplane — accès offert pendant le lancement', description: 'L’accès à Clementplane est actuellement offert pendant le lancement. La facturation est offerte en phase pilote. Les futures offres restent à définir.' },
  { path: '/formateurs-partenaires', key: 'partners', title: 'Formateurs partenaires — contribuez à Clementplane', description: 'Partagez vos usages et contribuez aux prochaines évolutions de Clementplane avec Vincent. Programme volontaire pour les formateurs indépendants : présentez votre candidature.' },
  { path: '/nouveautes', key: 'news', title: 'Les nouveautés de Clementplane : agenda, documents, activité', description: 'Retrouvez les évolutions de Clementplane, les fonctionnalités disponibles et les modules en accès pilote pour les formateurs et les organismes de formation.' },
  { path: '/a-propos', key: 'about', title: 'À propos de Clementplane — un outil issu du terrain', description: 'Découvrez Clementplane, conçu par Vincent Macor à partir du quotidien d’un organisme de formation et de ses collaborations avec les formateurs indépendants.' },
  { path: '/contact', key: 'contact', title: 'Contacter Clementplane — une question sur votre espace ?', description: 'Une question sur Clementplane, votre compte ou ses fonctionnalités ? Contactez l’équipe depuis le formulaire ou par e-mail à contact@clementplane.fr.' },
  ...guides.map(guide => ({ path: `/tutoriels/${guide.id}`, key: 'guide', guide, title: `${guide.title} | Clementplane`, description: guide.introduction })),
];

export function getSitePage(pathname) {
  const path = pathname === '/' ? '/' : pathname.replace(/\/$/, '');
  return pages.find(page => page.path === path);
}

export function structuredData(page) {
  const graph = [
    { '@type': 'Organization', '@id': `${SITE_ORIGIN}/#organisation`, name: 'Clementplane', url: SITE_ORIGIN, logo: `${SITE_ORIGIN}/brand/clementplane-logo.svg`, email: 'contact@clementplane.fr', parentOrganization: { '@type': 'Organization', name: 'Alter Prévention' } },
    { '@type': 'WebSite', '@id': `${SITE_ORIGIN}/#site`, name: 'Clementplane', url: SITE_ORIGIN, inLanguage: 'fr-FR', publisher: { '@id': `${SITE_ORIGIN}/#organisation` } },
    { '@type': page.key === 'guide' ? 'TechArticle' : 'WebPage', '@id': `${SITE_ORIGIN}${page.path}#page`, url: `${SITE_ORIGIN}${page.path}`, name: page.title, description: page.description, inLanguage: 'fr-FR', isPartOf: { '@id': `${SITE_ORIGIN}/#site` }, publisher: { '@id': `${SITE_ORIGIN}/#organisation` }, ...(page.key === 'guide' ? { headline: page.guide.title, dateModified: CONTENT_DATE, author: { '@id': `${SITE_ORIGIN}/#organisation` } } : {}) },
  ];
  if (page.path !== '/') graph.push({ '@type': 'BreadcrumbList', itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Accueil', item: SITE_ORIGIN },
    ...(page.key === 'guide' ? [{ '@type': 'ListItem', position: 2, name: 'Tutoriels', item: `${SITE_ORIGIN}/tutoriels` }] : []),
    { '@type': 'ListItem', position: page.key === 'guide' ? 3 : 2, name: page.guide?.title || page.title.split(' | ')[0], item: `${SITE_ORIGIN}${page.path}` },
  ] });
  return { '@context': 'https://schema.org', '@graph': graph };
}
