import { DEMO_NPIS } from './demo-registry.js';
import { parseNppes } from '../core/npi.js';
import { classifyNature, NATURE_KEY, FORMS } from '../core/nature.js';

// Days that are no day for a speaker dinner or an advisory board (US holidays and the eves people
// take off), as month-day. Weekends are skipped too.
const OFF_DAYS = new Set(['01-01', '07-04', '11-11', '12-24', '12-25', '12-31']);
const isOrdinary = (d) => d.getUTCDay() !== 0 && d.getUTCDay() !== 6 && !OFF_DAYS.has(d.toISOString().slice(5, 10));

/** The first ordinary weekday on or after the given day (forward only). */
export function ordinaryWeekday(date) {
  let d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  while (!isOrdinary(d)) d = new Date(d.getTime() + 86400000);
  return d;
}

/**
 * The date the demo requests use: an ordinary weekday about a week from today, kept inside this
 * program year (so the running totals add up) and after today.
 */
export function demoDate(today = new Date()) {
  const year = today.getUTCFullYear();
  let d = ordinaryWeekday(new Date(today.getTime() + 7 * 86400000));
  if (d.getUTCFullYear() !== year) {
    // Late December: take the last ordinary weekday of the year that is still after today.
    d = new Date(Date.UTC(year, 11, 30));
    while (!isOrdinary(d) && d.getTime() > today.getTime()) d = new Date(d.getTime() - 86400000);
    if (d.getTime() <= today.getTime()) d = new Date(Date.UTC(year, 11, 30));
  }
  return d;
}

export const usDay = (d) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).replace(',', '');

// The demo's requests, written the way field teams write them. Dates are set when the demo is
// set up, so the running totals always fall in the current program year.
export function demoRequests(when) {
  return [
    {
      summary: 'Regional neurology speaker dinner, New York',
      text: `Speaker program dinner at Gramercy Bistro, New York, NY on ${when}. Speaker: Dr. Grace Chen (NPI 1900000062), honorarium $1,400 for 4 hours for the presentation on the new migraine indication. Signed agreement attached, needs assessment attached. Dinner $1,080 for 9 attendees.
Attendees:
Dr. Grace Chen, NPI 1900000062
Dr. Daniel Okafor, NPI 1900000021
Dr. Priya Raman, NPI 1900000039
Dr. Maria Lopez, NPI 1900000013
Jordan Ellis, NP, NPI 1900000047
Alan Brooks, RN, NPI 1900000070
Lisa Park, PharmD
2 office staff`,
    },
    {
      summary: 'Lunch and learn, North Loop Family Clinic, Minneapolis',
      text: `In-office lunch and learn with presentation at North Loop Family Clinic, Minneapolis, MN on ${when} for Jordan Ellis, NP (NPI 1900000047). Lunch $180 for 6 people.`,
    },
    {
      summary: 'Advisory board: Dr. Samuel Whitfield',
      text: `Advisory board on dosing in primary care, ${when}. Dr. Samuel Whitfield, NPI 1900000054. Consulting fee $1,000 for 4 hours. Signed agreement attached and needs assessment on file.`,
    },
    {
      summary: 'Consulting: Dr. Daniel Okafor, payer strategy',
      text: `Consulting fee for Dr. Daniel Okafor NPI 1900000021 on ${when}: $2,400 for 4 hours, payer strategy review. Signed contract attached. Needs assessment attached.`,
    },
    {
      summary: 'Speaker program, Boston: Dr. Maria Lopez',
      text: `Speaker program for Dr. Maria Lopez (NPI 1900000013) on ${when} at a restaurant in Boston, MA. Honorarium $2,500 for 2 hours. Dinner $1,620 for 9 attendees, wine included. Flight $460. Signed agreement attached, needs assessment attached.`,
    },
  ];
}

// Earlier payments this year: small coffees and a textbook for Jordan Ellis (under the
// threshold, so not yet reportable) and an earlier consulting fee for Dr. Okafor.
export const DEMO_HISTORY = [
  { npi: '1900000047', daysAgo: 280, amount: 12.5, natureKey: 'food', context: 'Coffee and pastries, clinic visit' },
  { npi: '1900000047', daysAgo: 220, amount: 13, natureKey: 'food', context: 'Coffee, product detail' },
  { npi: '1900000047', daysAgo: 120, amount: 100, natureKey: 'education', context: 'Medical textbook, clinician reference' },
  { npi: '1900000021', daysAgo: 190, amount: 7000, natureKey: 'consulting', context: 'Advisory board, two days' },
  { npi: '1900000054', daysAgo: 150, amount: 45, natureKey: 'food', context: 'Working lunch, in office' },
];

function historyDate(today, daysAgo, i) {
  const jan1 = Date.UTC(today.getUTCFullYear(), 0, 1);
  const t = Math.max(today.getTime() - daysAgo * 86400000, jan1 + i * 86400000);
  return new Date(Math.min(t, today.getTime())).toISOString().slice(0, 10);
}

/** The earlier payments as ledger records, dated inside the current program year. */
export function demoHistoryRecords(today = new Date()) {
  return DEMO_HISTORY.map((h, i) => {
    const hcp = parseNppes({ results: [DEMO_NPIS[h.npi]] }, h.npi);
    const c = classifyNature(h.context);
    return {
      id: `E-${i + 1}`,
      issueKey: 'Earlier this year',
      npi: h.npi,
      name: hcp.name,
      hcp,
      date: historyDate(today, h.daysAgo, i),
      amount: h.amount,
      natureKey: h.natureKey,
      nature: NATURE_KEY[h.natureKey],
      form: c.form || FORMS.cash,
      context: h.context,
      status: 'paid',
    };
  });
}
