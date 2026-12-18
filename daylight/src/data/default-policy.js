// The demo company's HCP interaction policy, as it is seeded into Confluence.
// Daylight reads the live Confluence page; this copy is only the fallback and the test fixture.
export const POLICY_TITLE = 'HCP Interactions and Transfers of Value Policy';

export const DEFAULT_POLICY_PAGES = [
  {
    id: 'default-hcp-policy',
    title: POLICY_TITLE,
    url: '',
    body: `
<h1>Purpose</h1>
<p>Northbridge Therapeutics works with health care professionals (HCPs) to improve patient care. Every transfer of value to an HCP must have a legitimate purpose, be at fair market value, be documented, and be reported under the federal Physician Payments Sunshine Act (CMS Open Payments) and any state law that applies. Products: prescription drugs. Product list: Cardivex (cardiology); Oncaril (oncology); Glucavant (endocrinology).</p>
<h2>Fair market value rate card</h2>
<p>Pay for consulting, advisory boards and speaking is set by the HCP's tier. Pay above the tier's hourly rate, or for more hours than the tier allows per engagement, needs Compliance approval with a written justification.</p>
<table><tbody>
<tr><th>Tier</th><th>Specialties</th><th>Hourly rate</th><th>Max hours per engagement</th></tr>
<tr><td>Tier 1: National expert</td><td>Department chair, national guideline author, principal investigator of a pivotal trial</td><td>$500</td><td>8</td></tr>
<tr><td>Tier 2: Specialist</td><td>Cardiology, Cardiovascular Disease, Oncology, Hematology, Neurology, Endocrinology, Rheumatology, Gastroenterology, Nephrology, Pulmonary Disease, Psychiatry, Dermatology</td><td>$350</td><td>8</td></tr>
<tr><td>Tier 3: Primary care</td><td>Family Medicine, Internal Medicine, Pediatrics, General Practice, Obstetrics &amp; Gynecology</td><td>$250</td><td>6</td></tr>
<tr><td>Tier 4: Advanced practice</td><td>Nurse Practitioner, Physician Assistant, Clinical Nurse Specialist, Nurse Midwife, Nurse Anesthetist</td><td>$150</td><td>6</td></tr>
</tbody></table>
<h2>Meals</h2>
<p>Meals must be modest, occasional and served with a scientific or educational presentation. Never for spouses or guests. The limit is per person, including tax and tip, with the total divided by everyone who ate.</p>
<table><tbody>
<tr><th>Setting</th><th>Max per person</th><th>Notes</th></tr>
<tr><td>In-office presentation</td><td>$30</td><td>Lunch or breakfast with an in-service</td></tr>
<tr><td>Speaker program</td><td>$125</td><td>Restaurant or hotel, with an approved slide deck</td></tr>
<tr><td>Advisory board</td><td>$150</td><td>Working meal during the meeting</td></tr>
<tr><td>Travel day</td><td>$100</td><td>Per day while travelling for a paid engagement</td></tr>
</tbody></table>
<h2>Alcohol and entertainment</h2>
<p>No alcohol at speaker programs or in-office presentations. Entertainment and recreation (sports, theatre, golf, spa) are never allowed.</p>
<h2>Gifts and promotional items</h2>
<p>Gifts are not allowed. Educational items for patients are allowed up to $100 per HCP per calendar year in total. This is the annual limit Northbridge declares under California Health and Safety Code 119402.</p>
<h2>Annual limit per HCP</h2>
<p>No HCP may receive more than $25,000 per calendar year in total from Northbridge, excluding research payments. Any single payment over $5,000 needs Compliance approval.</p>
<h2>State limits</h2>
<p>State override: NJ lunch limit $19, dinner limit $40. New Jersey sets its modest meal values each year; Compliance updates this line when the state publishes new figures. Daylight reads it from here.</p>
<h2>Documentation</h2>
<p>Consulting, advisory boards and speaking need a signed written agreement and a needs assessment before the engagement. Attach both to the request.</p>
`,
  },
];
