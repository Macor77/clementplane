import { version } from '../../package.json';
const microsoftCalendarVisible = import.meta.env?.VITE_MICROSOFT_CALENDAR_ENABLED === 'true' && import.meta.env?.VITE_MICROSOFT_CALENDAR_PILOT !== 'true';

export const FORMPLANE_VERSION = 'V' + version;

export const discoverFeatures = [
  { title: 'Un Agenda pour ouvrir ta journée', kicker: 'Espace formateur', description: 'Passe du mois à la semaine ou à la liste. Retrouve tes propositions et tes bilans dans Missions, tes organismes dans Mes OF et tes pièces à renouveler dans Mon profil.', audiences: ['trainer'] },
  { title: 'Suivre les formations réalisées et à venir', kicker: 'Une mission, une session, un groupe', description: 'Le formateur confirme ses réalisations, renseigne les jours, heures et décomptes séparés des apprenants entièrement et partiellement formés et consulte ses statistiques sur mobile : CA réalisé, frais par catégorie, évolution et objectif personnel. Ses dépenses, kilomètres et difficultés restent privés ; l’OF commanditaire consulte uniquement le bilan partagé.', audiences: ['trainer', 'organization'] },
  {
    title: 'Un planning partagé, toujours à jour',
    kicker: 'Moins de messages, plus de visibilité',
    description: 'Le formateur met ses disponibilités à jour dans Clementplane. Les organismes partenaires peuvent consulter l’information actualisée directement dans la plateforme, sans redemander le planning par e-mail, SMS ou WhatsApp.',
    audiences: ['organization', 'trainer'],
  },
  {
    title: 'Trouver le bon formateur pour une mission',
    kicker: 'Disponibilité, distance, compétences…',
    description: 'L’organisme crée sa mission puis recherche les profils les plus pertinents selon les critères utiles : disponibilités, localisation, compétences et informations de son réseau.',
    audiences: ['organization'],
  },
  {
    title: 'Proposer une mission en quelques clics',
    kicker: 'Même si le formateur n’est pas inscrit',
    description: 'La proposition part directement depuis Clementplane. Le formateur reçoit un e-mail avec les informations utiles et peut accepter ou refuser. L’organisme est averti et suit les réponses depuis la mission.',
    audiences: ['organization'],
  },
  {
    title: 'Votre réseau reste votre réseau',
    kicker: 'Une liste privée pour chaque organisme',
    description: 'Les formateurs ajoutés ou importés dans votre espace constituent votre propre réseau de travail. Cette liste, vos notes et vos informations internes ne deviennent pas une base de données consultable par les autres organismes.',
    audiences: ['organization'],
  },
  {
    title: 'Votre profil professionnel, à jour au même endroit',
    kicker: 'Une seule fiche à maintenir',
    description: 'Vous tenez à jour vos informations de référence dans Clementplane. Les organismes avec lesquels vous travaillez peuvent ainsi consulter un profil fiable, sans que vous ayez à renvoyer vos informations à chacun.',
    audiences: ['trainer'],
  },
  {
    title: 'Les missions bloquent automatiquement les disponibilités',
    kicker: 'Pas de double saisie',
    description: 'Lorsqu’une mission est affectée à un formateur, Clementplane rend automatiquement la période concernée indisponible pour les autres organismes. L’OF connaît ainsi automatiquement et en temps réel la disponibilité du formateur, sans nouvelle saisie ni échange supplémentaire.',
    audiences: ['organization', 'trainer'],
  },
  {
    title: 'Un planning de missions sans agenda public',
    kicker: 'Partager la disponibilité, pas toute sa vie',
    description: 'Le formateur retrouve ses missions et ses indisponibilités dans Clementplane. Les organismes voient ce dont ils ont besoin pour travailler avec lui, sans accéder à un agenda personnel détaillé de type Google Agenda.',
    audiences: ['trainer'],
  },
  {
    title: 'Un suivi plus simple des affectations',
    kicker: 'Une mission, un historique clair',
    description: 'Propositions envoyées, réponses reçues et formateur finalement affecté restent regroupés autour de la mission. L’organisme sait plus facilement où il en est et limite les relances dispersées.',
    audiences: ['organization'],
  },
];

const mobileInstallTutorial = {
  id: 'mobile-install',
  title: 'Installer Clementplane sur mon téléphone',
  summary: 'Installer Clementplane manuellement si la proposition automatique d’installation ne s’affiche pas.',
  steps: [
    'Ouvrez d’abord https://app.clementplane.fr dans votre navigateur. Vérifiez cette adresse avant d’installer Clementplane pour recevoir les prochaines mises à jour.',
    'Sur Android avec Chrome : ouvrez Clementplane dans Chrome, appuyez sur le menu ⋮ en haut à droite, puis choisissez « Installer l’application » ou « Ajouter à l’écran d’accueil ». Confirmez ensuite l’installation.',
    'Sur iPhone ou iPad : ouvrez Clementplane dans Safari, appuyez sur le bouton Partager, choisissez « Sur l’écran d’accueil », puis appuyez sur « Ajouter ».',
    'Une fois installé, Clementplane apparaît sur votre écran d’accueil comme une application classique.',
    'Pour vos prochaines utilisations, ouvrez simplement Clementplane depuis cette icône plutôt que depuis votre navigateur.',
  ],
  tip: 'Si vous voyez « Ouvrir la version officielle », suivez ce lien avant d’installer. Si votre ancienne icône n’affiche pas les nouveautés, ouvrez https://app.clementplane.fr, reconnectez-vous avec votre compte habituel, puis remplacez l’ancienne installation. Vos missions enregistrées sur votre compte sont conservées.',
};

export const organizationTutorials = [
  { id: 'of-activity', title: 'Consulter le bilan déclaré par le formateur', summary: 'Retrouver les réalisations sans accéder aux données privées du formateur.', route: '/missions', routeLabel: 'Ouvrir mes missions', steps: ['Ouvrez la fiche de votre mission.', 'Consultez Bilans des formateurs : les données apparaissent après leur enregistrement par le formateur.', 'Consultez la réalisation du groupe, les durées réelles en jours et heures, les apprenants entièrement formés et les observations. Le volet Apprenants partiellement formés détaille séparément les personnes ayant suivi une partie de la formation. Le total des participants additionne les deux décomptes. Les champs vides restent Non renseigné. Les anciens groupes conservent leur détail.', 'Le bilan est en lecture seule. Un montant déclaré différent du tarif convenu ne vaut ni facture ni accord de votre organisme.'], tip: 'Les dépenses, kilomètres et difficultés ne sont jamais partagés avec l’OF. Les missions personnelles du formateur restent privées.' },
  mobileInstallTutorial,
  {
    id: 'of-network', title: 'Construire mon réseau privé de formateurs', summary: 'Ajouter, rechercher ou importer des formateurs tout en gardant une liste propre à mon organisme.', route: '/listing', routeLabel: 'Ouvrir mes formateurs',
    steps: ['Depuis « Formateurs », ajoutez un profil manuellement, recherchez un formateur existant ou utilisez l’import en masse.', 'Lorsque Clementplane trouve un profil correspondant, ajoutez-le à votre réseau plutôt que de créer une seconde fiche.', 'Les formateurs de votre réseau, vos notes et vos informations internes restent propres à votre organisme : les autres OF ne consultent pas cette liste.', 'Lorsqu’un formateur revendique son profil, ses informations personnelles de référence sont maintenues par lui et peuvent être utilisées par ses différents OF partenaires.'],
    tip: 'Clementplane distingue le profil partagé du formateur et la relation privée que chaque organisme entretient avec lui.',
  },
  {
    id: 'of-mission', title: 'Créer une mission et trouver les bons formateurs', summary: 'Passer du besoin de formation à une sélection pertinente grâce aux disponibilités, distances, compétences et autres critères.', route: '/missions', routeLabel: 'Ouvrir mes missions',
    steps: ['Créez la mission et renseignez sa date, son lieu, ses horaires et les informations utiles.', 'Utilisez la recherche pour identifier les formateurs les plus pertinents selon leur disponibilité, leur distance, leurs compétences et les données de votre réseau.', 'Sélectionnez un ou plusieurs profils puis envoyez les propositions directement depuis Clementplane.', 'Le formateur peut recevoir la proposition par e-mail et répondre même s’il n’utilise pas encore activement Clementplane.', 'Vous êtes averti de sa réponse et retrouvez l’état des sollicitations au même endroit, dans la mission.'],
    tip: 'L’objectif est d’éviter les recherches dans plusieurs fichiers puis les séries d’e-mails ou de SMS pour savoir qui est disponible.',
  },
  {
    id: 'of-assignment', title: 'Suivre les réponses et affecter la mission', summary: 'Voir qui a accepté ou refusé puis confirmer le formateur retenu sans perdre le fil.', route: '/missions', routeLabel: 'Suivre mes missions',
    steps: ['Ouvrez la mission pour retrouver les propositions envoyées et leur statut.', 'Comparez les réponses reçues sans devoir reconstituer l’historique depuis votre messagerie.', 'Affectez le formateur retenu lorsque votre choix est fait.', 'Une fois la mission affectée, Clementplane met automatiquement à jour l’indisponibilité du formateur pour cette période.'],
    tip: 'Les autres organismes n’ont pas accès au contenu de votre mission. Ils voient simplement que le formateur n’est plus disponible sur le créneau concerné.',
  },
  {
    id: 'of-availability', title: 'Consulter un planning formateur à jour', summary: 'Savoir quand un partenaire est disponible sans lui redemander son planning à chaque besoin.', route: '/listing', routeLabel: 'Voir mes formateurs',
    steps: ['Ouvrez la fiche d’un formateur de votre réseau.', 'Consultez ses disponibilités mises à jour dans Clementplane.', 'Utilisez cette information au moment de préparer une mission ou une proposition.', 'Lorsque le formateur actualise son planning, vous bénéficiez de la nouvelle information sans qu’un nouveau fichier ou message soit nécessaire.'],
    tip: 'Le partage par e-mail peut attirer votre attention sur une mise à jour, mais Clementplane reste la source à consulter pour disposer de l’état le plus récent.',
  },
  {
    id: 'of-privacy', title: 'Comprendre ce qui est partagé — et ce qui reste privé', summary: 'Distinguer votre réseau interne du profil que le formateur partage avec ses organismes partenaires.', route: '/listing', routeLabel: 'Voir mon réseau',
    steps: ['Votre liste de formateurs est propre à votre organisme : elle n’est pas publiée comme une base commune accessible à tous les OF.', 'Vos notes et informations internes restent liées à votre relation avec le formateur.', 'Un formateur revendiqué maintient en revanche son profil de référence : celui-ci peut être consulté par les organismes partenaires qui travaillent avec lui.', 'Les disponibilités permettent de savoir si le formateur peut être sollicité sans révéler le détail de son agenda personnel ou le contenu des missions confiées par d’autres organismes.'],
  },
];

export const trainerTutorials = [
  ...(import.meta.env?.VITE_DOSSIER_ENABLED === 'true' ? [{ id: 'trainer-dossier', title: 'Déposer et partager mes justificatifs', summary: 'Choisir les pièces accessibles à chaque destinataire.', route: '/formateur/dossier', routeLabel: 'Mon dossier professionnel', steps: ['Dans « Mon profil », ouvrez « Mes documents ». Au premier dépôt, lisez et acceptez l’annexe de traitement des données.', 'Choisissez un PDF ou une photo JPEG/PNG puis confirmez son intitulé et son échéance. Utilisez « Remplacer » pour conserver les accès existants et choisir qui prévenir.', 'Dans « Mes OF », ouvrez « Partager mes documents ». Le formulaire « Ajouter un partage de document » s’affiche directement. Choisissez un OF ou une adresse invitée. Vérifiez les pièces et la durée avant de confirmer.', 'Dans « Gérer mes partages de documents », vous pouvez modifier la durée ou révoquer un accès. Les copies déjà téléchargées restent chez leurs destinataires.'] }] : []),
  { id: 'trainer-activity', title: 'Compléter mes bilans et lire mes statistiques', summary: 'Distinguer le réalisé confirmé de mes missions à venir, sans compter deux fois un groupe.', route: '/formateur/statistiques', routeLabel: 'Ouvrir mes statistiques', steps: ['Ouvrez une mission personnelle ou une mission confirmée reçue d’un OF, puis Bilan de la mission. Les boutons « ? » affichent les explications ; fermez l’aide pour reprendre votre saisie.', 'Une mission correspond à une session et un groupe, même sur plusieurs jours. L’intitulé de formation est affiché sans modification possible dans le bilan.', 'Choisissez À renseigner, Réalisée, Partiellement réalisée ou Non réalisée. Renseignez les totaux réellement animés en jours et heures, ainsi que les apprenants entièrement formés. Ne comptez pas ici les présences partielles. Une demi-journée peut être saisie comme 0,5 jour. Aucune conversion automatique.', 'Comptez séparément les apprenants partiellement formés. Dépliez Apprenants partiellement formés si nécessaire : ajoutez une ligne par durée suivie, avec le nombre de personnes et les jours et heures connus. Ces durées ne s’ajoutent pas au temps animé du formateur.', 'Complétez le montant total déclaré HT/TTC et les observations partagées. Dans la section privée, ajoutez chaque dépense avec sa catégorie et son montant. Une catégorie peut se répéter ; Autres frais demande une précision. Le total est automatique. Les kilomètres totaux allers-retours et difficultés restent indépendants.', 'Enregistrez, même si le bilan est incomplet. Attendez Bilan enregistré. En cas d’erreur, gardez la page ouverte et réessayez : vos saisies restent présentes.', 'Dans Mes statistiques, choisissez la période puis Activité réalisée ou Activité à venir. Les apprenants entièrement formés, les apprenants partiellement formés et le total des participants sont distingués. Touchez le CA réalisé ou les frais pour voir les missions ou les catégories. Les filtres OF/formation sont repliés. La liste À compléter affiche la fin de session et les informations manquantes ; touchez une ligne pour ouvrir le bilan. Les boutons « ? » expliquent les calculs et l’objectif mensuel reste privé.'], tip: 'Les totaux simplifiés sont comptés une seule fois à la première date de référence (première réalisation pour un ancien bilan converti). Les anciens bilans détaillés conservent leur comptage historique. Un bilan personnel reste privé. Aucun message ni mise à jour d’agenda ne part à son enregistrement.' },
  ...(microsoftCalendarVisible ? [{id:'trainer-microsoft-calendar',title:'Retrouver mes missions dans Outlook',summary:'Connecter mon compte Outlook personnel ou Microsoft 365 depuis les paramètres.',route:'/formateur/parametres#microsoft-agenda',routeLabel:'Configurer Outlook',steps:['Dans les paramètres formateur, ouvrez Outlook / Microsoft 365 puis Connecter Microsoft.', 'Choisissez votre compte et autorisez Clementplane ; votre organisation peut demander un accord administrateur.', 'Retrouvez le calendrier distinct « Prénom Nom — Clementplane ». Attendez la dernière synchronisation réussie avant de vérifier vos missions.', 'Gardez les notes privées et la rémunération exclues, ou activez ces informations volontairement.', 'Modifiez les missions dans Clementplane. La synchronisation continue quand le navigateur est fermé.', 'Pour arrêter, choisissez Déconnecter Microsoft. Les copies restent dans Outlook ; reconnectez le même compte pour reprendre.'],tip:'Google et Microsoft peuvent être connectés simultanément. Aucun invité n’est ajouté. Les rendez-vous personnels ne sont pas lus ; les règles de partage avancées Microsoft peuvent permettre l’accès aux événements privés.'}] : []),
  { id: 'trainer-personal-mission', title: 'Ajouter mes propres interventions', summary: 'Utiliser mon agenda sans imposer Clementplane à mes clients.', route: '/formateur/missions/nouvelle', routeLabel: 'Ajouter une mission',
    steps: ['Depuis Mes missions, Mon planning ou l’accueil, choisissez Ajouter une mission.', 'Saisissez un intitulé et au moins une date. Les horaires, le client, le lieu, les notes et la rémunération HT sont facultatifs.', 'Vous pouvez reprendre un nom de Mes OF : cela ne partage pas la mission et n’envoie aucun message.', 'Enregistrez : la mission est confirmée et apparaît dans votre agenda. Une intervention courte bloque aussi toute la journée pour les OF.', 'Ouvrez la mission pour la modifier ou l’annuler. Une annulation conserve la trace et préserve vos autres engagements et disponibilités.'],
    tip: 'Les conflits sont signalés sans bloquer. Les données restent privées ; connexion nécessaire. Vous pouvez connecter Google Agenda depuis les paramètres ; la connexion Outlook dépend de sa disponibilité dans vos paramètres.' },
  mobileInstallTutorial,
  {
    id: 'trainer-profile', title: 'Garder un profil fiable pour mes OF partenaires', summary: 'Maintenir une seule fiche de référence plutôt que transmettre les mêmes informations à chaque organisme.', route: '/formateur/profil', routeLabel: 'Ouvrir mon profil',
    steps: ['Ouvrez « Mon profil » et vérifiez vos coordonnées, votre localisation, vos compétences et votre matériel.', 'Mettez à jour les informations qui ont changé.', 'Enregistrez vos modifications : votre profil revendiqué devient votre référence dans Clementplane.', 'Les organismes partenaires qui travaillent avec vous peuvent ainsi consulter une information cohérente et récente.'],
    tip: 'Votre profil professionnel peut être utilisé par vos organismes partenaires, mais Clementplane n’a pas vocation à exposer librement votre adresse précise ou votre agenda personnel.',
  },
  {
    id: 'trainer-availability', title: 'Mettre mon planning à jour une seule fois', summary: 'Informer mes OF partenaires en temps réel sans renvoyer constamment un planning par e-mail, SMS ou WhatsApp.', route: '/formateur/disponibilites', routeLabel: 'Gérer mes disponibilités',
    steps: ['Ouvrez « Mes disponibilités » et choisissez la période à mettre à jour.', 'Indiquez les jours où vous êtes disponible ou indisponible et ajoutez une note si nécessaire.', 'Enregistrez vos changements dès que votre situation évolue.', 'Les organismes partenaires peuvent ensuite consulter l’état actuel dans Clementplane sans vous redemander un fichier à jour.'],
    tip: 'Attendez le message de confirmation après chaque modification. Si la connexion est interrompue, utilisez « Réessayer le chargement » pour vérifier le résultat. Si votre session a expiré, choisissez « Se reconnecter ». Vos disponibilités ne sont pas enregistrées hors connexion.',
  },
  {
    id: 'trainer-automatic', title: 'Comprendre les indisponibilités automatiques', summary: 'Une mission affectée bloque automatiquement le créneau pour les autres organismes.', route: '/formateur/missions', routeLabel: 'Voir mes missions',
    steps: ['Lorsqu’un organisme vous affecte officiellement à une mission, celle-ci apparaît dans votre suivi de missions.', 'La période concernée est automatiquement considérée comme indisponible dans votre planning.', 'Les autres organismes voient donc que vous n’êtes pas disponible, sans connaître le détail de la mission ni l’organisme qui vous l’a confiée.', 'Vous n’avez pas besoin de reporter manuellement cette indisponibilité une seconde fois.'],
    tip: 'Vous partagez votre disponibilité utile au travail, pas un agenda public avec le détail de vos activités.',
  },
  {
    id: 'trainer-organizations', title: 'Gérer mes organismes partenaires', summary: 'Centraliser mes contacts OF, voir lesquels utilisent Clementplane et les inviter à rejoindre la plateforme.', route: '/formateur/mes-of', routeLabel: 'Ouvrir Mes OF',
    steps: ['Ouvrez « Mes OF » pour retrouver les organismes avec lesquels vous travaillez.', 'Ajoutez ou mettez à jour un organisme partenaire et vérifiez s’il utilise déjà Clementplane.', 'S’il n’est pas encore inscrit, utilisez « Inviter sur Clementplane » : une nouvelle invitation ne peut pas être renvoyée avant 7 jours complets.', 'Lorsqu’un OF rejoint Clementplane, il peut consulter votre fiche et vous ajouter à son réseau afin d’accéder directement à vos disponibilités à jour.'],
    tip: 'Plus vos organismes partenaires utilisent Clementplane, moins vous avez besoin de leur renvoyer votre planning à chaque modification.',
  },
  {
    id: 'trainer-share', title: 'Partager mes disponibilités', summary: 'Envoyer son planning par e-mail depuis Clementplane, préparer une publication ou télécharger un PDF personnalisé.', route: '/formateur/partage-disponibilites', routeLabel: 'Partager mes disponibilités',
    steps: ['Cochez les mois à partager puis ouvrez « Choisir mes OF » pour sélectionner les destinataires.', 'Ajoutez un commentaire si vous le souhaitez puis cliquez sur « Partager mes disponibilités ».', 'Vérifiez le récapitulatif et cliquez sur « Confirmer l’envoi ». Chaque OF reçoit un e-mail individuel. Un délai de 20 jours complets s’applique avant un nouvel envoi au même contact.', 'Pour un autre mode de partage, ouvrez « Partager sur les réseaux sociaux » ou « Télécharger un PDF personnalisé ». Ces deux options sont indépendantes de l’envoi par e-mail.'],
    tip: 'Le plus simple reste d’inviter l’organisme à utiliser Clementplane : il pourra alors consulter directement vos disponibilités à jour sans nouvel envoi.',
  },
  {
    id: 'trainer-proposals', title: 'Répondre simplement à une proposition de mission', summary: 'Recevoir les informations utiles et accepter ou refuser sans multiplier les échanges.', route: '/formateur/propositions', routeLabel: 'Voir mes propositions',
    steps: ['Consultez la proposition reçue et les informations de la mission.', 'Acceptez ou refusez selon votre disponibilité et votre intérêt.', 'Votre réponse est enregistrée dans Clementplane et l’organisme est informé.', 'Si l’organisme vous retient ensuite, la mission confirmée rejoint votre suivi et votre planning se met à jour automatiquement.'],
  },
  {
    id: 'trainer-missions', title: 'Retrouver mon planning de missions', summary: 'Centraliser mes interventions professionnelles sans partager le détail de mon agenda personnel.', route: '/formateur/missions', routeLabel: 'Voir mes missions',
    steps: ['Ouvrez « Mes missions » pour retrouver les interventions qui vous concernent.', 'Sélectionnez une mission pour consulter ses informations utiles.', 'Utilisez ce suivi comme vue professionnelle de vos engagements Clementplane.', 'Vos organismes partenaires n’accèdent pas pour autant à la totalité de ce planning : ils voient principalement les informations nécessaires à leur collaboration avec vous et votre disponibilité.'],
  },
];

export const faqItems = [
  ...(import.meta.env?.VITE_DOSSIER_ENABLED === 'true' ? [
    { question: 'Où retrouver les documents qu’un formateur partage avec mon organisme ?', answer: 'Ouvrez sa fiche depuis le courriel de partage ou depuis Formateurs, puis cliquez sur « Documents partagés ». L’onglet « Dossiers reçus » en haut de la page Formateurs regroupe les partages de tous les formateurs pour votre organisme. Les invitations adressées directement à une boîte e-mail s’ouvrent avec le lien et le code reçus sur cette boîte.', audiences: ['organization'], category: 'Dossier professionnel' },
    { question: 'Un organisme peut-il déposer ou remplacer mes justificatifs ?', answer: 'Seul le formateur dépose, modifie, remplace et supprime les pièces de son dossier. Les OF habilités consultent et téléchargent uniquement les versions courantes qu’il a choisi de leur partager.', audiences: ['trainer','organization'], category: 'Dossier professionnel' },
    { question: 'Que devient un justificatif quand je retire le partage ?', answer: 'Les prochaines demandes de consultation et de téléchargement sont bloquées. Les copies déjà enregistrées par les destinataires restent chez eux. Les futures pièces que vous déposez restent privées.', audiences: ['trainer','organization'], category: 'Dossier professionnel' },
  ] : []),
  { question: 'Où retrouver les explications du bilan de mission ?', answer: 'Touchez le bouton « ? » près du titre de la rubrique ou du kilométrage. L’aide conserve les explications et les exemples. Sur mobile, elle s’ouvre en bas de l’écran. Fermez-la pour reprendre votre saisie, qui reste présente. Les mentions Privé et Visible par l’OF restent affichées dans le bilan.', audiences: ['trainer'], category: 'Bilans' },
  { question: 'Une mission passée est-elle automatiquement comptée comme réalisée ?', answer: 'Non. Le formateur doit confirmer Réalisée ou Partiellement réalisée pour que les totaux saisis comptent. Les dates passées sans confirmation restent À compléter. Vous pouvez enregistrer un bilan incomplet puis le corriger.', audiences: ['trainer', 'organization'], category: 'Bilans' },
  { question: 'Comment renseigner les apprenants partiellement formés ?', answer: 'Renseignez-les uniquement dans le volet replié Apprenants partiellement formés. Le champ Apprenants entièrement formés les exclut ; indiquez 0 si personne n’a suivi toute la formation. Ajoutez autant de lignes que nécessaire : nombre de personnes et durée suivie par personne en jours et/ou heures. Au moins une durée est nécessaire. Par exemple, une personne pendant 1 heure et trois personnes pendant 3 heures représentent quatre apprenants partiellement formés. Le total des participants les additionne aux apprenants entièrement formés, une seule fois. Enregistrez avec le bilan. Ces durées ne sont pas additionnées au temps animé par le formateur.', audiences: ['trainer', 'organization'], category: 'Bilans' },
  { question: 'Que représentent mon chiffre d’affaires et mes frais dans Mes statistiques ?', answer: 'Le CA additionne les montants déclarés des formations réalisées, avec HT et TTC séparés ; il ne mesure pas les paiements reçus. Touchez le total des frais pour voir les catégories puis les dépenses. Les frais restent privés et sont rattachés à la date d’activité ou première référence de la mission. Les montants manquants sont signalés. L’objectif mensuel porte sur toutes vos missions du mois, indépendamment des filtres.', audiences: ['trainer'], category: 'Statistiques' },
  { question: 'Comment sont comptés les apprenants sur plusieurs jours ?', answer: 'Une mission représente une session et un groupe. Dix apprenants sur deux jours comptent dix participations. Les totaux réels des bilans simplifiés sont affectés à une seule date de référence, même si la session traverse deux années. Les anciens groupes restent distincts. Les personnes ne sont pas dédupliquées entre missions.', audiences: ['trainer', 'organization'], category: 'Statistiques' },
  { question: 'Qui voit mes dépenses et mes difficultés ?', answer: 'Vous uniquement. Pour une mission confiée via Clementplane, l’OF commanditaire consulte les réalisations, durées, effectifs, montant déclaré HT/TTC et observations partagées après enregistrement. Pour une mission personnelle, tout reste privé. Aucun bilan n’est transmis aux agendas.', audiences: ['trainer', 'organization'], category: 'Confidentialité' },
  ...(microsoftCalendarVisible ? [{question:'Puis-je utiliser Outlook et Google Agenda en même temps ?',answer:'Oui, les deux connexions sont indépendantes dans vos paramètres formateur. Outlook personnel et Microsoft 365 professionnel sont proposés sous réserve des politiques Microsoft. Chaque fournisseur reçoit un calendrier distinct ; déconnecter Microsoft n’arrête pas Google. Les copies restent dans le calendrier déconnecté sans nouvelles mises à jour.',audiences:['trainer'],category:'Agenda'}] : []),
  { question: 'Comment ouvrir plusieurs fiches dans des onglets différents ?', answer: 'Dans votre navigateur, faites un clic droit sur un lien de mission ou de formateur puis choisissez « Ouvrir dans un nouvel onglet ». Vous pouvez aussi utiliser Ctrl + clic (Cmd + clic sur Mac) ou la molette. Dans le planning, le clic simple sur une mission conserve le récapitulatif de la journée ; le clic droit permet d’ouvrir directement sa fiche. Chaque onglet conserve les droits de votre compte.', audiences: ['organization', 'trainer'], category: 'Navigation' },
  { question: 'Puis-je confirmer moi-même un accord après modification d’une mission ?', answer: 'Oui. Dans la fiche mission, cliquez sur « Confirmer l’accord du formateur » pour la réponse en attente. Indiquez comment vous avez reçu son accord et confirmez qu’il porte sur les nouvelles conditions. Cela fonctionne même si un e-mail a déjà été envoyé. L’affectation est conservée et l’historique précise que l’OF a enregistré cet accord. Prévenir le formateur ne suffit pas : son accord doit avoir été obtenu.', audiences: ['organization'], category: 'Missions' },
  { question: 'Partager mon agenda principal partage-t-il aussi Clementplane ?', answer: 'Non. Le calendrier « Prénom Nom — Clementplane » a ses propres réglages de partage Google. Pour communiquer uniquement vos créneaux occupés, choisissez un partage en disponibilités seules. Les droits de modification ou de gestion peuvent donner accès aux détails des événements privés.', audiences: ['trainer'], category: 'Agenda' },
  { question: 'Que se passe-t-il si je déconnecte Google ?', answer: 'La synchronisation s’arrête. Le calendrier et les événements déjà copiés restent dans Google mais ne sont plus actualisés. Reconnectez le même compte pour reprendre ; supprimez vous-même les copies dans Google si vous ne souhaitez plus les conserver.', audiences: ['trainer'], category: 'Agenda' },
  { question: 'Mes missions peuvent-elles apparaître dans Google Agenda ?', answer: 'Oui. Dans les paramètres de votre espace formateur, ouvrez Google Agenda, puis Connecter Google. Choisissez votre compte et autorisez la connexion. Clementplane crée un calendrier séparé « Prénom Nom — Clementplane ». Attendez la dernière synchronisation réussie, puis ouvrez le calendrier. Les modifications se font dans Clementplane. La rémunération et les notes privées sont exclues par défaut. Sur mobile, terminez la connexion dans le même navigateur.', audiences: ['trainer'], category: 'Agenda' },
  { question: 'Puis-je utiliser Clementplane si mes clients ne sont pas inscrits ?', answer: 'Oui. Ajoutez une mission personnelle avec un intitulé et une ou plusieurs dates. Elle est confirmée sans validation d’un OF et rejoint votre agenda. Aucun client n’est invité ou averti automatiquement.', audiences: ['trainer'], category: 'Missions' },
  { question: 'Que voient mes OF de mes missions personnelles ?', answer: 'Seulement une indisponibilité neutre à la journée, même pour une intervention courte. Le titre, le client, le tarif, les notes et les horaires restent privés. Modifier ou annuler une mission conserve vos autres engagements et vos disponibilités manuelles.', audiences: ['trainer', 'organization'], category: 'Confidentialité' },
  { question: 'Ma liste de formateurs est-elle visible par les autres organismes ?', answer: 'Non. Le réseau que vous construisez ou importez dans Clementplane est propre à votre organisme. Les autres OF ne peuvent pas parcourir votre liste, vos notes ni vos informations internes comme s’il s’agissait d’une base de données commune.', audiences: ['organization'], category: 'Confidentialité' },
  { question: 'Le profil d’un formateur peut-il être consulté par plusieurs organismes ?', answer: 'Oui, lorsqu’un formateur travaille avec plusieurs organismes partenaires, son profil de référence peut être utilisé dans ces différentes relations. Cela évite qu’il existe plusieurs versions contradictoires de ses informations. En revanche, les données privées propres à chaque organisme restent séparées.', audiences: ['organization', 'trainer'], category: 'Confidentialité' },
  { question: 'Les organismes voient-ils le détail de toutes les missions d’un formateur ?', answer: 'Non. Clementplane permet de partager l’information utile de disponibilité sans transformer le planning du formateur en agenda public. Lorsqu’un créneau est occupé, un autre organisme doit surtout savoir que le formateur n’est pas disponible, pas nécessairement pourquoi ni pour qui.', audiences: ['organization', 'trainer'], category: 'Confidentialité' },
  { question: 'Que se passe-t-il lorsqu’une mission est affectée à un formateur ?', answer: 'La mission rejoint le suivi du formateur et le créneau concerné devient automatiquement indisponible. Le formateur n’a pas besoin de saisir une seconde fois son indisponibilité pour empêcher d’autres sollicitations sur la même période.', audiences: ['organization', 'trainer'], category: 'Planning' },
  { question: 'Dois-je encore demander le planning d’un formateur par e-mail ?', answer: 'L’objectif est justement de ne plus avoir à le faire systématiquement. Si le formateur tient ses disponibilités à jour, son organisme partenaire peut consulter la dernière information directement dans Clementplane. Les e-mails de partage servent surtout à signaler qu’un planning a été actualisé.', audiences: ['organization'], category: 'Disponibilités' },
  { question: 'Pourquoi maintenir mes disponibilités à jour dans Clementplane ?', answer: 'Parce qu’une seule mise à jour peut ensuite servir à vos différents organismes partenaires. Vous limitez les fichiers, captures d’écran et messages envoyés individuellement, tout en gardant la maîtrise de votre disponibilité professionnelle.', audiences: ['trainer'], category: 'Disponibilités' },
  { question: 'Comment Clementplane aide-t-il à trouver un formateur pour une mission ?', answer: 'L’organisme crée d’abord la mission puis peut rechercher les profils pertinents en tenant compte notamment des disponibilités, de la distance, des compétences et des informations de son propre réseau. Il peut ensuite envoyer les propositions directement depuis Clementplane.', audiences: ['organization'], category: 'Missions' },
  { question: 'Un formateur doit-il être inscrit pour recevoir une proposition ?', answer: 'Non. Clementplane permet à l’organisme d’envoyer une proposition à un formateur même si celui-ci n’utilise pas encore activement la plateforme. Il reçoit les informations par e-mail et peut répondre à la sollicitation.', audiences: ['organization'], category: 'Missions' },
  { question: 'Une proposition de mission confirme-t-elle la mission ?', answer: 'Non. Une proposition permet d’abord au formateur d’indiquer s’il accepte ou refuse la sollicitation. L’organisme suit les réponses puis affecte officiellement le formateur retenu.', audiences: ['organization', 'trainer'], category: 'Missions' },
  { question: 'Pourquoi ne puis-je pas renvoyer mes disponibilités immédiatement au même contact ?', answer: 'Clementplane applique un délai de 20 jours complets après un partage vers un même contact OF pour éviter les sollicitations répétées. Vos disponibilités peuvent néanmoins être mises à jour à tout moment et restent consultables dans Clementplane.', audiences: ['trainer'], category: 'Disponibilités' },
  { question: 'Puis-je avoir à la fois un espace OF et un espace Formateur ?', answer: 'Oui. Lorsqu’un même compte possède les deux rôles, Clementplane propose un choix d’espace et permet ensuite de passer de l’un à l’autre.', audiences: ['organization', 'trainer'], category: 'Compte' },
  { question: "Comment Clementplane s'assure-t-il que la plateforme reste fiable ?", answer: "Clementplane dispose de contrôles automatisés qui vérifient régulièrement ses principales fonctionnalités, certaines règles de sécurité et ses dépendances techniques. Ces contrôles sont également exécutés lors des mises à jour de la plateforme afin de détecter d'éventuelles régressions avant leur mise en ligne.", audiences: ['organization', 'trainer'], category: 'Fiabilité' },
  { question: 'Puis-je installer Clementplane sur mon téléphone ?', answer: 'Oui, depuis https://app.clementplane.fr. Sur une autre adresse, le bouton « Ouvrir la version officielle » vous conduit d’abord à cette adresse. Sur Android compatible, « Installer Clementplane » ouvre la fenêtre d’installation. Sur iPhone/iPad, l’aide indique : Safari, Partager, « Sur l’écran d’accueil », puis « Ajouter ». Si vous fermez l’invitation sans installer, elle peut être reproposée après 7 jours. Une connexion Internet reste nécessaire pour consulter et modifier les données métier.', audiences: ['organization', 'trainer'], category: 'Mobile' },
  { question: 'Pourquoi les nouveautés n’apparaissent-elles pas dans mon application installée ?', answer: 'Une ancienne installation peut être liée à une adresse de déploiement qui ne reçoit plus les nouvelles versions. Ouvrez https://app.clementplane.fr dans Chrome sur Android ou Safari sur iPhone, connectez-vous avec votre compte habituel et vérifiez les nouveautés. Si elles y apparaissent, remplacez l’ancienne installation par celle de cette adresse officielle. Vos missions enregistrées sur votre compte sont conservées. Une fois l’installation faite depuis l’adresse officielle, vous n’avez pas à la réinstaller à chaque évolution.', audiences: ['organization', 'trainer'], category: 'Mobile' },
  { question: 'Comment contacter Clementplane si je rencontre un problème ?', answer: 'Utilisez la rubrique « Contacter Clementplane » de cette page. Elle prépare un e-mail vers contact@clementplane.fr avec le contexte technique utile.', audiences: ['organization', 'trainer'], category: 'Support' },
];

export const publicRoadmap = {
  available: {
    status: 'Disponible',
    title: 'Le cœur de Clementplane',
    description: 'Bilans de réalisation et statistiques mobiles : CA réalisé, frais par catégorie, évolution, filtres et objectif personnel, ' + (microsoftCalendarVisible ? 'Connexion facultative Outlook / Microsoft 365 selon disponibilité du compte. ' : '') + 'Synchronisation facultative des missions vers Google Agenda, missions personnelles privées dans l’agenda du formateur, réseau privé de formateurs, recherche, import, missions OF, propositions, disponibilités, planning, partage, Mes OF, invitations partenaires, expérience mobile optimisée et installation de Clementplane sur l’écran d’accueil.',
  },
  future: [
    'Préparer une aide au BPF à partir des sessions, durées et participations confirmées, sans automatiser une déclaration.',
    'Enrichir la fiche formateur pour lui permettre de détailler davantage son profil : expériences, compétences, formations et autres informations professionnelles.',
    ...(import.meta.env?.VITE_DOSSIER_ENABLED === 'true' ? [] : ['Stocker les documents et données de référencement d’un formateur et permettre leur partage maîtrisé : CV, NDA, avis SIREN et autres justificatifs.']),
    'Ajouter une messagerie interne pour permettre aux organismes de formation et aux formateurs d’échanger directement dans Clementplane autour d’une session de formation.',
    'Permettre aux apprenants d’évaluer un formateur après une mission afin de construire progressivement un système de réputation interne à Clementplane.',
    'Une expérience encore plus fluide pour rechercher, proposer et affecter des missions.',
    'Des améliorations régulières issues des retours des organismes et des formateurs.',
  ],
};
