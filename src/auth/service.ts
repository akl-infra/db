// [LDB-TG1] The routes the service lane may reach (auth/client.ts's
// `verifyServiceClientRequest`): the three TypeGG donation writes
// (docs/decisions/34-typegg-donations.md), each with the one cap it needs.
// This list IS the exemption from a Discord actor: `requireActorOnWrites`
// (auth/actor.ts) consults it and nothing else, and
// tests/auth/typegg-service-lane.test.ts proves that no other live route
// matches it. Exact method and full-path match; a path parameter is one
// segment of the TypeGG user-id alphabet.
import type { ServiceCap } from "./client";

export interface ServiceRoute {
  method: string;
  /** Hono's route template, for the tests that compare against `app.routes`. */
  template: string;
  path: RegExp;
  cap: ServiceCap;
}

export const SERVICE_ROUTES: readonly ServiceRoute[] = [
  { method: "POST", template: "/v1/typegg/uploads", path: /^\/v1\/typegg\/uploads$/, cap: "typegg:donate" },
  { method: "POST", template: "/v1/typegg/donations", path: /^\/v1\/typegg\/donations$/, cap: "typegg:donate" },
  { method: "DELETE", template: "/v1/typegg/donations/:typeggUserId", path: /^\/v1\/typegg\/donations\/[A-Za-z0-9_-]{1,64}$/, cap: "typegg:donate" },
];

/** The cap a service-lane request to (method, path) needs, or null when the service lane does not reach that route. */
export function serviceCapFor(method: string, path: string): ServiceCap | null {
  for (const r of SERVICE_ROUTES) if (r.method === method.toUpperCase() && r.path.test(path)) return r.cap;
  return null;
}
