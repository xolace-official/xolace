/**
 * A customer's one-time purchases, as RevenueCat's REST API v2 lists them
 * (#968): what a credit pack grant is verified against. Server-only: it
 * reads the secret key from the env, so no client may import it.
 *
 * Endpoints (a v2 secret key with `customer_information:purchases:read` and
 * `project_configuration:products:read`):
 * - `GET /v2/projects/{project_id}/customers/{customer_id}/purchases`, paged
 *   by a `next_page` path. Each item's `store_purchase_identifier` is the
 *   store's transaction id, the value the webhook sends as `transaction_id`.
 *   Its `product_id` is RevenueCat's own id ("prod…"), not the store's.
 * - `GET /v2/projects/{project_id}/products/{product_id}`, whose
 *   `store_identifier` is the store product id the catalogue knows.
 */
const API = "https://api.revenuecat.com";
const PAGE_SIZE = 100;
/**
 * ponytail: 5 pages of 100 one-time purchases is far past any real customer.
 * Past it the list is partial (read as complete): a purchase on a later page
 * is never granted. If a real customer gets near it, look a webhook's
 * transaction up by v2's purchase search instead of listing.
 */
const MAX_PAGES = 5;
const NOT_FOUND = 404;

/** One one-time purchase, with only what a grant needs. */
export interface StorePurchase {
	/** Lowercase, as v2 sends them: "production" | "sandbox". */
	environment: string;
	/** The store product identifier, e.g. "xolace_credits_240". */
	productId: string;
	/** "owned" | "refunded". */
	status: string;
	/** Lowercase, as v2 sends them: "app_store", "play_store", "test_store"… */
	store: string;
	transactionId: string;
}

/** RevenueCat couldn't answer, or this deployment can't ask: worth a retry later. */
export class StoreUnavailable extends Error {}

type Fields = Record<string, unknown>;
/** JSON guards for RevenueCat's REST and webhook bodies. */
export const isObject = (value: unknown): value is Fields =>
	typeof value === "object" && value !== null;
export const text = (value: unknown) =>
	typeof value === "string" ? value : "";

/** A listed purchase before its product is looked up. */
type Listed = Omit<StorePurchase, "productId"> & { rcProductId: string };

/** Store ids come back as strings, though v2's samples show a number too. */
const identifier = (value: unknown) =>
	typeof value === "number" ? String(value) : text(value);

function asListed(item: unknown): Listed | null {
	if (!isObject(item)) {
		return null;
	}
	const listed = {
		environment: text(item.environment).toLowerCase(),
		rcProductId: text(item.product_id),
		status: text(item.status).toLowerCase(),
		store: text(item.store).toLowerCase(),
		transactionId: identifier(item.store_purchase_identifier),
	};
	return listed.rcProductId && listed.transactionId ? listed : null;
}

/** How long one request to RevenueCat may take before it counts as unreachable. */
const REQUEST_TIMEOUT_MS = 15_000;

/** One request to v2 with the secret key; throws `StoreUnavailable` if it never answers. */
async function send(
	key: string,
	path: string,
	init: { body?: string; method?: "POST" } = {}
): Promise<Response> {
	try {
		return await fetch(`${API}${path}`, {
			...init,
			headers: {
				Authorization: `Bearer ${key}`,
				...(init.body ? { "Content-Type": "application/json" } : {}),
			},
			signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
		});
	} catch (error) {
		throw new StoreUnavailable(`RevenueCat unreachable: ${String(error)}`, {
			cause: error,
		});
	}
}

/** A GET against v2: the JSON body, or null on a 404. */
async function get(key: string, path: string): Promise<unknown> {
	const res = await send(key, path);
	if (res.status === NOT_FOUND) {
		return null;
	}
	if (!res.ok) {
		throw new StoreUnavailable(`RevenueCat answered ${res.status}`);
	}
	const body: unknown = await res.json().catch(() => undefined);
	if (!isObject(body)) {
		throw new StoreUnavailable("RevenueCat sent an unexpected body");
	}
	return body;
}

/**
 * The one-time purchases RevenueCat holds for `appUserId` (up to
 * `MAX_PAGES` pages of them), each named by
 * its store product identifier; none for a customer it doesn't know, and
 * none whose product it no longer has. Throws `StoreUnavailable` when the
 * keys are unset or RevenueCat fails, so a webhook can ask for a retry.
 */
export async function customerPurchases(
	appUserId: string
): Promise<StorePurchase[]> {
	const key = process.env.REVENUECAT_SECRET_KEY;
	const project = process.env.REVENUECAT_PROJECT_ID;
	if (!(key && project)) {
		throw new StoreUnavailable(
			"REVENUECAT_SECRET_KEY or REVENUECAT_PROJECT_ID is unset"
		);
	}
	const base = `/v2/projects/${encodeURIComponent(project)}`;
	const listed: Listed[] = [];
	let path: string | null =
		`${base}/customers/${encodeURIComponent(appUserId)}` +
		`/purchases?limit=${PAGE_SIZE}`;
	for (let page = 0; path && page < MAX_PAGES; page++) {
		const body = await get(key, path);
		if (body === null) {
			break;
		}
		if (!(isObject(body) && Array.isArray(body.items))) {
			throw new StoreUnavailable("RevenueCat sent an unexpected body");
		}
		for (const item of body.items) {
			const one = asListed(item);
			if (one) {
				listed.push(one);
			}
		}
		path = typeof body.next_page === "string" ? body.next_page : null;
	}

	// One lookup per product, however many times it was bought.
	const storeIds = new Map<string, string>();
	for (const id of new Set(listed.map((l) => l.rcProductId))) {
		const product = await get(
			key,
			`${base}/products/${encodeURIComponent(id)}`
		);
		const storeId = isObject(product) ? text(product.store_identifier) : "";
		if (storeId) {
			storeIds.set(id, storeId);
		}
	}

	const purchases: StorePurchase[] = [];
	for (const { rcProductId, ...rest } of listed) {
		const productId = storeIds.get(rcProductId);
		if (productId) {
			purchases.push({ ...rest, productId });
		}
	}
	return purchases;
}

/** The project's v2 base path and secret key; `StoreUnavailable` when unset. */
function v2Access() {
	const key = process.env.REVENUECAT_SECRET_KEY;
	const id = process.env.REVENUECAT_PROJECT_ID;
	if (!(key && id)) {
		throw new StoreUnavailable(
			"REVENUECAT_SECRET_KEY or REVENUECAT_PROJECT_ID is unset"
		);
	}
	return { base: `/v2/projects/${encodeURIComponent(id)}`, key };
}

/**
 * RevenueCat's own id ("entl…") for the entitlement the app and server call
 * `lookupKey` (e.g. "xolace-plus"): v2 wants it. Throws `StoreUnavailable`
 * when it isn't found or RevenueCat fails.
 */
async function entitlementIdOf(
	key: string,
	base: string,
	lookupKey: string
): Promise<string> {
	let entitlementId = "";
	let path: string | null = `${base}/entitlements?limit=${PAGE_SIZE}`;
	for (let page = 0; path && !entitlementId && page < MAX_PAGES; page++) {
		const listed = await get(key, path);
		const items =
			isObject(listed) && Array.isArray(listed.items) ? listed.items : [];
		const entitlement = items.find(
			(item) => isObject(item) && text(item.lookup_key) === lookupKey
		);
		entitlementId = isObject(entitlement) ? text(entitlement.id) : "";
		path =
			isObject(listed) && typeof listed.next_page === "string"
				? listed.next_page
				: null;
	}
	if (!entitlementId) {
		throw new StoreUnavailable(`RevenueCat has no entitlement "${lookupKey}"`);
	}
	return entitlementId;
}

/**
 * Grants `appUserId` a promotional entitlement until `expiresAt` (#1028),
 * through v2's `POST /customers/{id}/actions/grant_entitlement`.
 *
 * Idempotent when `expiresAt` is: RevenueCat ignores a grant whose end is
 * within two hours of an existing grant of the same entitlement, so a retry
 * with the same end grants nothing more. Throws `StoreUnavailable` when the
 * keys are unset, the entitlement isn't found, or RevenueCat fails.
 *
 * Needs a v2 secret key with `customer_information:customers:read_write`
 * and `project_configuration:entitlements:read`.
 */
export async function grantPromotionalEntitlement(
	appUserId: string,
	lookupKey: string,
	expiresAt: number
): Promise<void> {
	const { base, key } = v2Access();
	const entitlementId = await entitlementIdOf(key, base, lookupKey);
	const res = await send(
		key,
		`${base}/customers/${encodeURIComponent(appUserId)}/actions/grant_entitlement`,
		{
			body: JSON.stringify({
				entitlement_id: entitlementId,
				expires_at: expiresAt,
			}),
			method: "POST",
		}
	);
	if (!res.ok) {
		throw new StoreUnavailable(`RevenueCat answered ${res.status} to a grant`);
	}
}

/**
 * Revokes `appUserId`'s promotional grants of an entitlement (#1031), through
 * v2's `POST /customers/{id}/actions/revoke_granted_entitlement`: every
 * active promotional grant of it ends at once. Store subscriptions aren't
 * promotional grants and stay. A 404 (no such customer) leaves nothing to
 * revoke. Throws `StoreUnavailable` when the keys are unset, the
 * entitlement isn't found, or RevenueCat fails. Needs the same key
 * permissions as `grantPromotionalEntitlement`.
 */
export async function revokePromotionalEntitlement(
	appUserId: string,
	lookupKey: string
): Promise<void> {
	const { base, key } = v2Access();
	const entitlementId = await entitlementIdOf(key, base, lookupKey);
	const res = await send(
		key,
		`${base}/customers/${encodeURIComponent(appUserId)}/actions/revoke_granted_entitlement`,
		{
			body: JSON.stringify({ entitlement_id: entitlementId }),
			method: "POST",
		}
	);
	if (!(res.ok || res.status === NOT_FOUND)) {
		throw new StoreUnavailable(`RevenueCat answered ${res.status} to a revoke`);
	}
}

/** RevenueCat ignores a grant ending within this of one it already gave. */
const SAME_GRANT_MS = 2 * 60 * 60 * 1000;

/** Whether a listed subscription is a promotional grant of `entitlementId` ending about `endsAt`. */
function isGrantEnding(item: unknown, entitlementId: string, endsAt: number) {
	if (!(isObject(item) && text(item.store).toLowerCase() === "promotional")) {
		return false;
	}
	const entitlements =
		isObject(item.entitlements) && Array.isArray(item.entitlements.items)
			? item.entitlements.items
			: [];
	return (
		entitlements.some((e) => isObject(e) && text(e.id) === entitlementId) &&
		[item.ends_at, item.current_period_ends_at].some(
			(end) =>
				typeof end === "number" && Math.abs(end - endsAt) <= SAME_GRANT_MS
		)
	);
}

/**
 * Whether RevenueCat gave `appUserId` a promotional grant of an entitlement
 * ending at `endsAt` (within the two hours it treats as the same grant),
 * running or over: what a grant whose every answer was lost is checked
 * against. Reads v2's `GET /customers/{id}/subscriptions`, where a grant is
 * a subscription of store "promotional". False for a customer RevenueCat
 * doesn't know. Throws `StoreUnavailable` when the keys are unset, the
 * entitlement isn't found, RevenueCat fails, or the list runs past
 * `MAX_PAGES` (no answer, rather than a wrong "no").
 *
 * Needs a v2 secret key with `customer_information:subscriptions:read` and
 * `project_configuration:entitlements:read`.
 */
export async function wasPromotionalEntitlementGranted(
	appUserId: string,
	lookupKey: string,
	endsAt: number
): Promise<boolean> {
	const { base, key } = v2Access();
	const entitlementId = await entitlementIdOf(key, base, lookupKey);
	let path: string | null =
		`${base}/customers/${encodeURIComponent(appUserId)}` +
		`/subscriptions?limit=${PAGE_SIZE}`;
	for (let page = 0; path && page < MAX_PAGES; page++) {
		const body = await get(key, path);
		if (body === null) {
			return false;
		}
		if (!(isObject(body) && Array.isArray(body.items))) {
			throw new StoreUnavailable("RevenueCat sent an unexpected body");
		}
		if (body.items.some((item) => isGrantEnding(item, entitlementId, endsAt))) {
			return true;
		}
		path = typeof body.next_page === "string" ? body.next_page : null;
	}
	if (path) {
		throw new StoreUnavailable("RevenueCat lists too many subscriptions");
	}
	return false;
}
