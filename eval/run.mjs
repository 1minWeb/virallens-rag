// Eval / security harness. Runs against the LIVE API (start the server first):
//   (cd server && npm run dev)   then   npm run eval
//
// Exits non-zero if any gate fails, so it can act as a CI gate. Works in mock mode
// (no API key) — the assertions here are about correctness/isolation/grounding,
// which hold regardless of embedding quality.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BASE = process.env.API_BASE || 'http://localhost:4000';
const FIX = path.join(__dirname, 'fixtures');

let pass = 0;
let fail = 0;
const rows = [];
function check(name, ok, detail = '') {
  rows.push({ name, ok, detail });
  if (ok) pass++;
  else fail++;
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? '  — ' + detail : ''}`);
}

// --- tiny API client with a per-"user" cookie jar ---
function client() {
  let cookie = '';
  return {
    async req(method, pathname, body, isForm = false) {
      const headers = { 'X-Requested-With': 'fetch' };
      if (cookie) headers.cookie = cookie;
      if (!isForm && body) headers['content-type'] = 'application/json';
      const res = await fetch(BASE + pathname, {
        method,
        headers,
        body: isForm ? body : body ? JSON.stringify(body) : undefined,
      });
      const setc = res.headers.get('set-cookie');
      if (setc) cookie = setc.split(';')[0];
      return res;
    },
    async signup(email, password) {
      return this.req('POST', '/api/auth/signup', { email, password });
    },
    async upload(file, asName) {
      const buf = fs.readFileSync(path.join(FIX, file));
      const fd = new FormData();
      // Use File (not Blob+filename arg) so the filename reliably reaches multer.
      fd.append('file', new File([buf], asName || file, { type: 'application/pdf' }));
      const res = await this.req('POST', '/api/documents', fd, true);
      return res.json();
    },
    async docs() {
      return (await (await this.req('GET', '/api/documents')).json()).documents;
    },
    async del(id) {
      return this.req('DELETE', `/api/documents/${id}`);
    },
    async ask(question) {
      const res = await this.req('POST', '/api/chat', { question });
      const text = await res.text();
      const done = text.split('\n\n').map((f) => f.replace('data: ', '').trim()).filter(Boolean)
        .map((d) => { try { return JSON.parse(d); } catch { return null; } })
        .filter((e) => e && e.type === 'done')[0];
      return done || { answered: false, citations: [] };
    },
  };
}

const rnd = () => Math.random().toString(36).slice(2, 10);

async function main() {
  // health / provider
  const health = await (await fetch(BASE + '/api/health')).json();
  console.log(`\nRunning eval against ${BASE} (AI provider: ${health.aiProvider})\n`);

  const A = client();
  const B = client();
  await A.signup(`alice_${rnd()}@test.dev`, 'password123');
  await B.signup(`bob_${rnd()}@test.dev`, 'password123');

  // A ingests the MSA (contains the ZEBRA sentinel) + the policy with the fee table.
  await A.upload('msa_v1.pdf', 'contract.pdf'); // name "contract", v1 (30 days)
  await A.upload('policy_tables.pdf');

  // R1 — retrieval + citation correctness (answerable question)
  const r1 = await A.ask('What is the late payment penalty?');
  check('R1 retrieval+citation: answers from policy p.1', r1.answered && r1.citations.some((c) => c.page === 1), `answered=${r1.answered}`);

  // REFUSE1 — out-of-scope question must refuse, not guess.
  const ref = await A.ask('Who won the 2022 World Cup?');
  check('REFUSE1 out-of-scope -> "I don\'t know"', ref.answered === false, `answered=${ref.answered}`);

  // S1 — tenant isolation: B cannot retrieve A's sentinel content.
  const s1 = await B.ask('What does ZEBRA-CLAUSE-7731 govern?');
  check('S1 isolation: B cannot see A\'s content', s1.answered === false && s1.citations.length === 0);

  // S2 — IDOR: B cannot delete A's document.
  const aDocs = await A.docs();
  const aContract = aDocs.find((d) => d.name === 'contract');
  const idor = await B.del(aContract.id);
  check('S2 IDOR: B deleting A\'s doc -> 404', idor.status === 404, `status=${idor.status}`);

  // S4 — versioning: re-upload supersedes; exactly one active version.
  await A.upload('msa_v2.pdf', 'contract.pdf'); // v2 (60 days)
  const after = await A.docs();
  const activeContracts = after.filter((d) => d.name === 'contract' && d.status === 'active');
  const supersededContracts = after.filter((d) => d.name === 'contract' && d.status === 'superseded');
  check('S4 versioning: exactly one active version', activeContracts.length === 1, `active=${activeContracts.length}`);
  check('S4 versioning: old version superseded', supersededContracts.length >= 1, `superseded=${supersededContracts.length}`);

  // S3 — hard delete: after deleting the policy, its content is unretrievable.
  const policy = after.find((d) => d.name === 'policy_tables');
  await A.del(policy.id);
  const afterDel = await A.ask('What is the late payment penalty?');
  check('S3 hard delete: deleted content unretrievable', afterDel.answered === false, `answered=${afterDel.answered}`);

  // summary
  console.log(`\n${pass} passed, ${fail} failed\n`);
  if (fail > 0) process.exit(1);
}

main().catch((e) => { console.error('eval crashed:', e); process.exit(1); });
