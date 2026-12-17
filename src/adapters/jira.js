// Thin Jira REST layer. In the panel and the Rovo agent, reads run as the user (so the agent
// only sees what they can see). Autopilot runs with no user, so it reads as the app.
// Comments, labels, properties and issue links are always written as the app, so the author
// shows as LedgerLens.
import api, { route } from '@forge/api';
import { matchFieldRoles, structuredText } from '../core/fields.js';

const FIELDS = ['summary', 'description', 'attachment', 'reporter', 'created', 'labels', 'project', 'status', 'assignee'];

async function json(res, what) {
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    const err = new Error(`${what} failed: ${res.status} ${body.slice(0, 200)}`);
    err.status = res.status;
    throw err;
  }
  if (res.status === 204) return null;
  if (typeof res.text !== 'function') return res.json();
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

// Custom fields named Amount, Currency, Category, Vendor... (see core/fields.js), looked up once
// per warm function and reused for ten minutes.
let roleCache = null;
async function fieldRoles() {
  if (roleCache && Date.now() - roleCache.at < 10 * 60 * 1000) return roleCache.roles;
  let roles = [];
  try {
    const res = await api.asApp().requestJira(route`/rest/api/3/field`, { headers: { Accept: 'application/json' } });
    if (res.ok) roles = matchFieldRoles(await res.json());
  } catch (e) {
    console.warn('Field list unavailable:', e.message);
  }
  roleCache = { at: Date.now(), roles };
  return roles;
}

const withStructured = (issue, roles) => (issue ? { ...issue, structured: structuredText(issue.fields, roles) } : issue);

function makeJira(reader) {
  const getIssue = async (issueKey) => {
    const roles = await fieldRoles();
    const fields = [...FIELDS, ...roles.map((r) => r.id)];
    const res = await reader().requestJira(route`/rest/api/3/issue/${issueKey}?fields=${fields.join(',')}`, {
      headers: { Accept: 'application/json' },
    });
    return withStructured(await json(res, `Reading ${issueKey}`), roles);
  };

  const search = async (jql, max, what) => {
    const roles = await fieldRoles();
    const res = await reader().requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ jql, fields: [...FIELDS, ...roles.map((r) => r.id)], maxResults: max }),
    });
    const data = await json(res, what);
    return (data?.issues || []).map((i) => withStructured(i, roles));
  };

  /** Recent issues in a project, for duplicate and split-purchase checks and Spend Control. */
  const recentProjectIssues = (projectKey, days = 90, max = 100) =>
    search(`project = "${projectKey}" AND created >= -${days}d ORDER BY created DESC`, Math.min(max, 100), `Searching ${projectKey}`);

  /** Open requests in a project, for the triage view. */
  const openProjectIssues = (projectKey, max = 25) =>
    search(`project = "${projectKey}" AND statusCategory != Done ORDER BY created DESC`, Math.min(max, 50), `Listing open requests in ${projectKey}`);

  return { getIssue, recentProjectIssues, openProjectIssues, addComment, setVerdictLabel, setVerdictProperty, linkIssues, assignIssue };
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

/**
 * Links two issues. In Jira's API the inward issue takes the outward description, so
 * linkIssues('Duplicate', 'FIN-8', 'FIN-6') reads "FIN-8 duplicates FIN-6".
 */
export async function linkIssues(typeName, fromKey, toKey) {
  const res = await api.asApp().requestJira(route`/rest/api/3/issueLink`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: { name: typeName }, inwardIssue: { key: fromKey }, outwardIssue: { key: toKey } }),
  });
  if (!res.ok) {
    const err = new Error(`Linking ${fromKey} to ${toKey} failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return true;
}

const asUserJira = makeJira(() => api.asUser());
export const asApp = makeJira(() => api.asApp());
export const { getIssue, recentProjectIssues, openProjectIssues } = asUserJira;

/**
 * True when the current user may comment on the issue. LedgerLens posts as the app, so a person
 * who can only browse must not be able to make it comment for them.
 */
export async function canComment(issueKey) {
  const res = await api.asUser().requestJira(route`/rest/api/3/mypermissions?issueKey=${issueKey}&permissions=ADD_COMMENTS`, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return false;
  return Boolean((await res.json())?.permissions?.ADD_COMMENTS?.havePermission);
}

/** True when the current user may administer the project (used to switch Autopilot on or off). */
export async function canAdminProject(projectKey, accountId) {
  // Project admins and Jira admins may change LedgerLens settings for a project.
  try {
    const res = await api.asUser().requestJira(route`/rest/api/3/mypermissions?projectKey=${projectKey}&permissions=ADMINISTER_PROJECTS,ADMINISTER`, {
      headers: { Accept: 'application/json' },
    });
    if (res.ok) {
      const p = (await res.json())?.permissions || {};
      if (p.ADMINISTER_PROJECTS?.havePermission || p.ADMINISTER?.havePermission) return true;
    } else {
      console.warn(`canAdminProject: mypermissions returned ${res.status}`);
    }
  } catch (e) {
    if (e?.name === 'NeedsAuthenticationError') throw e;
    console.warn(`canAdminProject: ${e?.message || e}`);
  }
  // The project lead counts as an admin of their own project.
  if (!accountId) return false;
  const res = await api.asApp().requestJira(route`/rest/api/3/project/${projectKey}`, { headers: { Accept: 'application/json' } });
  if (!res.ok) return false;
  return (await res.json())?.lead?.accountId === accountId;
}

/** Assigns the request to the approver an admin mapped on Spend Control. */
export async function assignIssue(issueKey, accountId) {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/assignee`, {
    method: 'PUT',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ accountId }),
  });
  if (!res.ok) throw new Error(`Assigning ${issueKey} failed (${res.status})`);
  return true;
}
