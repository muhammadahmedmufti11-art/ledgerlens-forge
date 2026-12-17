// Built-in sample policy, used when no Confluence pages carry the policy label.
// It lets judges see the app work on a fresh site, and doubles as a template
// teams can paste into Confluence (see demo/confluence-pages/).

export const DEFAULT_POLICY_PAGES = [
  {
    id: 'builtin-expense-policy',
    title: 'Expense and Spend Policy (sample)',
    url: '',
    body: `
<h1>Purpose</h1>
<p>This policy explains what the company pays for, who approves spend and what evidence finance needs. It applies to all employees and contractors who spend company money.</p>
<h2>General principles</h2>
<p>Spend must have a clear business purpose, stated in the request. Employees should choose the most economical option that meets the business need. Requests must be submitted within 30 days of the expense date. Late requests need Finance Controller approval.</p>
<h2>Receipts and invoices</h2>
<p>An itemised receipt or vendor invoice must be attached for any expense over the receipt threshold in the approval matrix. Card statements alone are not accepted as receipts. Missing receipts require a signed missing-receipt declaration from the requester.</p>
<h2>Travel</h2>
<p>Economy class is required for flights under 6 hours. Premium economy is allowed for flights of 6 hours or more. Hotels should not exceed USD 250 per night in standard cities or USD 350 per night in high-cost cities (London, New York, San Francisco, Zurich). Taxis and ride-hailing are reimbursed for business travel only, not daily commuting.</p>
<h2>Meals and entertainment</h2>
<p>Client meals are reimbursed up to USD 120 per person including tax and tip. The names of attendees and the client company must be listed. Alcohol may not exceed 30% of the bill. Team meals need prior approval from the budget owner.</p>
<h2>Software and subscriptions</h2>
<p>New software subscriptions must be reviewed by IT Security before purchase, to check data handling and single sign-on support. Annual plans over USD 5,000 must go through Procurement and need a purchase order. Personal subscriptions are not reimbursed.</p>
<h2>Hardware and equipment</h2>
<p>Laptops and monitors are ordered through IT, not purchased personally. Home office equipment is reimbursed up to USD 500 per year per employee.</p>
<h2>Training and conferences</h2>
<p>Courses, certifications and conference tickets relevant to the employee's role are covered up to USD 2,000 per year. Requests must name the course and how it relates to the role.</p>
<h2>Gifts</h2>
<p>Gifts to clients or partners may not exceed USD 100 per recipient per year. Gifts to public officials are not allowed.</p>
<h2>Splitting purchases</h2>
<p>Splitting one purchase into several smaller requests to stay under an approval limit is not allowed. Related requests from the same person to the same vendor within 60 days are reviewed together.</p>
<h2>Duplicate claims</h2>
<p>Submitting the same expense twice, including on different systems or cards, is a policy breach. Finance checks for requests with the same vendor and amount.</p>
<h2>Escalation</h2>
<p>Any single request above USD 10,000 requires approval from the CFO. Any request above USD 50,000 must be approved by the CEO and CFO in writing.</p>
<h2>Exceptions</h2>
<p>Spend above a category cap needs a written exception approved by the Finance Controller before the purchase. Exceptions must state why the standard option does not work.</p>
`,
  },
  {
    id: 'builtin-approval-matrix',
    title: 'Approval Matrix (sample)',
    url: '',
    body: `
<h1>Approval matrix</h1>
<p>Line managers approve requests up to the limit in the second column. Above it, the named approver must sign off. The maximum is a hard cap that needs a written exception.</p>
<table><tbody>
<tr><th>Category</th><th>Line manager approves up to</th><th>Approver above that</th><th>Maximum</th><th>Receipt required over</th><th>Notes</th></tr>
<tr><td>Travel</td><td>USD 1,500</td><td>Department Head</td><td>USD 8,000</td><td>USD 25</td><td>Book through the travel portal where possible.</td></tr>
<tr><td>Meals</td><td>USD 300</td><td>Department Head</td><td>USD 1,500</td><td>USD 25</td><td>List attendees and client company.</td></tr>
<tr><td>Software</td><td>USD 1,000</td><td>IT Director</td><td>USD 25,000</td><td>USD 0</td><td>IT Security review required for new tools.</td></tr>
<tr><td>Hardware</td><td>USD 500</td><td>IT Director</td><td>USD 5,000</td><td>USD 0</td><td>Order through IT.</td></tr>
<tr><td>Training</td><td>USD 500</td><td>Department Head</td><td>USD 2,000</td><td>USD 0</td><td>Must relate to the role.</td></tr>
<tr><td>Office supplies</td><td>USD 200</td><td>Office Manager</td><td>USD 1,000</td><td>USD 25</td><td></td></tr>
<tr><td>Marketing</td><td>USD 2,000</td><td>Head of Marketing</td><td>USD 50,000</td><td>USD 0</td><td>Over USD 5,000 needs a purchase order.</td></tr>
<tr><td>Professional services</td><td>USD 2,500</td><td>Finance Controller</td><td>USD 100,000</td><td>USD 0</td><td>Signed contract or statement of work required.</td></tr>
<tr><td>Gifts</td><td>USD 100</td><td>Department Head</td><td>USD 100</td><td>USD 0</td><td>No gifts to public officials.</td></tr>
</tbody></table>
<h2>Exchange rates</h2>
<p>Requests in other currencies are converted to USD at these rates before checking limits. Finance updates them on the first working day of each month.</p>
<table><tbody>
<tr><th>Currency</th><th>Rate (1 unit in USD)</th></tr>
<tr><td>EUR</td><td>1.08</td></tr>
<tr><td>GBP</td><td>1.27</td></tr>
<tr><td>CAD</td><td>0.73</td></tr>
<tr><td>AUD</td><td>0.66</td></tr>
<tr><td>INR</td><td>0.012</td></tr>
<tr><td>PKR</td><td>0.0036</td></tr>
</tbody></table>
`,
  },
];
