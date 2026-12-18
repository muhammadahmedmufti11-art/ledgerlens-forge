// Jira REST layer. Reads in the panel and the agent run as the user, so nobody sees a request
// they could not open in Jira. Autopilot runs with no user and reads as the app. Comments and
// labels are written as the app, so they show as Daylight.
import api, { route } from '@forge/api';
import { adfToText } from '../core/text.js';

const FIELDS = ['summary', 'description', 'attachment', 'reporter', 'created', 'updated', 'labels', 'project', 'status'];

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

/** Creates a request issue as the current user (demo setup). */
export async function createIssue(projectKey, summary, descriptionText) {
  const meta = await json(await api.asUser().requestJira(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes`, { headers: { Accept: 'application/json' } }), 'Reading issue types');
  const types = meta?.issueTypes || meta?.values || [];
  const type = types.find((t) => /^task$/i.test(t.name)) || types.find((t) => !t.subtask) || types[0];
  const doc = { type: 'doc', version: 1, content: descriptionText.split('\n').map((line) => ({ type: 'paragraph', content: line ? [{ type: 'text', text: line }] : [] })) };
  const res = await api.asUser().requestJira(route`/rest/api/3/issue`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { project: { key: projectKey }, issuetype: { id: type.id }, summary, description: doc } }),
  });
  return json(res, 'Creating a demo request');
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
