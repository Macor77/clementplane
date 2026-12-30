import { useEffect, useRef, useState } from 'react';
import { APP_ORIGIN, partnerFaq } from './content';

const emptyForm = { firstName: '', lastName: '', email: '', phone: '', trainingTypes: '', organizationCount: '', tools: '', expectations: '', website: '' };

export function PartnerInvite() {
  return <section className="site-section site-container site-partner-invite" aria-labelledby="partner-invite-title">
    <div><p className="site-eyebrow">Formateurs partenaires · Participation facultative</p>
      <h2 id="partner-invite-title">Participez aux prochaines évolutions de Clementplane.</h2>
      <p>Utilisez l’outil dans votre quotidien, échangez directement avec Vincent, son créateur, et contribuez à définir les prochaines améliorations.</p>
      <p className="site-small">Vous pouvez aussi simplement utiliser Clementplane, sans rejoindre le programme.</p>
    </div>
    <a className="site-button site-button-secondary" href="/formateurs-partenaires">Devenir formateur partenaire <span aria-hidden="true">↗</span></a>
  </section>;
}

function PartnerApplication({ preview }) {
  const [form, setForm] = useState(emptyForm);
  const [status, setStatus] = useState({ state: 'idle', message: '' });
  const [ready, setReady] = useState(false);
  const startedAt = useRef(null), submitting = useRef(false);
  useEffect(() => { startedAt.current = Date.now(); setReady(true); }, []);
  function change(event) {
    if (submitting.current) return;
    setForm(current => ({ ...current, [event.target.name]: event.target.value }));
    setStatus({ state: 'idle', message: '' });
  }
  async function submit(event) {
    event.preventDefault();
    if (preview || !ready || submitting.current) return;
    if (!form.trainingTypes.trim() || !form.tools.trim() || form.organizationCount === '' || !Number.isInteger(Number(form.organizationCount)) || Number(form.organizationCount) < 0 || Number(form.organizationCount) > 9999) {
      setStatus({ state: 'error', message: 'Précisez vos types de formations, le nombre de vos OF clients et vos outils actuels (ou « aucun »).' });
      return;
    }
    submitting.current = true;
    setStatus({ state: 'submitting', message: '' });
    try {
      const { submitPublicContact } = await import('../services/publicContactService');
      const receipt = await submitPublicContact({
        firstName: form.firstName, lastName: form.lastName, email: form.email,
        profile: 'trainer', website: form.website, startedAt: startedAt.current,
        message: [
          'CANDIDATURE — FORMATEURS PARTENAIRES',
          `Types de formations : ${form.trainingTypes.trim()}`,
          `Nombre d’OF clients : ${Number(form.organizationCount)}`,
          `Outils actuellement utilisés : ${form.tools.trim()}`,
          ...(form.phone.trim() ? [`Téléphone (facultatif) : ${form.phone.trim()}`] : []),
          ...(form.expectations.trim() ? [`Attentes : ${form.expectations.trim()}`] : []),
          'Candidature volontaire. Aucune inscription WhatsApp ni activation de pilote demandée automatiquement.',
        ].join('\n\n'),
      });
      if (!receipt.requestId) throw new Error('No application receipt');
      setForm(emptyForm);
      startedAt.current = Date.now();
      setStatus({ state: 'success', message: 'Merci, votre candidature a bien été enregistrée. Vincent l’examinera et vous recontactera par e-mail. Vous pouvez déjà utiliser Clementplane sans attendre la sélection.' });
    } catch {
      setStatus({ state: 'error', message: 'Votre candidature n’a pas pu être confirmée. Votre saisie est conservée. Réessayez ou écrivez à contact@clementplane.fr.' });
    } finally { submitting.current = false; }
  }
  return <form className="site-contact-form" onSubmit={submit} aria-labelledby="partner-form-title">
    <h2 id="partner-form-title">Présentez-nous votre activité.</h2>
    <p className="site-small">Les champs marqués * sont obligatoires. Aucun compte n’est nécessaire pour candidater.</p>
    {preview && <p className="site-callout">Formulaire présenté pour la revue : l’envoi est désactivé dans cet aperçu.</p>}
    <div className="site-form-row">
      <label>Prénom *<input name="firstName" autoComplete="given-name" value={form.firstName} onChange={change} maxLength="100" required /></label>
      <label>Nom *<input name="lastName" autoComplete="family-name" value={form.lastName} onChange={change} maxLength="100" required /></label>
    </div>
    <label>E-mail *<input name="email" type="email" autoComplete="email" value={form.email} onChange={change} maxLength="254" required /></label>
    <label>Téléphone (facultatif)<input name="phone" type="tel" autoComplete="tel" value={form.phone} onChange={change} maxLength="40" /></label>
    <div className="site-form-field"><label htmlFor="partner-training-types">Types de formations animées *</label>
    <textarea id="partner-training-types" name="trainingTypes" rows="2" placeholder="Ex. : secourisme, incendie, bureautique, management…" value={form.trainingTypes} onChange={change} maxLength="700" required /></div>
    <label>Nombre d’organismes de formation clients *<input name="organizationCount" type="number" inputMode="numeric" min="0" max="9999" step="1" value={form.organizationCount} onChange={change} required /><span className="site-small">Un nombre suffit, sans citer vos clients. Indiquez 0 si vous démarrez.</span></label>
    <div className="site-form-field"><label htmlFor="partner-tools">Outils actuellement utilisés *</label>
    <textarea id="partner-tools" name="tools" rows="2" placeholder="Agenda, tableur, logiciel… ou aucun." value={form.tools} onChange={change} maxLength="1000" required /></div>
    <div className="site-form-field"><label htmlFor="partner-expectations">Ce que vous aimeriez simplifier (facultatif)</label>
    <textarea id="partner-expectations" name="expectations" rows="3" value={form.expectations} onChange={change} maxLength="1200" /></div>
    <label className="site-honeypot" aria-hidden="true">Site internet<input name="website" tabIndex="-1" autoComplete="off" value={form.website} onChange={change} /></label>
    <p className="site-small">Ces informations permettent à Vincent Macor, pour Clementplane / Alter Prévention, d’étudier votre candidature et de vous recontacter. Elles sont reçues dans le circuit de contact Clementplane et ne sont pas publiées. Pour vos droits : <a href="mailto:contact@clementplane.fr">contact@clementplane.fr</a>. <a href="https://www.clementplane.fr/confidentialite">En savoir plus sur vos données.</a></p>
    <p className="site-small">Candidater ne crée pas de compte, ne vous inscrit pas à WhatsApp et n’active aucune fonctionnalité pilote. N’ajoutez pas de mot de passe, de document ou d’information confidentielle.</p>
    <button className="site-button" type="submit" disabled={preview || !ready || status.state === 'submitting'}>{status.state === 'submitting' ? 'Envoi en cours…' : 'Envoyer ma candidature'}</button>
    <noscript><p>Le formulaire nécessite JavaScript. Vous pouvez candidater par e-mail à <a href="mailto:contact@clementplane.fr">contact@clementplane.fr</a>.</p></noscript>
    {status.message && <p className={`site-form-status site-form-${status.state}`} role={status.state === 'error' ? 'alert' : 'status'}>{status.message}</p>}
  </form>;
}

export default function PartnerProgram({ preview }) {
  return <>
    <section className="site-page-intro site-container">
      <p className="site-eyebrow">Formateurs partenaires</p>
      <h1>Votre quotidien nourrit<br /><em>les prochaines évolutions.</em></h1>
      <p className="site-lead">Vous intervenez pour plusieurs organismes ? Partagez votre expérience avec Vincent et contribuez aux prochaines évolutions de Clementplane.</p>
      <div className="site-actions"><a className="site-button site-button-secondary" href="#candidature">Présenter ma candidature <span aria-hidden="true">↓</span></a><a className="site-text-link" href={`${APP_ORIGIN}/inscription`}>Utiliser Clementplane dès maintenant <span aria-hidden="true">↗</span></a></div>
      <p className="site-hero-note">Un programme volontaire. Votre inscription à Clementplane reste indépendante.</p>
    </section>
    <section className="site-section site-soft"><div className="site-container">
      <div className="site-section-heading"><p className="site-eyebrow">Une première édition à préparer</p><h2>Des usages réels.<br />Des retours concrets.</h2><p>Nous souhaitons réunir une dizaine de formateurs aux profils variés pendant deux mois. Le démarrage reste à fixer : Vincent étudiera les candidatures et prendra contact avec les participants retenus.</p></div>
      <div className="site-three-grid">
        <article className="site-feature"><h3>Votre activité habituelle</h3><p>Utilisez Clementplane pour vos missions, vos disponibilités, vos documents et le suivi de votre activité. Le programme porte sur l’ensemble de votre expérience.</p></article>
        <article className="site-feature"><h3>Des échanges légers</h3><p>Signalez vos difficultés et proposez vos idées. Prévoyez un échange individuel d’environ 15 minutes par mois et des retours réguliers pendant les deux mois.</p></article>
        <article className="site-feature"><h3>Un contact direct</h3><p>Bénéficiez d’un accompagnement au démarrage, échangez avec Vincent et contribuez aux priorités. Vous pourrez essayer les nouveautés pilotes proposées si vous le souhaitez.</p></article>
      </div>
      <p className="site-callout">Clementplane est déjà utilisable. Seules certaines fonctionnalités, comme la facturation, sont en pilote. Vos suggestions éclairent les choix d’évolution ; leur développement n’est pas garanti.</p>
    </div></section>
    <section className="site-section site-container site-partner-channels"><div className="site-split">
      <div><p className="site-eyebrow">Un cadre simple</p><h2>Un canal adapté<br />à chaque échange.</h2><p>Un groupe WhatsApp privé est prévu pour les questions générales et les idées, avec une animation légère : une question concrète par semaine et un bilan mensuel.</p><p>L’adhésion sera facultative, sur invitation après sélection. Dans un groupe WhatsApp, votre numéro est visible des autres participants.</p></div>
      <div className="site-partner-contact"><span className="site-founder-initials" aria-hidden="true">VM</span><h3>Vincent Macor</h3><p>Créateur de Clementplane et dirigeant d’Alter Prévention.</p><p>Pour une question de compte, de facturation ou une information privée, privilégiez l’e-mail Clementplane. Un court appel pourra compléter l’échange lorsque c’est utile.</p><a className="site-text-link" href="mailto:contact@clementplane.fr">contact@clementplane.fr</a></div>
    </div></section>
    <section className="site-section site-soft"><div className="site-container site-contact-layout site-partner-application" id="candidature">
      <aside><p className="site-eyebrow">Votre candidature</p><h2>Faisons connaissance.</h2><p>Quelques informations suffisent pour comprendre votre activité et réunir des profils variés.</p><p>L’accès à Clementplane est actuellement offert pendant le lancement. La facturation est offerte en phase pilote, selon les conditions d’accès de ce pilote.</p><p>Le bilan des deux mois ne déclenchera aucun paiement automatique. Les futures offres restent à définir.</p><a className="site-text-link" href="/tarifs">Consulter les conditions d’accès</a></aside>
      <PartnerApplication preview={preview} />
    </div></section>
    <section className="site-section site-container"><div className="site-faq-layout"><div className="site-section-heading"><p className="site-eyebrow">Vos questions</p><h2>Choisir en toute clarté.</h2></div><div className="site-faq">{partnerFaq.map(([question, answer]) => <details key={question}><summary>{question}<span aria-hidden="true">+</span></summary><p>{answer}</p></details>)}</div></div></section>
  </>;
}
