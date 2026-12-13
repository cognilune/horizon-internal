import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./fixture";
import { overview, table, detail, search } from "../lib/analytics";
import { parseFilters, resources } from "../lib/filters";
let db: Awaited<ReturnType<typeof fixture>>;
const now = new Date("2026-10-22T12:00:00Z");
const filters = (extra: Record<string, string> = {}) =>
  parseFilters(new URLSearchParams({ period: "30d", ...extra }), now);
before(async () => {
  db = await fixture();
});
after(async () => {
  await db?.pg.close();
});
test("overview reconciles wallets, reservations and provider-confirmed payments", async () => {
  const data = await overview(db.query, filters());
  assert.equal(data.summary.users, 3);
  assert.equal(data.summary.active_users, 2);
  assert.equal(data.summary.projects, 2);
  assert.equal(data.summary.published_websites, 1);
  assert.equal(
    data.summary.credits,
    9,
    "3 recorded + 2 unrecorded committed + 4 recorded; exclude reserved/refunded",
  );
  assert.equal(
    data.summary.gross,
    0,
    "Exclude unknown-mode historic receipts from live INR revenue",
  );
  assert.equal(
    data.summary.remaining,
    42,
    "Exclude expired plan credits; no duplicate account wallet",
  );
  assert.equal(data.summary.active_subscriptions, 1);
  assert.equal(data.summary.unverified, 1);
  assert.equal(data.summary.mrr, null);
  assert.equal(data.summary.refunds, null);
  assert.equal(data.summary.allocated, null);
  assert.equal(
    data.series.reduce((sum, r) => sum + Number(r.credits), 0),
    9,
  );
  assert.equal(
    data.series.reduce((sum, r) => sum + Number(r.revenue), 0),
    0,
  );
  const ledger = await table(db.query, "credits", filters());
  assert.equal(
    ledger.rows.reduce((n, r) => n + Number(r.credits), 0),
    9,
  );
});
test("resource queries, search, scope and detail work against PostgreSQL", async () => {
  for (const resource of resources) {
    const result = await table(db.query, resource, filters(), {
      allDates: true,
    });
    assert.ok(Array.isArray(result.rows), resource);
  }
  const scoped = await overview(
    db.query,
    filters({ workspace: "w1", project: "p1" }),
  );
  assert.equal(scoped.summary.credits, 5);
  assert.equal(scoped.summary.gross, 0, "Project revenue is not allocated");
  const result = await detail(db.query, "users", "alice", filters());
  assert.equal(result.record.name, "Alice Test");
  const projects = await table(db.query, "projects", filters(), { allDates: true });
  assert.match(String(projects.rows[0].website_url), /^\/api\/admin\/project-preview\//);
  assert.equal((await search(db.query, "studio"))[0].kind, "projects");
  const empty = await table(db.query, "users", filters({ q: "' OR 1=1 --" }));
  assert.equal(empty.total, 0);
});
test("date boundaries are half-open; comparisons use equal prior durations", async () => {
  const data = await overview(
    db.query,
    filters({ period: "custom", start: "2026-10-20", end: "2026-10-20" }),
  );
  assert.equal(data.summary.credits, 3);
  assert.equal(data.series.length, 1);
  const weekly = await overview(db.query, filters({ granularity: "week" }));
  assert.equal(
    weekly.series.reduce((n, r) => n + Number(r.credits), 0),
    9,
  );
});
test("historical paid plan filtering is independent of current workspace plan", async () => {
  const result = await table(
    db.query,
    "payments",
    filters({ plan: "account:starter" }),
  );
  assert.equal(result.total, 2);
});
test("only verified purchasers count as ever purchased", async () => {
  const data = await overview(db.query, filters());
  const plan = data.purchases.find((p) => p.key === "workspace:business");
  assert.equal(plan?.ever_purchased, 0);
});
test("workspace subscription rows use the latest provider status", async () => {
  await db.pg.exec("BEGIN");
  try {
    await db.pg.exec(`INSERT INTO customer_workspaces
      (id,name,owner_user_id,plan_code,billing_interval,status,daily_limit,daily_remaining,last_refill_on,subscription_credits,topup_credits,free_credits_until,plan_started_at,plan_expires_at,created_at,updated_at)
      VALUES ('w3','Older paid workspace','alice','business','monthly','active',5,5,'2026-10-22',120,0,NULL,'2026-10-01','2026-12-01','2026-10-01','2026-10-21')`);
    const result = await table(db.query, "subscriptions", filters(), {
      allDates: true,
    });
    const active = result.rows.find((row) => row.id === "w1");
    const paused = result.rows.find((row) => row.id === "w2");
    const entitlement = result.rows.find((row) => row.id === "w3");
    assert.equal(active?.status, "active");
    assert.equal(active?.provider_subscription_status, "active");
    assert.equal(active?.subscription_display_status, "active");
    assert.equal(active?.subscription_kind, "Provider subscription");
    assert.equal(active?.provider_subscription_id, "provider-sub-1");
    assert.equal(paused?.status, "expired");
    assert.equal(paused?.provider_subscription_status, "paused");
    assert.equal(entitlement?.status, "active");
    assert.equal(entitlement?.provider_subscription_status, null);
    assert.equal(entitlement?.subscription_display_status, "active_entitlement");
    assert.equal(entitlement?.subscription_kind, "Plan entitlement");
  } finally {
    await db.pg.exec("ROLLBACK");
  }
});
test("a source paid flag without provider confirmation is never displayed as paid", async () => {
  const result = await table(
    db.query,
    "payments",
    filters({ status: "unverified" }),
  );
  assert.equal(result.total, 1);
  assert.equal(result.rows[0].recorded_status, "paid");
  assert.equal(result.rows[0].verified, false);
});
test("deleted records remain inspectable; old creation cohorts do not masquerade as empty detail", async () => {
  const data = await detail(db.query, "projects", "deleted", filters());
  assert.equal(data.record.status, "deleted");
  const all = await table(
    db.query,
    "users",
    filters({ page: "999", pageSize: "10" }),
    { allDates: true },
  );
  assert.equal(all.page, 1);
});
test("workspace scopes retain member-created projects and charge the correct wallet owner", async () => {
  await db.pg.exec("BEGIN");
  try {
    await db.pg
      .exec(`INSERT INTO ai_projects VALUES ('member-project','bob','w1',NULL,'Member creation','2026-10-20','2026-10-21',NULL);
   INSERT INTO customer_credit_usage VALUES (9,'bob','bob','member-project',NULL,'Member creation','Build',7,'2026-10-21','build','{}');`);
    const workspace = await overview(db.query, filters({ workspace: "w1" }));
    assert.equal(workspace.summary.credits, 12);
    assert.equal(workspace.summary.projects, 2);
    const project = await overview(
      db.query,
      filters({ project: "member-project" }),
    );
    assert.equal(project.summary.credits, 7);
    const ledger = await table(
      db.query,
      "credits",
      filters({ project: "member-project" }),
    );
    assert.equal(ledger.rows[0].user_id, "alice");
    assert.equal(ledger.rows[0].actor_id, "bob");
  } finally {
    await db.pg.exec("ROLLBACK");
  }
});
test("confirmed payment data wins over a pending duplicate in the other billing generation", async () => {
  await db.pg.exec("BEGIN");
  try {
    await db.pg.exec(
      `INSERT INTO customer_workspace_payments VALUES ('confirmed-workspace','w2','bob','business','monthly',149900,'paid','order2','provider2','2026-10-02','2026-10-02');`,
    );
    const result = await overview(db.query, filters());
    assert.equal(result.summary.gross, 0);
    assert.equal(result.summary.pending, 0);
  } finally {
    await db.pg.exec("ROLLBACK");
  }
});
test("duplicate ledger writes for one reservation count once", async () => {
  await db.pg.exec("BEGIN");
  try {
    await db.pg.exec(
      `INSERT INTO customer_credit_usage VALUES (10,'alice','alice','p1','c1','Brand studio','Build',3,'2026-10-21','build','{"reservationId":"r1"}');`,
    );
    const result = await overview(db.query, filters());
    assert.equal(result.summary.credits, 9);
    assert.equal(result.summary.operations, 3);
  } finally {
    await db.pg.exec("ROLLBACK");
  }
});
test("credit ledger combines matching usage and shows the summed credits once", async () => {
  await db.pg.exec("BEGIN");
  try {
    await db.pg.exec(`
      INSERT INTO customer_credit_usage VALUES
       (11,'alice','alice','p1','c1','Brand studio','Build',1,'2026-10-21 08:00:00Z','build','{}'),
       (12,'alice','alice','deleted',NULL,'Deleted project','Build',1,'2026-10-21 09:00:00Z','build','{}');
    `);
    const ledger = await table(db.query, "credits", filters({ workspace: "w1", status: "build" }));
    assert.equal(ledger.total, 1);
    assert.equal(ledger.rows[0].credits, 5);
    assert.equal(ledger.rows[0].events, 3);
    assert.equal(ledger.rows[0].project, "2 projects");
  } finally {
    await db.pg.exec("ROLLBACK");
  }
});
test("numeric sorting, membership roles and literal wildcard searches preserve report semantics", async () => {
  const result = await table(
    db.query,
    "users",
    filters({ sort: "credits_used", direction: "desc" }),
    { allDates: true },
  );
  assert.equal(result.rows[0].id, "alice");
  assert.equal(
    (
      await table(db.query, "members", filters({ status: "editor" }), {
        allDates: true,
      })
    ).rows[0].user_id,
    "bob",
  );
  assert.equal(
    (await table(db.query, "users", filters({ q: "%" }), { allDates: true }))
      .total,
    0,
  );
});


test("Starter paid access is separate from a future mandate and never invents daily credits", async () => {
  await db.pg.exec("BEGIN");
  try {
    await db.pg.exec(`INSERT INTO customer_workspaces
      (id,name,owner_user_id,plan_code,billing_interval,status,daily_limit,daily_remaining,last_refill_on,subscription_credits,topup_credits,free_credits_until,plan_started_at,plan_expires_at,created_at,updated_at)
      VALUES ('starter-test','Starter workspace','alice','starter','monthly','active',5,5,'2026-10-21',15,10,'2026-11-01','2026-10-21','2026-11-21','2026-10-21','2026-10-21');
      INSERT INTO customer_workspace_subscriptions(id,workspace_id,owner_user_id,provider_subscription_id,plan_code,workspace_plan_code,billing_interval,status,created_at)
      VALUES('starter-sub','starter-test','alice','future-mandate','lite','starter','monthly','created','2026-10-21');`);
    const f=filters({workspace:'starter-test',plan:'workspace:starter'});
    const result=await table(db.query,'subscriptions',f,{allDates:true});
    assert.equal(result.total,1);
    const row=result.rows[0];
    assert.equal(row.status,'active');
    assert.equal(row.provider_subscription_status,'created');
    assert.equal(row.plan_allowance,15);
    assert.equal(Number(row.daily_limit),0);
    assert.equal(row.daily_remaining,0);
    assert.equal(row.plan_balance,15);
    assert.equal(row.topup_balance,10);
    assert.equal(row.remaining,25);
    assert.equal((await overview(db.query,f)).summary.active_subscriptions,1);
    await db.pg.exec(`INSERT INTO customer_payments VALUES('starter-captured','alice','{"workspace_id":"starter-test"}','lite','plan','monthly',366,'USD','paid','starter-order','starter-payment','2026-10-21','2026-10-21')`);
    const purchases=await table(db.query,'payments',f,{allDates:true});assert.equal(purchases.total,1);assert.equal(purchases.rows[0].plan,'workspace:starter');
    const stats=(await overview(db.query,f)).purchases.find(r=>r.key==='workspace:starter');assert.equal(stats?.ever_purchased,1);assert.equal(stats?.gross,0,'Never mix USD or test receipts into INR gross');
    const expired=await table(db.query,'subscriptions',parseFilters(new URLSearchParams({workspace:'starter-test'}),new Date('2026-12-01')),{allDates:true});
    assert.equal(expired.rows[0].status,'expired');
    assert.equal(expired.rows[0].plan_balance,0);
    assert.equal(expired.rows[0].remaining,10,'Purchased credits survive plan expiry');
  } finally { await db.pg.exec('ROLLBACK'); }
});
