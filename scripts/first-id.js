// Prints the first "id" (or "developerSpaceId") found in JSON on stdin; prints nothing if none.
let s = '';
process.stdin.on('data', (d) => (s += d)).on('end', () => {
  const m = s.match(/[\[{][\s\S]*[\]}]/);
  if (!m) return;
  let data;
  try { data = JSON.parse(m[0]); } catch { return; }
  const seen = [];
  (function walk(o) {
    if (!o || typeof o !== 'object' || seen.length) return;
    for (const k of ['developerSpaceId', 'id']) if (typeof o[k] === 'string' && o[k]) { seen.push(o[k]); return; }
    for (const v of Object.values(o)) walk(v);
  })(data);
  if (seen.length) process.stdout.write(seen[0]);
});
