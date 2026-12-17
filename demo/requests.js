// Demo requests for the FIN project. scripts/seed-jira.js creates these on a real site;
// scripts/simulate.js and the tests run them against a mock Jira.
export const DEMO_REQUESTS = [
  {
    summary: 'Client lunch with Acme procurement',
    description: 'Amount: $86.40\nCategory: Meals\nVendor: Dishoom\nPurpose: quarterly business review lunch with Acme Corp procurement (Jane Ortiz, Ben Wu)\nDate: 2026-12-09',
    attachments: ['receipt-dishoom.jpg'],
    expect: 'ready',
  },
  {
    summary: 'Renew Figma organization plan',
    description: 'We need to renew Figma for the design team before it lapses.\nAmount: USD 4,200\nVendor: Figma Inc\nPurpose: 9 designers need shared libraries for the Q1 product launch',
    attachments: [],
    expect: 'escalate',
  },
  {
    summary: 'Uber rides',
    description: 'Uber to airport $64',
    attachments: [],
    expect: 'needs_info',
  },
  {
    summary: 'AWS re:Invent ticket',
    description: 'Category: Training\nAmount: $2,899\nVendor: Amazon Web Services\nPurpose: platform lead to attend re:Invent sessions on serverless cost control',
    attachments: ['reinvent-invoice.pdf'],
    expect: 'blocked',
  },
  {
    summary: 'Brand agency retainer, Q1',
    description: 'Category: Professional services\nAmount: USD 18,000\nVendor: Northwind Studio\nPurpose: Q1 brand refresh agreed in the marketing plan\nCost center: MKT-200',
    attachments: ['SOW-northwind.pdf'],
    expect: 'escalate',
  },
  {
    summary: 'Second monitor',
    description: 'Category: Hardware\nAmount: $420\nVendor: Dell\nPurpose: second monitor for analytics work\nDate: 2026-12-01',
    attachments: ['dell-receipt-1.pdf'],
    expect: 'ready',
  },
  {
    summary: 'Monitor dock and arm',
    description: 'Category: Hardware\nAmount: $380\nVendor: Dell\nPurpose: dock and arm for the new monitor\nDate: 2026-12-05',
    attachments: ['dell-receipt-2.pdf'],
    expect: 'escalate',
  },
  {
    summary: 'Monitor (resubmitted)',
    description: 'Category: Hardware\nAmount: $420\nVendor: Dell Inc.\nPurpose: second monitor for analytics work\nDate: 2026-12-02',
    attachments: ['dell-receipt-1.pdf'],
    expect: 'blocked',
  },
  {
    summary: 'Team dinner after launch',
    description: 'Took the launch team out to Zuma to celebrate shipping v2. It came to about eleven hundred pounds for 8 people, receipt attached.',
    attachments: ['zuma.jpg'],
    expect: 'needs_info', // without the LLM the amount is unreadable; with Forge LLM it becomes escalate
  },
];

// Raised live in the demo video, after the seed data. On its own it is under the $500
// line-manager limit for hardware, but it is Sara's third Dell order in ten days, so
// Autopilot routes it to the IT Director and links the other two parts.
export const LIVE_REQUEST = {
  summary: 'Webcam and headset',
  description: 'Category: Hardware\nAmount: $340\nVendor: Dell\nPurpose: webcam and headset for customer calls\nDate: 2026-12-10',
  attachments: ['dell-receipt-3.pdf'],
  expect: 'escalate',
};
