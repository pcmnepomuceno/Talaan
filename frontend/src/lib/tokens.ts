// Personal access token calls (Account). The plain token is only ever in the createToken response:
// callers keep it in component state and nowhere else (no cache.ts, no web storage, no URL).
import { request } from "./http";
import type { TokenStatus } from "./types";

export type TokenScope = "suggestions:write" | "export:read";

// Field names match the API (app/auth/schemas.py ApiTokenItem). Never the token or its hash.
export type ApiToken = {
  id: number;
  name: string;
  last4: string;
  scopes: TokenScope[];
  created_at: string;
  expires_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
  status: TokenStatus;
};

export type CreatedToken = ApiToken & { token: string };

export type CreateTokenInput = { name: string; scopes: TokenScope[]; expires_in_days: 30 | 90 | 365; password: string };

// A 403 is returned as an ApiError so the form can tell a wrong password (detail "Incorrect password.")
// from the Origin check; 401 still redirects.
export const listTokens = async () => (await request<{ items: ApiToken[] }>("/api/v1/tokens")).items;

export const createToken = (input: CreateTokenInput) => request<CreatedToken>("/api/v1/tokens", { method: "POST", body: input });

export const revokeToken = (id: number) => request(`/api/v1/tokens/${id}`, { method: "DELETE" });
