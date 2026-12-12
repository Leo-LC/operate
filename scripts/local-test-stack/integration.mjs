/**
 * TEST ONLY — Projects module integration scenarios, driven over HTTP against
 * `next start` + the local PostgREST stack (isolated scratch database, four
 * dedicated test accounts). Never touches hosted infrastructure.
 *
 * Usage: node scripts/local-test-stack/integration.mjs [baseUrl]
 * Requires the stack started by scripts/local-test-stack (postgrest, proxy,
 * `next start` logged in as leo/pierre/third via the credentials provider).
 */
import crypto from "node:crypto";

const BASE = process.argv[2] ?? "http://localhost:3101";
const results = [];
let fail = 0;

function check(name, cond, extra = "") {
  results.push(`${cond ? "PASS" : "FAIL"}  ${name}${extra ? ` (${extra})` : ""}`);
  if (!cond) fail += 1;
}

async function loginCookie(email) {
  const csrfRes = await fetch(`${BASE}/api/auth/csrf`);
  const csrfCookie = (csrfRes.headers.getSetCookie() ?? []).map((c) => c.split(";")[0]).join("; ");
  const { csrfToken } = (await csrfRes.json()) ?? {};
  const res = await fetch(`${BASE}/api/auth/callback/credentials`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", cookie: csrfCookie },
    body: new URLSearchParams({ csrfToken, email, json: "true" }),
    redirect: "manual",
  });
  const jar = (res.headers.getSetCookie() ?? [])
    .map((c) => c.split(";")[0])
    .join("; ");
  if (!jar.includes("session-token")) throw new Error(`no session cookie for ${email} (${res.status})`);
  return jar;
}

function c(cookieJar) {
  return { cookie: cookieJar };
}
function h(cookieJar, more = {}) {
  return { cookie: cookieJar, ...more };
}

async function api(jar, path, init = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { ...init.headers, ...(jar ? { cookie: jar } : {}) },
  });
  return { res, body: await res.json().catch(() => ({})) };
}

const LEO_SHOP = "00000000-0000-0000-0000-000000000b01";

async function makeTask(jar, overrides = {}) {
  const { res, body } = await api(jar, "/api/projects/tasks", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      title: "Integration task",
      description: "line one\nline two",
      isCrossShop: true,
      urgency: "medium",
      importance: "medium",
      horizon: "later",
      checklist: [],
      links: [],
      ...overrides,
    }),
  });
  if (res.status !== 201) {
    throw new Error(`makeTask ${res.status}: ${JSON.stringify(body)}`);
  }
  console.log(`[makeTask] ${res.status} keys=${JSON.stringify(Object.keys(body))}`);
  return body;
}

/* ── Run ─────────────────────────────────────────────────────────────────── */

// Clean board state for a deterministic run (service role direct to PostgREST).
const SVC = await (async () => {
  const svc = await import("./jwts.mjs");
  return svc.tokens.service;
})();
const svcHeaders = { Authorization: `Bearer ${SVC}`, "content-type": "application/json" };
await fetch("http://127.0.0.1:3002/rest/v1/project_tasks", { headers: svcHeaders }).catch(() => {});
await fetch("http://127.0.0.1:3003/project_tasks", { method: "DELETE", headers: svcHeaders });
await fetch("http://127.0.0.1:3003/project_task_comments", { method: "DELETE", headers: svcHeaders });
await fetch("http://127.0.0.1:3003/project_task_activity", { method: "DELETE", headers: svcHeaders });

const leo = await loginCookie("leo.lecee@gmail.com");
const pierre = await loginCookie("pierre@capybaracoffeethailand.com");

// T1 — unauthenticated read and mutation are rejected.
{
  const { res } = await api(null, "/api/projects/tasks");
  check("T1 unauthenticated read → 401", res.status === 401);
  const { res: res2 } = await api(null, "/api/projects/tasks", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ title: "x" }),
  });
  check("T1b unauthenticated create → 401", res2.status === 401);
}

// T2 — a third user is rejected on every endpoint.
{
  const third = await loginCookie("third@example.com");
  const { res } = await api(third, "/api/projects/tasks");
  check("T2 third-user read → 403", res.status === 403);
  const { res: res2 } = await api(third, "/api/projects/tasks", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ title: "nope" }),
  });
  check("T2b third-user create → 403", res2.status === 403);
}

// T3 — both participants load the board; metadata present.
let boardLeo;
let pierrePreCreateCursor;
{
  const { res, body } = await api(leo, "/api/projects/tasks");
  check("T3 leo board → 200 with participants+locations", res.status === 200 && Array.isArray(body.participants) && body.participants.length === 2 && body.locations.length === 8, `me=${body.me?.email}`);
  boardLeo = body;
  const { res: resP, body: bodyP } = await api(pierre, "/api/projects/tasks");
  check("T3b pierre board → 200", resP.status === 200 && !!bodyP.me?.id);
  pierrePreCreateCursor = bodyP.cursor;
}

// T4 — leo creates a task; pierre sees it in an independent session.
let taskA;
{
  const body = await makeTask(leo, { title: "Cross-shop idea", status: "ideas" });
  console.log("T4 makeTask →", JSON.stringify(body).slice(0, 200));
  taskA = body.task;
  check("T4 leo creates → 201", !!taskA && taskA.title === "Cross-shop idea" && taskA.status === "ideas");
  const { body: pierreBoard } = await api(pierre, "/api/projects/tasks");
  check("T4b pierre sees leo's task (shared persistence)", pierreBoard.tasks.some((t) => t.id === taskA.id));
  const { body: delta } = await api(pierre, `/api/projects/tasks?since=${encodeURIComponent(pierrePreCreateCursor)}`);
  check("T4c delta endpoint returns the new task", delta.tasks.some((t) => t.id === taskA.id));
}

// T5 — assignee + shop validation happens server-side.
{
  const { res } = await api(leo, `/api/projects/tasks/${taskA.id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ version: taskA.version, title: "Cross-shop idea", assigneeId: "00000000-0000-0000-0000-0000000000a3", isCrossShop: true }),
  });
  check("T5 assignee must be a participant → 400", res.status === 400);
  const { res: res2 } = await api(leo, `/api/projects/tasks/${taskA.id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ version: taskA.version, title: "Cross-shop idea", isCrossShop: false, locationIds: ["99999999-9999-9999-9999-999999999999"] }),
  });
  check("T5b location must exist in the org → 400", res2.status === 400);
}

// T6 — pierre edits with the correct version (shared edit OK), then a stale
// version is rejected with the current row (no silent overwrite).
{
  const { body: pierreBoard } = await api(pierre, "/api/projects/tasks");
  const fresh = pierreBoard.tasks.find((t) => t.id === taskA.id);
  const { res, body } = await api(pierre, `/api/projects/tasks/${taskA.id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ version: fresh.version, description: "pierre's notes", hyperlinksFix: "dropped" }),
  });
  check("T6 pierre edit → 200 and version bumped", res.status === 200 && body.task.version === fresh.version + 1);
  check("T6b allowlist drops unknown fields", body.task.description === "pierre's notes" && !("hyperlinksFix" in body.task));
  const { res: res2, body: body2 } = await api(leo, `/api/projects/tasks/${taskA.id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ version: fresh.version, description: "stale write attempt" }),
  });
  const current = body2.current;
  check("T6c stale version → 409 with the current row", res2.status === 409 && current?.description === "pierre's notes");
}

// T7 — moves: empty-column drop (top), reorder within (before/after), and
// filtered append — plus version conflict detection on moves.
{
  const created = [];
  for (let i = 0; i < 3; i += 1) {
    const body = await makeTask(leo, { title: `Reorder me ${i}`, status: "planned", isCrossShop: true });
    created.push(body.task);
  }
  const [t1, t2, t3] = created;
  // t3 before t1
  const { res: r1, body: b1 } = await api(leo, `/api/projects/tasks/${t3.id}/move`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ version: t3.version, status: "planned", mode: "before", afterId: t1.id }),
  });
  check("T7 before-move → ok", r1.status === 200 && !!b1.task);
  const { body: after1 } = await api(leo, "/api/projects/tasks");
  const planned = after1.tasks.filter((t) => t.status === "planned" && !t.archivedAt).sort((a, b) => a.position - b.position);
  check("T7b canonical order is t3,t1,t2", JSON.stringify(planned.map((t) => t.id)) === JSON.stringify([t3.id, t1.id, t2.id]));

  // stale move → 409
  const { res: r2 } = await api(pierre, `/api/projects/tasks/${t3.id}/move`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ version: t3.version, status: "waiting", mode: "append", afterId: null }),
  });
  check("T7c stale move → 409", r2.status === 409);

  // empty-column drop: everything moves to 'done'
  const { body: done0 } = await api(leo, "/api/projects/tasks");
  const t3h = done0.tasks.find((t) => t.id === t3.id);
  const { res: r3, body: b3 } = await api(leo, `/api/projects/tasks/${t3.id}/move`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ version: t3h.version, status: "done", mode: "top", afterId: null }),
  });
  check("T7d empty-column drop → ok", r3.status === 200 && b3.task.status === "done");

  // filtered-append: append never reshuffles the hidden tasks
  const { body: beforeAppend } = await api(leo, "/api/projects/tasks");
  const waitingList = beforeAppend.tasks.filter((t) => t.status === "waiting" && !t.archivedAt);
  const { res: r4 } = await api(leo, `/api/projects/tasks/${t2.id}/move`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ version: t2.version, status: "waiting", mode: "append", afterId: null }),
  });
  const { body: afterAppend } = await api(leo, "/api/projects/tasks");
  const waitingAfter = afterAppend.tasks.filter((t) => t.status === "waiting" && !t.archivedAt).sort((a, b) => a.position - b.position);
  check("T7e append move → ok", r4.status === 200);
  check("T7f append keeps hidden canonical order", waitingAfter.slice(0, waitingList.length).every((t, i) => t.id === waitingList[i].id));
}

// T8 — comments persist and are attributed; activity history records the work.
{
  const { body: board } = await api(pierre, "/api/projects/tasks");
  const withComments = board.tasks.find((t) => t.status !== "done" && !t.archivedAt);
  const { res, body } = await api(pierre, `/api/projects/tasks/${withComments.id}/comments`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ body: "First comment from pierre." }),
  });
  check("T8 pierre comment → 201, attributed", res.status === 201 && body.comment.authorName === "Pierre");
  const { body: detail } = await api(leo, `/api/projects/tasks/${withComments.id}/detail`);
  check("T8b leo sees pierre's comment", detail.comments.some((c) => c.body.startsWith("First comment")));
  check("T8c activity history includes create + comment + edits", detail.activity.length >= 3 && detail.activity.some((a) => a.kind === "comment"));
}

// T9 — archive + restore (overdue exclusion of archived tasks is unit-tested).
{
  const body = await makeTask(leo, { title: "Long overdue", dueDate: "2026-01-01", status: "waiting", isCrossShop: true });
  const arch = await api(leo, `/api/projects/tasks/${body.task.id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ version: body.task.version, archived: true, title: "Long overdue" }),
  });
  check("T9 archive → 200 (archived, no longer overdue)", arch.res.status === 200 && !!arch.body.task.archivedAt);
  const rest = await api(leo, `/api/projects/tasks/${body.task.id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ version: arch.body.task.version, archived: false, title: "Long overdue" }),
  });
  check("T9b restore → 200", rest.res.status === 200 && rest.body.task.archivedAt === null);
}

// T10 — checklist + links persist through the full edit path.
{
  const body = await makeTask(leo, { title: "Checklist task", status: "ideas", isCrossShop: true });
  const checklist = [
    { id: crypto.randomUUID(), label: "Call supplier", done: true },
    { id: crypto.randomUUID(), label: "Send Drive folder", done: false },
  ];
  const links = [{ id: crypto.randomUUID(), label: "Drive", url: "https://drive.google.com/drive/folders/xyz" }];
  const { res, body: saved } = await api(leo, `/api/projects/tasks/${body.task.id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ version: body.task.version, checklist, links }),
  });
  check("T10 checklist + named Drive link persist", res.status === 200 && saved.task.checklist.length === 2 && saved.task.links.some((l) => l.label === "Drive" && l.url.includes("drive.google.com")));
}

console.log(results.join("\n"));
if (fail > 0) {
  console.error(`\n${fail} scenario(s) FAILED`);
  process.exit(1);
}
console.log(`\nALL ${results.length} INTEGRATION SCENARIOS PASSED`);
