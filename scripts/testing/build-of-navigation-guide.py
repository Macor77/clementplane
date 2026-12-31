"""Build the OF navigation guide from browser captures of fictitious data."""
from pathlib import Path
from reportlab.pdfgen import canvas
from reportlab.lib.colors import HexColor
from reportlab.lib.utils import ImageReader

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'public/tutorials/pdf/Clementplane_Navigation_OF.pdf'
PAGES = [
    ('Votre nouvel Agenda', 'agenda', 'Après connexion à votre espace OF, le planning s’ouvre automatiquement.', 'Passez à Missions pour retrouver la liste et les actions. Créer une mission reste accessible en haut.'),
    ('Vos missions, dans l’Agenda', 'missions', 'Ouvrez Agenda, puis l’onglet Missions. Les filtres et les fiches conservent leur fonctionnement.', 'Les liens déjà envoyés et vos favoris continuent de fonctionner. Carte et Accueil ont été retirés du menu.'),
    ('Configuration : votre profil', 'profil', 'Mon profil regroupe votre identité, votre téléphone et votre adresse de connexion.', 'Cliquez sur Enregistrer pour confirmer les modifications. Les champs sont conservés entre les onglets Configuration.'),
    ('Configuration : votre organisme', 'organisme', 'Mon organisme affiche les informations de l’organisme sélectionné et votre rôle.', 'Cette vue est informative : elle ne modifie pas les droits ni les données de l’organisme.'),
    ('Configuration : vos paramètres', 'parametres', 'Paramètres regroupe les préférences, la session, les informations légales et les actions sur le compte.', 'Les confirmations et contrôles existants restent nécessaires pour les actions sensibles.'),
    ('Aide et ressources', 'aide', 'Retrouvez cette entrée en bas du menu, sur ordinateur ou dans le menu mobile.', 'Découvrir Clementplane regroupe les guides, la FAQ et les explications du fonctionnement.'),
    ('Nous contacter', 'contact', 'Ouvrez l’onglet Nous contacter, choisissez une catégorie et décrivez votre demande.', 'Le message part uniquement avec Envoyer ma demande. Changer d’onglet conserve votre brouillon.'),
]
c = canvas.Canvas(str(OUT), pagesize=(960, 720))
c.setTitle('Clementplane - Navigation de l’espace organisme de formation')
c.setAuthor('Clementplane')
for i, (title, name, intro, note) in enumerate(PAGES, 1):
    c.setFillColor(HexColor('#f5f7fb')); c.rect(0, 0, 960, 720, fill=1, stroke=0)
    c.setFillColor(HexColor('#10213e')); c.rect(0, 654, 960, 66, fill=1, stroke=0)
    c.setFillColor(HexColor('#ffffff')); c.setFont('Helvetica-Bold', 24); c.drawString(34, 677, title)
    c.setFillColor(HexColor('#334155')); c.setFont('Helvetica', 12); c.drawString(34, 629, intro)
    image = ImageReader(str(ROOT / f'public/tutorials/images/of-navigation/{name}-1440.png'))
    c.drawImage(image, 34, 76, width=892, height=535, preserveAspectRatio=True, anchor='c')
    c.setFont('Helvetica', 11); c.drawString(34, 51, note)
    c.setFillColor(HexColor('#64748b')); c.setFont('Helvetica', 9)
    c.drawString(34, 23, 'Clementplane V1.11.0 - Espace OF - Illustrations avec des données fictives - 30 décembre 2026')
    c.drawRightString(926, 23, f'{i} / {len(PAGES)}')
    c.showPage()
c.save()
print(OUT)
