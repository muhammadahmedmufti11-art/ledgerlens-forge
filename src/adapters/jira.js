// Thin Jira REST layer. Reads run as the user (so the agent only sees what they can see);
// the review comment and labels are written as the app, so the author shows as LedgerLens.
import api, { route } from '@forge/api';

const FIELDS = ['summary', 'description', 'attachment', 'reporter', 'created', 'labels', 'project', 'status', 'assignee'];

async function json(res, what) {
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    const err = new Error(`${what} failed: ${res.status} ${body.slice(0, 200)}`);
    err.status = res.status;
    throw err;
  }
  return res.status === 204 ? null : res.json();
}

export async function getIssue(issueKey) {
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}?fields=${FIELDS.join(',')}`, {
    headers: { Accept: 'application/json' },
  });
  return json(res, `Reading ${issueKey}`);
}

/** Recent issues in a project, for duplicate and split-purchase checks. */
export async function recentProjectIssues(projectKey, days = 90, max = 100) {
  const jql = `project = "${projectKey}" AND created >= -${days}d ORDER BY created DESC`;
  const res = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ jql, fields: FIELDS, maxResults: Math.min(max, 100) }),
  });
  const data = await json(res, `Searching ${projectKey}`);
  return data.issues || [];
}

/** Open requests in a project, for the triage view. */
export async function openProjectIssues(projectKey, max = 25) {
  const jql = `project = "${projectKey}" AND statusCategory != Done ORDER BY created DESC`;
  const res = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ jql, fields: FIELDS, maxResults: Math.min(max, 50) }),
  });
  const data = await json(res, `Listing open requests in ${projectKey}`);
  return data.issues || [];
}

export async function addComment(issueKey, adfBody) {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ body: adfBody }),
  });
  return json(res, `Commenting on ${issueKey}`);
}

export async function setVerdictLabel(issueKey, label, allLabels) {
  const update = allLabels.filter((l) => l !== label).map((l) => ({ remove: l }));
  update.push({ add: label });
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}`, {
    method: 'PUT',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ update: { labels: update } }),
  });
  return json(res, `Labelling ${issueKey}`);
}

/** Fallback when the Labels field is not on the issue's edit screen. */
export async function setVerdictProperty(issueKey, value) {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/properties/ledgerlens-verdict`, {
    method: 'PUT',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(value),
  });
  if (!res.ok) throw new Error(`Saving the verdict on ${issueKey} failed (${res.status})`);
  return true;
}
