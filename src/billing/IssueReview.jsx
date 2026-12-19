export default function IssueReview({panel,client,printedName,endpoint,issues,series,stale,owner,busy,onFix,onCheck,onConfirm,onClose}) {
  return <section className="bill-review" aria-label="Vérification avant émission" ref={panel} tabIndex={-1}>
    <h3>{stale?'La facture a été modifiée':issues.length?'À compléter avant l’émission':
      series?.problem?'Numérotation à vérifier':'Les mentions contrôlées sont renseignées'}</h3>
    {stale?<button type="button" disabled={busy} onClick={onCheck}>Vérifier à nouveau</button>:issues.length?
      <><p>Tu peux enregistrer ce brouillon et le reprendre plus tard.</p><ul>{issues.map((item,i)=><li key={i}>
        <div><small>{item.where}</small><strong>{item.title}</strong></div>
        {item.party==='issuer'&&!owner?<span>À compléter par le propriétaire de l’entreprise</span>:
          <button type="button" disabled={busy} aria-label={'Corriger · '+item.where+' · '+item.title} onClick={()=>onFix(item)}>Corriger</button>}
      </li>)}</ul></>:series?.problem?
      <><p role="alert">{series.problem}</p><p>Tu peux enregistrer ton brouillon et le reprendre plus tard.</p>
        <div className="bill-tools"><button type="button" onClick={onClose}>Continuer l’édition</button>
          <button type="button" disabled={busy} onClick={onCheck}>Vérifier à nouveau</button></div></>:
      <>{client&&<div className="bill-recipient-summary" aria-label="Destinataire de la facture" role="group">
          <strong>Client facturé · {client.legal_name}</strong>
          {client.siren&&<span>SIREN {client.siren}</span>}
          {printedName&&printedName!==client.legal_name&&<span>Nom sur la facture · {printedName}</span>}
          {endpoint&&<span>Adresse de réception · <strong>{endpoint}</strong></span>}
        </div>}
        <p className="bill-series-estimate">Prochain numéro prévu <strong>{series.next}</strong></p>
        <p>La confirmation fige la pièce et son numéro. Si une autre pièce est émise avant, tu obtiendras le numéro suivant.</p>
        <div className="bill-tools"><button type="button" onClick={onClose}>Continuer l’édition</button>
        <button type="button" className="bill-primary" disabled={busy} onClick={onConfirm}>Confirmer l’émission fictive</button></div></>}
  </section>;
}
