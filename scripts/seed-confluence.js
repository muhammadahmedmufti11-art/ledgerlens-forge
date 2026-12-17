// Creates the demo policy pages in a Confluence space (making the space if needed) and labels them "finance-policy".
// Usage: ATLASSIAN_SITE=your-site.atlassian.net ATLASSIAN_EMAIL=you@example.com ATLASSIAN_API_TOKEN=... SPACE_KEY=FIN npm run seed:confluence
import { DEFAULT_POLICY_PAGES } from '../src/data/default-policy.js';
import { call, requireEnv, siteUrl } from './atlassian-http.js';

requireEnv();
const { SPACE_KEY = 'FIN', SPACE_NAME = 'Finance', POLICY_LABEL = 'finance-policy' } = process.env;

let space = (await call(`/wiki/api/v2/spaces?keys=${encodeURIComponent(SPACE_KEY)}`)).results?.[0];
if (!space) {
  try {
    space = await call('/wiki/api/v2/spaces', { method: 'POST', body: JSON.stringify({ key: SPACE_KEY, name: SPACE_NAME }) });
  } catch (e) {
    console.log(`v2 space create failed (${e.status}); trying v1`);
    await call('/wiki/rest/api/space', { method: 'POST', body: JSON.stringify({ key: SPACE_KEY, name: SPACE_NAME }) });
    space = (await call(`/wiki/api/v2/spaces?keys=${encodeURIComponent(SPACE_KEY)}`)).results?.[0];
  }
  console.log(`Created space ${SPACE_KEY}`);
}
for (const p of DEFAULT_POLICY_PAGES) {
  const title = p.title.replace(' (sample)', '');
  let page = (await call(`/wiki/api/v2/spaces/${space.id}/pages?title=${encodeURIComponent(title)}`)).results?.[0];
  if (!page) {
    page = await call('/wiki/api/v2/pages', {
      method: 'POST',
      body: JSON.stringify({ spaceId: space.id, status: 'current', title, body: { representation: 'storage', value: p.body.trim() } }),
    });
    console.log(`Created page: ${title}`);
  } else {
    console.log(`Page already exists: ${title}`);
  }
  await call(`/wiki/rest/api/content/${page.id}/label`, { method: 'POST', body: JSON.stringify([{ prefix: 'global', name: POLICY_LABEL }]) });
  console.log(`  labelled ${POLICY_LABEL}: ${siteUrl()}/wiki/spaces/${SPACE_KEY}/pages/${page.id}`);
}
