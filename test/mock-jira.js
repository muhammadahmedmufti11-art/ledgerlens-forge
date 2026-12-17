// In-memory Jira used by the service tests and the simulator.
import { DEMO_REQUESTS } from '../demo/requests.js';

export function adf(s) {
  return { type: 'doc', version: 1, content: s.split('\n').map((line) => ({ type: 'paragraph', content: line ? [{ type: 'text', text: line }] : [] })) };
}

export function createMockJira(requests = DEMO_REQUESTS, projectKey = 'FIN') {
  const issues = requests.map((r, i) => ({
    key: `${projectKey}-${i + 1}`,
    fields: {
      summary: r.summary,
      description: adf(r.description),
      attachment: (r.attachments || []).map((f) => ({ filename: f, mimeType: f.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg', size: 1000 })),
      reporter: { accountId: 'acc-sara', displayName: 'Sara Khan' },
      created: new Date(Date.UTC(2026, 11, 1 + i, 9)).toISOString(),
      labels: [],
      project: { key: projectKey },
      status: { statusCategory: { key: 'new' } },
    },
  }));
  const comments = [];
  return {
    issues,
    comments,
    async getIssue(key) {
      const i = issues.find((x) => x.key === key);
      if (!i) {
        const e = new Error('not found');
        e.status = 404;
        throw e;
      }
      return i;
    },
    async recentProjectIssues() {
      return issues;
    },
    async openProjectIssues(_p, max) {
      return issues.slice(0, max);
    },
    async addComment(key, body) {
      comments.push({ key, body });
      return { id: String(comments.length) };
    },
    async setVerdictLabel(key, label, old) {
      if (this.labelsBlocked) throw new Error(`Labelling ${key} failed (400): Field 'labels' cannot be set.`);
      const i = issues.find((x) => x.key === key);
      i.fields.labels = [...i.fields.labels.filter((l) => !old.includes(l)), label];
    },
    properties: {},
    labelsBlocked: false,
    async setVerdictProperty(key, value) {
      this.properties[key] = value;
    },
  };
}
