/**
 * A customer's one-time purchases, as RevenueCat's REST API v2 lists them
 * (#968): what a credit pack grant is verified against. Server-only: it
 * reads the secret key from the env, so no client may import it.
 *
 * Endpoint: `GET /v2/projects/{project_id}/customers/{customer_id}/purchases`
 * (permission `customer_information:purchases:read`, a v2 secret key). Each
 * item's `store_purchase_identifier` is the store's transaction id, the
 * same value the webhook sends as `transaction_id`.
 */

const API = "https://api.revenuecat.com";
const PAGE_SIZE = 100;
// ponytail: 5 pages of 100 one-time purchases is far past any real customer.
const MAX_PAGES = 5;
const NOT_FOUND = 404;

/** One one-time purchase, with only what a grant needs. */
export type StorePurchase = {
	productId: string;
	transactionId: string;
	/** Lowercase, as v2 sends them: "production" | "sandbox". */
	environment: string;
	/** Lowercase, as v2 sends them: "app_store", "play_store", "test_store"… */
	store: string;
	/** "owned" | "refunded". */
	status: string;
};

/** RevenueCat couldn't answer, or this deployment can't ask: worth a retry later. */
export class StoreUnavailable extends Error {}

type Fields = Record<string, unknown>;
/** JSON guards for RevenueCat's REST and webhook bodies. */
export const isObject = (value: unknown): value is Fields =>
	typeof value === "object" && value !== null;
export const text = (value: unknown) =>
	typeof value === "string" ? value : "";

function asPurchase(item: unknown): StorePurchase | null {
	if (!isObject(item)) {
		return null;
	}
	const purchase = {
		environment: text(item.environment).toLowerCase(),
		productId: text(item.product_id),
		status: text(item.status).toLowerCase(),
		store: text(item.store).toLowerCase(),
		transactionId: text(item.store_purchase_identifier),
	};
	return purchase.productId && purchase.transactionId ? purchase : null;
}

/**
 * Every one-time purchase RevenueCat holds for `appUserId`; none for a
 * customer it doesn't know. Throws `StoreUnavailable` when the keys are
 * unset or RevenueCat fails, so a webhook can ask for a retry.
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
	const purchases: StorePurchase[] = [];
	let path: string | null =
		`/v2/projects/${encodeURIComponent(project)}/customers/` +
		`${encodeURIComponent(appUserId)}/purchases?limit=${PAGE_SIZE}`;
	for (let page = 0; path && page < MAX_PAGES; page++) {
		let res: Response;
		try {
			res = await fetch(`${API}${path}`, {
				headers: { Authorization: `Bearer ${key}` },
			});
		} catch (error) {
			throw new StoreUnavailable(`RevenueCat unreachable: ${String(error)}`);
		}
		if (res.status === NOT_FOUND) {
			return purchases;
		}
		if (!res.ok) {
			throw new StoreUnavailable(`RevenueCat answered ${res.status}`);
		}
		const body: unknown = await res.json().catch(() => null);
		if (!(isObject(body) && Array.isArray(body.items))) {
			throw new StoreUnavailable("RevenueCat sent an unexpected body");
		}
		for (const item of body.items) {
			const purchase = asPurchase(item);
			if (purchase) {
				purchases.push(purchase);
			}
		}
		path = typeof body.next_page === "string" ? body.next_page : null;
	}
	return purchases;
}
