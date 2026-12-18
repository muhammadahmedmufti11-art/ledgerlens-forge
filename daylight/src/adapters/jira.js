// Jira REST layer. Reads in the panel and the agent run as the user, so nobody sees a request
// they could not open in Jira. Autopilot runs with no user and reads as the app. Comments and
// labels are written as the app, so they show as Daylight.
import api, { route } from '@forge/api';
import { adfToText } from '../core/text.js';

const FIELDS = ['summary', 'description', 'attachment', 'reporter', 'creator', 'created', 'updated', 'labels', 'project', 'status'];

async function json(res, what) {
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    const err = new Error(`${what} failed: ${res.status} ${body.slice(0, 200)}`);
    err.status = res.status;
    throw err;
  }
  if (res.status === 204) return null;
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

import { csvToRoster } from '../core/roster.js';
export { csvToRoster };

const ROSTER_FILE = /(sign[-_ ]?in|roster|attendee|attendance)[^/]*\.(csv|txt)$/i;

function makeJira(reader) {
  const getIssue = async (issueKey) => {
    const res = await reader().requestJira(route`/rest/api/3/issue/${issueKey}?fields=${FIELDS.join(',')}`, { headers: { Accept: 'application/json' } });
    return json(res, `Reading ${issueKey}`);
  };

  /** The request in plain text: summary, description, and any sign-in sheet attached. */
  const requestText = async (issue) => {
    const f = issue.fields || {};
    let text = `${f.summary || ''}\n${adfToText(f.description) || ''}`.trim();
    const sheet = (f.attachment || []).filter((a) => ROSTER_FILE.test(a.filename)).sort((a, b) => String(b.created).localeCompare(String(a.created)))[0];
    let rosterFile = null;
    if (sheet && !/\battendees\s*:/i.test(text)) {
      try {
        const res = await reader().requestJira(route`/rest/api/3/attachment/content/${sheet.id}`, { headers: { Accept: '*/*' } });
        if (res.ok) {
          const lines = csvToRoster(await res.text());
          if (lines) {
            text += `\nAttendees:\n${lines}`;
            rosterFile = sheet.filename;
          }
        }
      } catch (e) {
        console.warn('Sign-in sheet unreadable:', e.message);
      }
    }
    return { text, rosterFile };
  };

  const search = async (jql, max, what) => {
    const res = await reader().requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ jql, fields: FIELDS, maxResults: max }),
    });
    return (await json(res, what))?.issues || [];
  };
  const projectIssues = (projectKey, max = 50) => search(`project = "${projectKey}" ORDER BY created DESC`, Math.min(max, 100), `Listing ${projectKey}`);

  return { getIssue, requestText, projectIssues };
}

export const asApp = makeJira(() => api.asApp());
export const asUser = makeJira(() => api.asUser());

export async function addComment(issueKey, adfBody) {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ body: adfBody }),
  });
  return json(res, `Commenting on ${issueKey}`);
}

export async function setLabel(issueKey, label, current = []) {
  const update = current.filter((l) => l.startsWith('daylight-') && l !== label).map((l) => ({ remove: l }));
  update.push({ add: label });
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}`, {
    method: 'PUT',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ update: { labels: update } }),
  });
  if (!res.ok) console.warn(`Label on ${issueKey} not set (${res.status})`);
  return res.ok;
}

/** The work item's change history, oldest first (read as the app, so it works in the validator). */
export async function changelog(issueKey) {
  const out = [];
  for (let startAt = 0, page = 0; page < 20; page++) {
    const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/changelog?startAt=${startAt}&maxResults=100`, { headers: { Accept: 'application/json' } });
    const body = await json(res, `Reading the history of ${issueKey}`);
    const values = body?.values || [];
    out.push(...values);
    startAt += values.length;
    if (body?.isLast !== false || !values.length) break;
  }
  return out;
}

/** True when the account is in at least one of the groups (by name or group id). */
export async function inAnyGroup(accountId, groups) {
  const res = await api.asApp().requestJira(route`/rest/api/3/user/groups?accountId=${accountId}`, { headers: { Accept: 'application/json' } });
  const mine = (await json(res, 'Reading the approver\'s groups')) || [];
  const want = new Set(groups.map((g) => String(g).trim().toLowerCase()));
  return mine.some((g) => want.has(String(g.name || '').toLowerCase()) || want.has(String(g.groupId || '').toLowerCase()));
}

export async function canComment(issueKey) {
  const res = await api.asUser().requestJira(route`/rest/api/3/mypermissions?issueKey=${issueKey}&permissions=ADD_COMMENTS`, { headers: { Accept: 'application/json' } });
  if (!res.ok) return false;
  return Boolean((await res.json())?.permissions?.ADD_COMMENTS?.havePermission);
}

export async function canAdminProject(projectKey) {
  const res = await api.asUser().requestJira(route`/rest/api/3/mypermissions?projectKey=${projectKey}&permissions=ADMINISTER_PROJECTS,ADMINISTER`, { headers: { Accept: 'application/json' } });
  if (!res.ok) return false;
  const p = (await res.json())?.permissions || {};
  return Boolean(p.ADMINISTER_PROJECTS?.havePermission || p.ADMINISTER?.havePermission);
}

/**
 * Creates a demo request (demo setup). Raised as the app when Jira allows it, so the admin who set
 * up the demo is not the requester and can test the compliance sign-off; otherwise as that admin.
 */
const issueTypeFor = new Map(); // `${who}:${project}` -> issue type id, or null when that identity cannot create there

export async function createIssue(projectKey, summary, descriptionText) {
  const doc = { type: 'doc', version: 1, content: descriptionText.split('\n').map((line) => ({ type: 'paragraph', content: line ? [{ type: 'text', text: line }] : [] })) };
  let last;
  for (const [who, as] of [['app', () => api.asApp()], ['user', () => api.asUser()]]) {
    const cacheKey = `${who}:${projectKey}`;
    if (issueTypeFor.get(cacheKey) === null) continue;
    if (!issueTypeFor.has(cacheKey)) {
      const metaRes = await as().requestJira(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes`, { headers: { Accept: 'application/json' } });
      if (!metaRes.ok && who === 'app') {
        last = metaRes.status;
        issueTypeFor.set(cacheKey, null);
        continue;
      }
      const meta = await json(metaRes, 'Reading issue types');
      const types = meta?.issueTypes || meta?.values || [];
      const type = types.find((t) => /^task$/i.test(t.name)) || types.find((t) => !t.subtask) || types[0];
      if (!type) {
        issueTypeFor.set(cacheKey, null);
        if (who === 'app') continue;
        throw new Error('This project has no issue type Daylight can use for a request.');
      }
      issueTypeFor.set(cacheKey, type.id);
    }
    const res = await as().requestJira(route`/rest/api/3/issue`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { project: { key: projectKey }, issuetype: { id: issueTypeFor.get(cacheKey) }, summary, description: doc } }),
    });
    if (!res.ok && who === 'app' && [400, 401, 403, 404].includes(res.status)) {
      last = res.status;
      issueTypeFor.set(cacheKey, null);
      console.warn(`Creating a demo request as the app: ${res.status}; trying as the user`);
      continue;
    }
    return { ...(await json(res, 'Creating a demo request')), raisedBy: who };
  }
  throw new Error(`Creating a demo request failed (${last}).`);
}

/** Writes a plain-text description as the current user, so Jira's own edit permission applies. */
export async function setDescription(issueKey, text) {
  const doc = { type: 'doc', version: 1, content: text.split('\n').map((line) => ({ type: 'paragraph', content: line ? [{ type: 'text', text: line }] : [] })) };
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}`, {
    method: 'PUT',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { description: doc } }),
  });
  if (!res.ok) throw new Error(res.status === 403 ? 'You cannot edit this work item.' : `Jira did not save the example (${res.status}).`);
  return true;
}
