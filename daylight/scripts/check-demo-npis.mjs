// The demo clinicians must be fictional. Each demo NPI passes the check digit but must not
// belong to a real provider in the national NPI registry. Run where the registry is reachable.
import { DEMO_NPIS } from '../src/data/demo-registry.js';
import { isValidNpi, parseNppes } from '../src/core/npi.js';

let bad = 0;
for (const npi of Object.keys(DEMO_NPIS)) {
  if (!isValidNpi(npi)) {
    console.log(`${npi}: fails the check digit`);
    bad++;
    continue;
  }
  const res = await fetch(`https://npiregistry.cms.hhs.gov/api/?version=2.1&number=${npi}`);
  const json = await res.json();
  const n = json.result_count ?? (json.results || []).length;
  console.log(`${npi}: ${n ? 'ASSIGNED to a real provider' : 'not assigned (good)'}`);
  if (n) bad++;
}
const sample = await (await fetch('https://npiregistry.cms.hhs.gov/api/?version=2.1&last_name=smith&state=VT&limit=1')).json();
console.log(`Registry reachable: ${sample.result_count > 0 ? 'yes' : 'no answer'}`);
if (sample.results?.[0]) {
  const parsed = parseNppes(sample, sample.results[0].number);
  console.log('Live record parsed:', JSON.stringify(parsed));
  if (!parsed.found || !parsed.name || !parsed.practiceState) bad++;
}
process.exit(bad ? 1 : 0);
