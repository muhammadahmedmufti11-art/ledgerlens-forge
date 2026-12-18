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
  'Recipient_Primary_Business_Street_Address_Line1',
  'Recipient_City',
  'Recipient_State',
  'Recipient_Zip_Code',
  'Recipient_Country',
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
  'Delay_in_Publication_Indicator',
  'Related_Product_Indicator',
  'Covered_or_Noncovered_Indicator_1',
  'Indicate_Drug_or_Biological_or_Device_or_Medical_Supply_1',
  'Product_Category_or_Therapeutic_Area_1',
  'Name_of_Drug_or_Biological_or_Device_or_Medical_Supply_1',
  'Associated_Drug_or_Biological_NDC_1',
];

const KIND = { drug: 'Drug', biologic: 'Biological', device: 'Device' };

/** The product a payment relates to: one the request names, from the policy's product list. */
export function productFor(text, products = []) {
  const t = String(text || '').toLowerCase();
  return products.find((p) => p.name && new RegExp(`\\b${p.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(t)) || null;
}

function esc(v) {
  const s = v == null ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * @param {Array} records ledger records with hcp snapshot: {id,npi,date,amount,nature,form,reportable,hcp:{...},travel,context}
 */
export function toOpenPaymentsRows(records, { all = false, products = [], productType = 'drug' } = {}) {
  return (records || [])
    .filter((r) => all || r.reportable)
    .map((r) => {
      const h = r.hcp || {};
      const travel = r.natureKey === 'travel' ? r.travel || {} : {};
      const prod = r.product || productFor(r.context, products);
      return {
        Record_ID: r.id,
        Program_Year: String(r.date || '').slice(0, 4),
        Covered_Recipient_Type: h.coveredType === 'Physician' ? 'Covered Recipient Physician' : h.coveredType ? 'Covered Recipient Non-Physician Practitioner' : '',
        Covered_Recipient_NPI: r.npi,
        Covered_Recipient_First_Name: h.firstName || '',
        Covered_Recipient_Last_Name: h.lastName || '',
        Covered_Recipient_Specialty_1: h.specialty || '',
        Covered_Recipient_License_State_code1: (h.licenseStates || [])[0] || '',
        Recipient_Primary_Business_Street_Address_Line1: h.practiceAddress || '',
        Recipient_City: h.practiceCity || '',
        Recipient_State: h.practiceState || '',
        Recipient_Zip_Code: h.practiceZip || '',
        Recipient_Country: 'United States',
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
        // Delay applies only to research or development payments, which are not in this file.
        Delay_in_Publication_Indicator: 'No',
        // Left blank when the request names no product, so the team fills it before submitting.
        Related_Product_Indicator: prod ? 'Yes' : '',
        Covered_or_Noncovered_Indicator_1: prod ? 'Covered' : '',
        Indicate_Drug_or_Biological_or_Device_or_Medical_Supply_1: prod ? KIND[productType] || 'Drug' : '',
        Product_Category_or_Therapeutic_Area_1: prod ? prod.area || '' : '',
        Name_of_Drug_or_Biological_or_Device_or_Medical_Supply_1: prod ? prod.name : '',
        Associated_Drug_or_Biological_NDC_1: prod ? prod.ndc || '' : '',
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
