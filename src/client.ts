/**
 * Minimal, spend-capped client for the HivemindOS SuperAgent API.
 *
 * This module intentionally has NO `@elizaos/core` import (and no other
 * dependencies) so the safety logic can be unit-tested with plain
 * `node:test` and reused outside ElizaOS.
 *
 * Safety defaults (enforced in code, not just documented):
 * - The API key comes from the caller (in the plugin: `runtime.getSetting`
 *   or the `HIVEMINDOS_API_KEY` environment variable). It is never
 *   hardcoded, logged, or included in error messages.
 * - Every request carries the app attribution header
 *   `x-hivemindos-app: app_7d7e5aafd321`.
 * - Paid (invoke) calls require an explicit estimated cost and are refused
 *   *before any network traffic* if they would exceed the spend cap.
 *   The cap comes from `HIVEMINDOS_MAX_SPEND_CREDITS` and defaults to 0,
 *   i.e. paid calls are blocked until the operator opts in with a number.
 * - Wallet / trading / swap / top-up style services are refused outright.
 *   This package is for read/research/memory style capabilities only.
 * - Mutations send a unique `Idempotency-Key`, per the SuperAgent API docs.
 */

export const APP_HEADER_NAME = "x-hivemindos-app";
export const APP_HEADER_VALUE = "app_7d7e5aafd321";
export const DEFAULT_BASE_URL = "https://api.hivemindos.app/v1";

/**
 * Substrings that mark a service/operation as money-moving. Refused always.
 * Deliberately conservative: e.g. "sign" also matches "signal". A false
 * refusal is acceptable; a missed money-moving operation is not.
 */
export const BLOCKED_MARKERS = [
  "wallet",
  "trade",
  "trading",
  "swap",
  "top-up",
  "topup",
  "transfer",
  "sign",
  "x402",
  "credits.x402",
  "payment",
] as const;

/** Raised before any network call when a call would exceed the cap. */
export class SpendCapExceeded extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SpendCapExceeded";
  }
}

/** Raised for wallet/trading/swap/top-up style operations. */
export class BlockedOperation extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BlockedOperation";
  }
}

/** Raised when no API key is available from settings/environment. */
export class MissingApiKey extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MissingApiKey";
  }
}

export type EnvLike = Record<string, string | undefined>;

/** Read the spend cap (in Agent Credits). Default 0 = paid calls off. */
export function spendCapFromEnv(env: EnvLike = process.env): number {
  const raw = (env.HIVEMINDOS_MAX_SPEND_CREDITS ?? "0").trim();
  if (!/^\d+$/.test(raw)) {
    throw new Error(
      "HIVEMINDOS_MAX_SPEND_CREDITS must be a whole number of credits >= 0",
    );
  }
  return Number.parseInt(raw, 10);
}

export function checkNotBlocked(serviceId: string, operationId = ""): void {
  const haystack = `${serviceId} ${operationId}`.toLowerCase();
  for (const marker of BLOCKED_MARKERS) {
    if (haystack.includes(marker)) {
      throw new BlockedOperation(
        `Refusing money-moving operation: ${serviceId}/${operationId}. ` +
          "This package never performs wallet, trading, swap, signing, " +
          "or top-up actions.",
      );
    }
  }
}

/** Tracks estimated spend for this process against a hard cap. */
export class SpendLedger {
  readonly capCredits: number;
  spentCredits = 0;

  constructor(capCredits: number) {
    if (!Number.isInteger(capCredits) || capCredits < 0) {
      throw new Error("capCredits must be a whole number >= 0");
    }
    this.capCredits = capCredits;
  }

  get remainingCredits(): number {
    return this.capCredits - this.spentCredits;
  }

  /** Reserve an estimated cost, or throw before any network call. */
  authorize(estimatedCostCredits: number): void {
    if (
      estimatedCostCredits === undefined ||
      estimatedCostCredits === null ||
      !Number.isInteger(estimatedCostCredits) ||
      estimatedCostCredits < 0
    ) {
      throw new Error(
        "estimatedCostCredits is required and must be a whole number >= 0; " +
          "check GET /pricing first and pass the quoted cost.",
      );
    }
    if (estimatedCostCredits === 0) {
      return;
    }
    if (this.spentCredits + estimatedCostCredits > this.capCredits) {
      throw new SpendCapExceeded(
        `Refused before sending: estimated ${estimatedCostCredits} ` +
          `credits would exceed cap ${this.capCredits} ` +
          `(already reserved ${this.spentCredits}). ` +
          "Raise HIVEMINDOS_MAX_SPEND_CREDITS explicitly to allow more.",
      );
    }
    this.spentCredits += estimatedCostCredits;
  }
}

export interface TransportResponse {
  status: number;
  payload: Record<string, unknown>;
}

/** Injectable transport, primarily for offline tests. */
export type Transport = (
  method: string,
  url: string,
  headers: Record<string, string>,
  body: string | null,
) => Promise<TransportResponse>;

async function fetchTransport(
  method: string,
  url: string,
  headers: Record<string, string>,
  body: string | null,
): Promise<TransportResponse> {
  const response = await fetch(url, {
    method,
    headers,
    body: body ?? undefined,
    signal: AbortSignal.timeout(60_000),
  });
  let payload: Record<string, unknown> = {};
  try {
    const parsed: unknown = await response.json();
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      payload = parsed as Record<string, unknown>;
    }
  } catch {
    payload = {};
  }
  return { status: response.status, payload };
}

export interface HivemindOSClientOptions {
  /** Injected in-process (plugin settings / tests). Falls back to env. */
  apiKey?: string;
  baseUrl?: string;
  /** Falls back to HIVEMINDOS_MAX_SPEND_CREDITS, default 0. */
  maxSpendCredits?: number;
  transport?: Transport;
  env?: EnvLike;
}

export interface InvokeOptions {
  /** Quoted cost in Agent Credits. Required; checked pre-network. */
  estimatedCostCredits: number;
  idempotencyKey?: string;
}

/** Thin SuperAgent API client with a hard, code-enforced spend cap. */
export class HivemindOSClient {
  readonly baseUrl: string;
  readonly ledger: SpendLedger;
  readonly #apiKey: string;
  readonly #transport: Transport;

  constructor(options: HivemindOSClientOptions = {}) {
    const env = options.env ?? process.env;
    // Key from settings/environment only. It is never read from a file
    // in this package, and never logged or echoed in errors.
    const apiKey = options.apiKey ?? env.HIVEMINDOS_API_KEY;
    if (!apiKey) {
      throw new MissingApiKey(
        "Set HIVEMINDOS_API_KEY in the agent settings/environment. " +
          "Never hardcode it or commit it to a repository.",
      );
    }
    this.#apiKey = apiKey;
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    const cap = options.maxSpendCredits ?? spendCapFromEnv(env);
    this.ledger = new SpendLedger(cap);
    this.#transport = options.transport ?? fetchTransport;
  }

  buildHeaders(idempotencyKey?: string): Record<string, string> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.#apiKey}`,
      "Content-Type": "application/json",
      [APP_HEADER_NAME]: APP_HEADER_VALUE,
    };
    if (idempotencyKey) {
      headers["Idempotency-Key"] = idempotencyKey;
    }
    return headers;
  }

  async #request(
    method: string,
    path: string,
    body?: Record<string, unknown>,
    idempotencyKey?: string,
  ): Promise<Record<string, unknown>> {
    const url = `${this.baseUrl}/${path.replace(/^\/+/, "")}`;
    const data = body !== undefined ? JSON.stringify(body) : null;
    const { status, payload } = await this.#transport(
      method,
      url,
      this.buildHeaders(idempotencyKey),
      data,
    );
    if (status >= 400 || payload.ok === false) {
      // Never echo the key; surface only the server's error text.
      const serverError =
        typeof payload.error === "string" ? payload.error : "unknown error";
      throw new Error(`SuperAgent API error (HTTP ${status}): ${serverError}`);
    }
    return payload;
  }

  // --- free / read-only helpers (no spend authorization needed) ---

  async listCapabilities(serviceId: string): Promise<Record<string, unknown>> {
    checkNotBlocked(serviceId);
    return this.#request(
      "GET",
      `/capabilities/${encodeURIComponent(serviceId)}`,
    );
  }

  async pricing(): Promise<Record<string, unknown>> {
    return this.#request("GET", "/pricing");
  }

  async creditsBalance(): Promise<Record<string, unknown>> {
    return this.#request("GET", "/credits/balance");
  }

  // --- paid invoke: blocked ops refused first, cap checked pre-network ---

  async invoke(
    serviceId: string,
    operationId: string,
    input: Record<string, unknown> = {},
    options: InvokeOptions,
  ): Promise<Record<string, unknown>> {
    checkNotBlocked(serviceId, operationId);
    // Throws SpendCapExceeded before any network traffic.
    this.ledger.authorize(options?.estimatedCostCredits);
    // maxCredits is the server-enforced per-call ceiling from the live
    // OpenAPI ServiceInvocation schema: the call runs only when its
    // up-front price fits, else 409 and nothing is charged.
    // Belt and braces with the client-side ledger above.
    const body = {
      operationId,
      input: input ?? {},
      maxCredits: options.estimatedCostCredits,
    };
    return this.#request(
      "POST",
      `/services/${encodeURIComponent(serviceId)}/invoke`,
      body,
      options.idempotencyKey ??
        `elizaos-hivemindos-${globalThis.crypto.randomUUID()}`,
    );
  }
}
