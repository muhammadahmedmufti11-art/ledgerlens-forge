// Prints what LedgerLens did to each request in the FIN project, so a run's log shows
// whether Autopilot reviewed it, how long it took, and what it linked, labelled and assigned.
import { requireEnv, call } from './atlassian-http.js';

requireEnv();
const { PROJECT_KEY = 'FIN' } = process.env;

const text = (node) => (!node ? '' : node.text || (node.content || []).map(text).join(node.type === 'paragraph' ? '\n' : ''));

const found = await call('/rest/api/3/search/jql', {
  method: 'POST',
  body: JSON.stringify({ jql: `project = ${PROJECT_KEY} ORDER BY key ASC`, maxResults: 50, fields: ['summary', 'labels', 'assignee', 'issuelinks', 'created', 'comment'] }),
});
let reviewed = 0;
const seconds = [];
for (const issue of found.issues || []) {
  const f = issue.fields;
  const comments = f.comment?.comments || [];
  const review = comments.find((c) => /LedgerLens/i.test(text(c.body)));
  const links = (f.issuelinks || []).map((l) => (l.outwardIssue ? `${l.type.outward} ${l.outwardIssue.key}` : `${l.type.inward} ${l.inwardIssue.key}`));
  console.log(`\n${issue.key}  ${f.summary}`);
  console.log(`  labels: ${(f.labels || []).join(', ') || '-'}`);
  console.log(`  assignee: ${f.assignee?.displayName || '-'}`);
  console.log(`  links: ${links.join('; ') || '-'}`);
  if (review) {
    reviewed++;
    const s = Math.round((new Date(review.created) - new Date(f.created)) / 1000);
    seconds.push(s);
    console.log(`  review posted ${s} s after the request was raised, by ${review.author?.displayName}`);
    console.log('  ' + text(review.body).replace(/\n+/g, '\n  ').slice(0, 900));
  } else {
    console.log('  no LedgerLens review yet');
  }
}
seconds.sort((a, b) => a - b);
console.log(`\nReviewed ${reviewed} of ${(found.issues || []).length}. Median seconds to review: ${seconds.length ? seconds[Math.floor(seconds.length / 2)] : '-'}`);
