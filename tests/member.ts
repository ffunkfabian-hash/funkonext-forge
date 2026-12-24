import type { ApiAppResult } from "../apps/api/src/app.js";

type Api = Pick<ApiAppResult, "app" | "platform">;

/** Creates a member and returns the headers of their session. */
export function memberHeaders({ platform }: Pick<Api, "platform">, email = "mitglied@test.local") {
  const password = "Testkonto-Passwort-1";
  const reg = platform.identity.register({ email, password, displayName: "Testmitglied" });
  platform.identity.verifyEmail(reg.devVerificationToken!);
  const { sessionToken, csrfToken } = platform.identity.login({ email, password });
  return { cookie: `fnx_session=${sessionToken}`, "x-csrf-token": csrfToken };
}

/** From now on every `app.inject` of this server comes from a member, unless the request brings a session of its own. */
export function injectAsMember(api: Api): void {
  const session = memberHeaders(api);
  const inject = api.app.inject.bind(api.app) as (options: unknown) => unknown;
  api.app.inject = ((options: { headers?: Record<string, string>; cookies?: unknown }) =>
    inject(options.headers?.cookie || options.cookies ? options : { ...options, headers: { ...session, ...options.headers } })) as typeof api.app.inject;
}
