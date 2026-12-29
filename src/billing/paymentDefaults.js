// The invoice can use a customer-specific or manually selected due date.
// Keep the wording independent of the number of days.
const suggestions = {
  days: 30,
  terms: 'Paiement par virement bancaire au plus tard à la date d’échéance indiquée sur la facture.',
  recovery_notice: 'En cas de retard, une indemnité forfaitaire de 40 € pour frais de recouvrement est due par facture.',
  penalty_notice: 'Dès le lendemain de l’échéance, des pénalités de retard sont dues sans rappel au taux annuel de trois fois le taux d’intérêt légal.',
  discount_notice: 'Aucun escompte pour paiement anticipé.',
};

export function missingPaymentFields(values) {
  return Object.fromEntries(Object.entries(suggestions).filter(([key]) =>
    String(values[key] ?? '').trim() === ''));
}

export function initialPaymentFields(row, settings) {
  const values = {
    days: row?.terms_days ?? '',
    terms: (settings ? row?.default_terms : row?.payment_terms) ?? '',
    recovery_notice: row?.recovery_notice ?? '',
    penalty_notice: row?.penalty_notice ?? '',
    discount_notice: row?.discount_notice ?? '',
  };
  // Only an issuer with no saved settings may start with suggestions.
  // Empty fields on customers inherit at invoice time, never on this form.
  return settings && row?.revision === 0 ? {...values, ...missingPaymentFields(values)} : values;
}
