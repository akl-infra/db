// TypeGG race-history donations (docs/decisions/34-typegg-donations.md):
// glue only -- no D1 statement here (LDB-W1), every verb lives in
// `core/typegg.ts`. The three writes reach this file only through
// `requireActorOnWrites`'s service lane (`auth/service.ts`): a registered
// client holding `typegg:donate`, signing WITHOUT X-Akl-Actor. Anything
// else that gets past that middleware (a Discord bearer, an acting client)
// is refused by `core/typegg.ts`'s `requireDonor` (LDB-TG1).
import { Hono } from "hono";
import { type AppEnv, platformOf } from "../app";
import type { Bindings } from "../env";
import { badRequest } from "../core/errors";
import { cachePut, conditional, etagFor, RETAIN_SECONDS } from "../core/etag";
import { systemClock, type Clock } from "../core/time";
import * as typegg from "../core/typegg";
import { parseTypeggDonationBody, parseTypeggUploadBody } from "./schemas";

const CACHE_CONTROL = "public, max-age=10";

function resolveNow(env: Bindings): Clock {
  return (env as unknown as { TEST_CLOCK?: Clock }).TEST_CLOCK ?? systemClock;
}

// Test-only, like TEST_RATE_LIMITS: the per-TypeGG-user limit (LDB-TG9), pinned small so a test reaches the 429.
function resolveLimit(env: Bindings): number | undefined {
  return (env as unknown as { TEST_TYPEGG_LIMIT?: number }).TEST_TYPEGG_LIMIT;
}

async function readJson(req: { json(): Promise<unknown> }): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw badRequest("request body must be valid JSON", "/");
  }
}

export const typeggRoute = new Hono<AppEnv>();

function depsOf(c: { env: Bindings }, p: ReturnType<typeof platformOf>): typegg.TypeggDeps {
  const limit = resolveLimit(c.env);
  return { store: p.store, objects: p.typegg, now: resolveNow(c.env), ulid: () => p.ulid(), ...(limit !== undefined ? { limit } : {}) };
}

typeggRoute.post("/v1/typegg/uploads", async (c) => {
  c.header("Cache-Control", "private, no-store");
  const body = parseTypeggUploadBody(await readJson(c.req));
  return c.json(await typegg.createUpload(depsOf(c, platformOf(c)), c.get("actor"), body), 201);
});

typeggRoute.post("/v1/typegg/donations", async (c) => {
  c.header("Cache-Control", "private, no-store");
  const body = parseTypeggDonationBody(await readJson(c.req));
  return c.json({ donation: await typegg.commitDonation(depsOf(c, platformOf(c)), c.get("actor"), body) }, 201);
});

typeggRoute.delete("/v1/typegg/donations/:typeggUserId", async (c) => {
  c.header("Cache-Control", "private, no-store");
  await typegg.withdrawDonation(depsOf(c, platformOf(c)), c.get("actor"), c.req.param("typeggUserId"));
  return c.body(null, 204);
});

// [LDB-TG8] Public list, ETag'd on typegg_head.version, which a trigger moves on every insert, swap and delete of a donation row.
typeggRoute.get("/v1/typegg/donations", async (c) => {
  const store = platformOf(c).store;
  const version = await store.typegg.version();
  const etag = await etagFor(version, { typegg_donations: true });
  const short = await conditional(c, etag, CACHE_CONTROL);
  if (short) return short;
  const res = c.json({ donations: await typegg.listDonations(store) });
  res.headers.set("ETag", etag);
  res.headers.set("Cache-Control", CACHE_CONTROL);
  await cachePut(c, res.clone(), { retainSeconds: RETAIN_SECONDS });
  return res;
});

// A short-lived redirect to the file itself; never cached (the URL inside expires in 5 minutes).
typeggRoute.get("/v1/typegg/donations/:username/:kind", async (c) => {
  c.header("Cache-Control", "no-store");
  const url = await typegg.donationFileUrl(depsOf(c, platformOf(c)), c.req.param("username"), c.req.param("kind"));
  return c.redirect(url, 302);
});
