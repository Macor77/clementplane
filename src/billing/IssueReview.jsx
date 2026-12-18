export default function IssueReview({panel,client,printedName,endpoint,issues,stale,owner,busy,onFix,onCheck,onConfirm,onClose}) {
  return <section className="bill-review" aria-label="Vérification avant émission" ref={panel} tabIndex={-1}>
    <h3>{stale?'La facture a été modifiée':issues.length?'À compléter avant l’émission':'Les mentions contrôlées sont renseignées'}</h3>
    {stale?<button type="button" disabled={busy} onClick={onCheck}>Vérifier à nouveau</button>:issues.length?
      <><p>Tu peux enregistrer ce brouillon et le reprendre plus tard.</p><ul>{issues.map((item,i)=><li key={i}>
        <div><small>{item.where}</small><strong>{item.title}</strong></div>
        {item.party==='issuer'&&!owner?<span>À compléter par le propriétaire de l’entreprise</span>:
          <button type="button" disabled={busy} aria-label={'Corriger · '+item.where+' · '+item.title} onClick={()=>onFix(item)}>Corriger</button>}
      </li>)}</ul></>:
      <>{client&&<div className="bill-recipient-summary" aria-label="Destinataire de la facture" role="group">
          <strong>Client facturé · {client.legal_name}</strong>
          {client.siren&&<span>SIREN {client.siren}</span>}
          {printedName&&printedName!==client.legal_name&&<span>Nom sur la facture · {printedName}</span>}
          {endpoint&&<span>Adresse de réception · <strong>{endpoint}</strong></span>}
        </div>}
        <p>La confirmation attribue un numéro et fige cette pièce de test.</p>
        <div className="bill-tools"><button type="button" onClick={onClose}>Continuer l’édition</button>
        <button type="button" className="bill-primary" disabled={busy} onClick={onConfirm}>Confirmer l’émission fictive</button></div></>}
  </section>;
}
