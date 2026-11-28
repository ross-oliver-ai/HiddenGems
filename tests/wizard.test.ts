// The Add item wizard: the keypad and step rules (pure), and saving a new item (database).
import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { dbSkipReason, pointAppAtTestDatabase, resetAndMigrate } from "./helpers/testdb";
import { dateLabel, dayBefore, pressKey, priceLabel, priceStepSave, QUICK_PRICES } from "@/lib/wizard";
import { UNTITLED_NAME } from "@/lib/ai-rules";

const type = (keys: string[], start = "") => keys.reduce((p, k) => pressKey(p, k), start);

describe("price keypad", () => {
  it("builds an amount from digits and a point", () => assert.equal(type(["2", ".", "5", "0"]), "2.50"));
  it("starts '0.' when the point is pressed first", () => assert.equal(type(["."]), "0."));
  it("allows only one point", () => assert.equal(type(["1", ".", ".", "5"]), "1.5"));
  it("stops at two decimals", () => assert.equal(type(["1", ".", "2", "5", "9"]), "1.25"));
  it("stops at six characters", () => assert.equal(type(["1", "2", "3", "4", "5", "6", "7"]), "123456"));
  it("doesn't keep a stray leading zero", () => assert.equal(type(["0", "0", "7"]), "7"));
  it("rubs out one character at a time, and is fine on empty", () => {
    assert.equal(type(["del"], "2.5"), "2.");
    assert.equal(type(["del"], ""), "");
  });
  it("ignores anything that isn't a key", () => assert.equal(pressKey("3", "x"), "3"));
  it("has quick prices that are plain pounds", () => assert.deepEqual(QUICK_PRICES, [1, 2, 3, 5, 8, 10]));
});

describe("price and date labels", () => {
  it("shows pounds with two decimals", () => {
    assert.equal(priceLabel(""), "£0.00");
    assert.equal(priceLabel("5"), "£5.00");
    assert.equal(priceLabel("2.5"), "£2.50");
    assert.equal(priceLabel("."), "£0.00");
  });
  it("steps back a day across month and year ends", () => {
    assert.equal(dayBefore("2026-11-28"), "2026-11-27");
    assert.equal(dayBefore("2026-03-01"), "2026-02-28");
    assert.equal(dayBefore("2027-01-01"), "2026-12-31");
  });
  it("says Today, Yesterday, or the date", () => {
    assert.equal(dateLabel("2026-11-28", "2026-11-28"), "Today");
    assert.equal(dateLabel("2026-11-27", "2026-11-28"), "Yesterday");
    assert.equal(dateLabel("2026-11-02", "2026-11-28"), "2 Nov 2026");
  });
});

describe("what 'Save and add next' does on the price step", () => {
  const base = { uploading: false, working: false, hasPhoto: true, name: "" };
  it("waits while the item photo is still uploading", () => assert.equal(priceStepSave({ ...base, uploading: true, working: true }), "wait"));
  it("saves now and lets the AI finish when it is still reading", () => assert.equal(priceStepSave({ ...base, working: true }), "later"));
  it("saves as it stands when the AI has finished and there is a name", () => assert.equal(priceStepSave({ ...base, name: "Barbour jacket" }), "now"));
  it("shows the review screen when the AI has finished with no name", () => assert.equal(priceStepSave(base), "review"));
  it("treats a blank name as no name", () => assert.equal(priceStepSave({ ...base, name: "   " }), "review"));
});

describe("saving a new item from the wizard (database)", { skip: dbSkipReason }, () => {
  let dbm: typeof import("@/db");
  let save: typeof import("@/lib/new-item").saveNewItem;
  let userId = 0;
  let otherId = 0;
  const BLOB = "https://abc123.public.blob.vercel-storage.com/items/photo.jpg";
  const form = (o: Record<string, string>) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries({ name: "Barbour jacket", buyPrice: "4.50", boughtAt: "2026-11-01", ...o })) if (v !== undefined) fd.set(k, v);
    return fd;
  };
  const row = async (id: number) => (await dbm.pool.query("select * from items where id=$1", [id])).rows[0];

  before(async () => {
    const url = pointAppAtTestDatabase();
    await resetAndMigrate(url);
    dbm = await import("@/db");
    save = (await import("@/lib/new-item")).saveNewItem;
  });
  after(async () => { await dbm?.pool.end(); });
  beforeEach(async () => {
    await dbm.pool.query("truncate users restart identity cascade");
    userId = (await dbm.pool.query("insert into users (email, name, password_hash) values ('a@example.com','A','x') returning id")).rows[0].id;
    otherId = (await dbm.pool.query("insert into users (email, name, password_hash) values ('b@example.com','B','x') returning id")).rows[0].id;
  });

  it("saves a typed item with a name and price, not flagged", async () => {
    const r = await save(userId, form({}), true);
    assert.ok(r.ok);
    assert.equal(r.finishWithAi, false);
    assert.equal(r.flagged, false);
    const i = await row(r.id);
    assert.equal(i.name, "Barbour jacket");
    assert.equal(i.status, "bought");
    assert.equal(i.ai_check, false);
    assert.equal(i.user_id, userId);
  });

  it("saves with no name as 'Untitled item' when the AI is to finish it from a photo", async () => {
    const r = await save(userId, form({ name: "", aiPending: "1", photoUrl: BLOB }), true);
    assert.ok(r.ok && r.finishWithAi && r.flagged);
    const i = await row(r.id);
    assert.equal(i.name, UNTITLED_NAME);
    assert.equal(i.photo_url, BLOB);
    assert.equal(i.ai_check, true);
  });

  it("needs a name when there is nothing for the AI to finish", async () => {
    const extras: Record<string, string>[] = [{}, { aiPending: "1" }, { aiPending: "1", photoUrl: "https://example.com/x.jpg" }];
    for (const extra of extras) {
      const r = await save(userId, form({ name: "", ...extra }), true);
      assert.deepEqual(r, { ok: false, error: "Give the item a name." });
    }
    assert.equal((await dbm.pool.query("select count(*)::int n from items")).rows[0].n, 0);
  });

  it("doesn't leave it to the AI when the AI is off for that person", async () => {
    const withName = await save(userId, form({ aiPending: "1", photoUrl: BLOB }), false);
    assert.ok(withName.ok && !withName.finishWithAi && !withName.flagged);
    const noName = await save(userId, form({ name: "", aiPending: "1", photoUrl: BLOB }), false);
    assert.ok(!noName.ok);
  });

  it("flags 'Check details' when AI answers were saved without being looked at", async () => {
    const r = await save(userId, form({ aiUnreviewed: "1", photoUrl: BLOB }), true);
    assert.ok(r.ok && r.flagged && !r.finishWithAi);
    assert.equal((await row(r.id)).ai_check, true);
    const off = await save(userId, form({ aiUnreviewed: "1" }), false);
    assert.ok(off.ok && !off.flagged);
  });

  it("only keeps photos that are in our own storage", async () => {
    const r = await save(userId, form({ photoUrl: "https://evil.example.com/x.jpg" }), true);
    assert.ok(r.ok);
    assert.equal((await row(r.id)).photo_url, null);
  });

  it("checks the price and the date", async () => {
    assert.deepEqual(await save(userId, form({ buyPrice: "" }), true), { ok: false, error: "Enter what you paid (0 if it was free)." });
    assert.deepEqual(await save(userId, form({ buyPrice: "abc" }), true), { ok: false, error: "Enter what you paid (0 if it was free)." });
    assert.deepEqual(await save(userId, form({ boughtAt: "" }), true), { ok: false, error: "Choose the date you bought it." });
    assert.deepEqual(await save(userId, form({ boughtAt: "2999-01-01" }), true), { ok: false, error: "The buy date can't be in the future." });
    assert.equal((await save(userId, form({ buyPrice: "0" }), true)).ok, true);
  });

  it("keeps details that were filled in, and drops a condition that isn't one of ours", async () => {
    const r = await save(userId, form({ brand: "Barbour", size: "UK 12", notes: "Small mark on cuff", condition: "Very good" }), true);
    assert.ok(r.ok);
    const i = await row(r.id);
    assert.equal(i.brand, "Barbour");
    assert.equal(i.size, "UK 12");
    assert.equal(i.notes, "Small mark on cuff");
    assert.equal(i.condition, "Very good");
    const bad = await save(userId, form({ condition: "Mint-ish" }), true);
    assert.ok(bad.ok);
    assert.equal((await row(bad.id)).condition, null);
  });

  it("creates a new place, matches an existing one whatever its capitalisation, and shows a hidden one again", async () => {
    const a = await save(userId, form({ shop: "Sunday car boot" }), true);
    const b = await save(userId, form({ shop: "sunday CAR boot" }), true);
    assert.ok(a.ok && b.ok);
    assert.equal((await row(a.id)).shop_id, (await row(b.id)).shop_id);
    assert.equal((await dbm.pool.query("select count(*)::int n from shops where user_id=$1 and lower(name)='sunday car boot'", [userId])).rows[0].n, 1);
    await dbm.pool.query("update shops set archived=true where user_id=$1", [userId]);
    const c = await save(userId, form({ shop: "Sunday car boot" }), true);
    assert.ok(c.ok);
    assert.equal((await dbm.pool.query("select archived from shops where id=$1", [(await row(c.id)).shop_id])).rows[0].archived, false);
  });

  it("never touches another person's places", async () => {
    await dbm.pool.query("insert into shops (user_id, name) values ($1,'Oxfam')", [otherId]);
    const r = await save(userId, form({ shop: "Oxfam" }), true);
    assert.ok(r.ok);
    const shop = (await dbm.pool.query("select user_id from shops where id=$1", [(await row(r.id)).shop_id])).rows[0];
    assert.equal(shop.user_id, userId);
  });

  it("leaves the place empty when none is given", async () => {
    const r = await save(userId, form({}), true);
    assert.ok(r.ok);
    assert.equal((await row(r.id)).shop_id, null);
  });
});
