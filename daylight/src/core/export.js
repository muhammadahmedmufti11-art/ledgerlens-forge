// Open Payments General Payments lines in CMS field names, ready to map into the submission
// template. Only lines that are reportable are included unless all=true.
export const CMS_COLUMNS = [
  'Record_ID',
  'Program_Year',
  'Covered_Recipient_Type',
  'Covered_Recipient_NPI',
  'Covered_Recipient_First_Name',
  'Covered_Recipient_Last_Name',
  'Covered_Recipient_Specialty_1',
  'Covered_Recipient_License_State_code1',
  'Recipient_City',
  'Recipient_State',
  'Total_Amount_of_Payment_USDollars',
  'Date_of_Payment',
  'Number_of_Payments_Included_in_Total_Amount',
  'Form_of_Payment_or_Transfer_of_Value',
  'Nature_of_Payment_or_Transfer_of_Value',
  'City_of_Travel',
  'State_of_Travel',
  'Country_of_Travel',
  'Physician_Ownership_Indicator',
  'Third_Party_Payment_Recipient_Indicator',
  'Charity_Indicator',
  'Contextual_Information',
];

function esc(v) {
  const s = v == null ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * @param {Array} records ledger records with hcp snapshot: {id,npi,date,amount,nature,form,reportable,hcp:{...},travel,context}
 */
export function toOpenPaymentsRows(records, { all = false } = {}) {
  return (records || [])
    .filter((r) => all || r.reportable)
    .map((r) => {
      const h = r.hcp || {};
      const travel = r.natureKey === 'travel' ? r.travel || {} : {};
      return {
        Record_ID: r.id,
        Program_Year: String(r.date || '').slice(0, 4),
        Covered_Recipient_Type: h.coveredType === 'Physician' ? 'Covered Recipient Physician' : h.coveredType ? 'Covered Recipient Non-Physician Practitioner' : '',
        Covered_Recipient_NPI: r.npi,
        Covered_Recipient_First_Name: h.firstName || '',
        Covered_Recipient_Last_Name: h.lastName || '',
        Covered_Recipient_Specialty_1: h.specialty || '',
        Covered_Recipient_License_State_code1: (h.licenseStates || [])[0] || '',
        Recipient_City: h.practiceCity || '',
        Recipient_State: h.practiceState || '',
        Total_Amount_of_Payment_USDollars: Number(r.amount).toFixed(2),
        Date_of_Payment: toUsDate(r.date),
        Number_of_Payments_Included_in_Total_Amount: '1',
        Form_of_Payment_or_Transfer_of_Value: r.form || 'Cash or cash equivalent',
        Nature_of_Payment_or_Transfer_of_Value: r.nature || '',
        City_of_Travel: travel.city || '',
        State_of_Travel: travel.state || '',
        Country_of_Travel: travel.city ? 'United States' : '',
        Physician_Ownership_Indicator: 'No',
        Third_Party_Payment_Recipient_Indicator: 'No Third Party Payment',
        Charity_Indicator: r.natureKey === 'charitable' ? 'Yes' : 'No',
        Contextual_Information: (r.context || '').slice(0, 500),
      };
    });
}

export function toCsv(rows) {
  return [CMS_COLUMNS.join(','), ...rows.map((r) => CMS_COLUMNS.map((c) => esc(r[c])).join(','))].join('\n');
}

function toUsDate(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[2]}/${m[3]}/${m[1]}` : '';
}
