/**
 * Credit pack test support (#968): a stand-in for RevenueCat's REST API v2
 * behind a stubbed `fetch`, and the pack webhook's body and post. Two dots in
 * the name keep it out of the Convex bundle (see test/harness.helpers.ts).
 * Call `stubRevenueCat()` in `beforeEach`; `vi.unstubAllGlobals()` and
 * `vi.unstubAllEnvs()` in `afterEach` undo it.
 */
import { vi } from "vitest";
import type { SeededUser } from "../test/harness.helpers";
import { PACKS_WEBHOOK_PATH } from "./packs";

export const PACKS_AUTH = "packs-webhook-secret-for-tests-0123456789";
const SECRET_KEY = "sk_test_v2";
const PROJECT = "proj_test";

/** One purchase as v2 lists it (trimmed to the fields a grant reads). */
type Listed = {
	object: "purchase";
	id: string;
	/** RevenueCat's own product id ("prod…"), not the store identifier. */
	product_id: string;
	store_purchase_identifier: string;
	environment: string;
	store: string;
	status: string;
};

/** RevenueCat's product id for a store identifier, as the stub hands them out. */
export const rcProductId = (storeIdentifier: string) =>
	`prod${storeIdentifier.replaceAll("_", "")}`;

const PAGE_SIZE_DEFAULT = 20;

/**
 * Stubs `fetch` with RevenueCat's v2 shapes: the customer purchases list
 * answers from `buy`'s records, a page at a time with a `next_page` path;
 * the product endpoint maps RevenueCat's product id back to its store
 * identifier. Any other URL gets an empty 200 (talk's ElevenLabs calls).
 */
export function stubRevenueCat() {
	vi.stubEnv("REVENUECAT_PACKS_WEBHOOK_AUTH", PACKS_AUTH);
	vi.stubEnv("REVENUECAT_SECRET_KEY", SECRET_KEY);
	vi.stubEnv("REVENUECAT_PROJECT_ID", PROJECT);
	const customers = new Map<string, Listed[]>();
	const products = new Map<string, string>();
	const asked: string[] = [];
	const state = { down: 0, pageSize: PAGE_SIZE_DEFAULT };
	const base = `/v2/projects/${PROJECT}`;
	const api = "https://api.revenuecat.com";

	const listPage = (customer: string, url: URL) => {
		asked.push(customer);
		const items = customers.get(customer);
		if (!items) {
			return new Response(null, { status: 404 });
		}
		const limit = Math.min(
			Number(url.searchParams.get("limit") ?? PAGE_SIZE_DEFAULT),
			state.pageSize
		);
		const after = url.searchParams.get("starting_after");
		const from = after ? items.findIndex((i) => i.id === after) + 1 : 0;
		const page = items.slice(from, from + limit);
		const path = `${base}/customers/${encodeURIComponent(customer)}/purchases`;
		const last = page.at(-1);
		const more = from + limit < items.length && last;
		return Response.json({
			items: page,
			object: "list",
			url: path,
			...(more ? { next_page: `${path}?starting_after=${last.id}` } : {}),
		});
	};

	const product = (id: string) => {
		const storeIdentifier = products.get(id);
		return storeIdentifier
			? Response.json({
					id,
					object: "product",
					store_identifier: storeIdentifier,
				})
			: new Response(null, { status: 404 });
	};

	vi.stubGlobal(
		"fetch",
		vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
			const raw = String(input instanceof Request ? input.url : input);
			if (!raw.startsWith(`${api}${base}/`)) {
				return new Response(null, { status: 200 });
			}
			const auth = new Headers(init?.headers).get("Authorization");
			if (auth !== `Bearer ${SECRET_KEY}`) {
				return new Response(null, { status: 401 });
			}
			if (state.down > 0) {
				return new Response(null, { status: state.down });
			}
			const url = new URL(raw);
			const [kind, id, sub] = url.pathname
				.slice(base.length + 1)
				.split("/")
				.map(decodeURIComponent);
			if (kind === "customers" && id && sub === "purchases") {
				return listPage(id, url);
			}
			if (kind === "products" && id && !sub) {
				return product(id);
			}
			return new Response(null, { status: 404 });
		})
	);
	return {
		/** The customers RevenueCat was asked about, one entry per page. */
		asked,
		/**
		 * RevenueCat lists a one-time purchase for `customer`; `productId` is
		 * the store identifier, which v2 only gives through the product.
		 */
		buy(
			customer: string,
			purchase: {
				productId: string;
				transactionId: string;
				environment?: "production" | "sandbox";
				store?: string;
				status?: "owned" | "refunded";
			}
		) {
			const productId = rcProductId(purchase.productId);
			products.set(productId, purchase.productId);
			const list = customers.get(customer) ?? [];
			list.push({
				environment: purchase.environment ?? "production",
				id: `purc${customer}${list.length}`,
				object: "purchase",
				product_id: productId,
				status: purchase.status ?? "owned",
				store: purchase.store ?? "app_store",
				store_purchase_identifier: purchase.transactionId,
			});
			customers.set(customer, list);
		},
		/** RevenueCat answers every request with `status` until set back to 0. */
		down(status: number) {
			state.down = status;
		},
		/** RevenueCat pages its lists at most `size` items at a time. */
		pageSize(size: number) {
			state.pageSize = size;
		},
	};
}

/** A NON_RENEWING_PURCHASE webhook body, as RevenueCat sends it. */
export function packEvent(e: {
	id: string;
	appUserId: string;
	productId: string;
	transactionId: string;
	environment?: "PRODUCTION" | "SANDBOX";
	store?: string;
	type?: string;
}) {
	return {
		api_version: "1.0",
		event: {
			aliases: [e.appUserId],
			app_user_id: e.appUserId,
			environment: e.environment ?? "PRODUCTION",
			id: e.id,
			original_app_user_id: e.appUserId,
			product_id: e.productId,
			purchased_at_ms: Date.now(),
			store: e.store ?? "APP_STORE",
			transaction_id: e.transactionId,
			type: e.type ?? "NON_RENEWING_PURCHASE",
		},
	};
}

/**
 * A CANCELLATION webhook body (#969): RevenueCat's refund of a one-time
 * purchase, `cancel_reason` CUSTOMER_SUPPORT unless given.
 */
export function refundEvent(e: {
	id: string;
	appUserId: string;
	productId: string;
	transactionId: string;
	cancelReason?: string;
	environment?: "PRODUCTION" | "SANDBOX";
}) {
	const body = packEvent({ ...e, type: "CANCELLATION" });
	return {
		...body,
		event: {
			...body.event,
			cancel_reason: e.cancelReason ?? "CUSTOMER_SUPPORT",
			expiration_at_ms: null,
			original_transaction_id: e.transactionId,
			period_type: "NORMAL",
		},
	};
}

/** A TRANSFER webhook body: only who it moved from and to. */
export const transferEvent = (e: { id: string; from: string; to: string }) => ({
	api_version: "1.0",
	event: {
		app_id: "app_test",
		environment: "PRODUCTION",
		event_timestamp_ms: Date.now(),
		id: e.id,
		store: "APP_STORE",
		transferred_from: [e.from],
		transferred_to: [e.to],
		type: "TRANSFER",
	},
});

/** Posts a body to the pack webhook with an Authorization header (none for null). */
export const postPack = (
	user: SeededUser,
	body: unknown,
	auth: string | null = PACKS_AUTH
) =>
	user.root.fetch(PACKS_WEBHOOK_PATH, {
		body: JSON.stringify(body),
		headers: {
			"Content-Type": "application/json",
			...(auth === null ? {} : { Authorization: auth }),
		},
		method: "POST",
	});
