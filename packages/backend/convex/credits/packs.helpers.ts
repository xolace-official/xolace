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
interface Listed {
	environment: string;
	id: string;
	object: "purchase";
	/** RevenueCat's own product id ("prod…"), not the store identifier. */
	product_id: string;
	status: string;
	store: string;
	store_purchase_identifier: string;
}

/** RevenueCat's product id for a store identifier, as the stub hands them out. */
export const rcProductId = (storeIdentifier: string) =>
	`prod${storeIdentifier.replaceAll("_", "")}`;

const PAGE_SIZE_DEFAULT = 20;
const TWO_HOURS_MS = 2 * 60 * 60 * 1000;
/** RevenueCat's own id for the Plus entitlement, as the stub lists it. */
export const PLUS_ENTITLEMENT_RC_ID = "entl_plus";

/** A promotional entitlement grant, as RevenueCat was asked for it. */
interface Grant {
	customer: string;
	entitlementId: string;
	expiresAt: number;
}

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
	const state = {
		down: 0,
		grantFails: { applied: false, count: 0, status: 0 },
		/** Runs while a grant is on its way to RevenueCat, before it lands. */
		onGrant: undefined as (() => Promise<void>) | undefined,
		/** Runs while a revoke is on its way to RevenueCat, before it lands. */
		onRevoke: undefined as (() => Promise<void>) | undefined,
		pageSize: PAGE_SIZE_DEFAULT,
		revokeFails: { count: 0, status: 0 },
	};
	/** Promotional grants RevenueCat applied, and every grant it was asked for. */
	const grants: Grant[] = [];
	const grantRequests: Grant[] = [];
	/** Every revoke of a promotional entitlement RevenueCat was asked for. */
	const revokes: Omit<Grant, "expiresAt">[] = [];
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

	/**
	 * A promotional grant, as v2 handles one: another grant of the same
	 * entitlement whose end is within two hours of this one's is ignored as
	 * a duplicate. Fails as `failGrants` says, after applying it or not.
	 */
	const grant = async (customer: string, body: BodyInit | null | undefined) => {
		const during = state.onGrant;
		state.onGrant = undefined;
		await during?.();
		const parsed: unknown = JSON.parse(String(body));
		const { entitlement_id: entitlementId, expires_at: expiresAt } = parsed as {
			entitlement_id: string;
			expires_at: number;
		};
		const request: Grant = { customer, entitlementId, expiresAt };
		grantRequests.push(request);
		const fails = state.grantFails;
		const failing = fails.count > 0;
		if (failing) {
			fails.count -= 1;
		}
		if (failing && !fails.applied) {
			return new Response(null, { status: fails.status });
		}
		const duplicate = grants.some(
			(g) =>
				g.customer === customer &&
				g.entitlementId === entitlementId &&
				Math.abs(g.expiresAt - expiresAt) <= TWO_HOURS_MS
		);
		if (!duplicate) {
			grants.push(request);
		}
		return failing
			? new Response(null, { status: fails.status })
			: Response.json({ id: customer, object: "customer" }, { status: 201 });
	};

	/**
	 * A revoke, as v2 handles one: every active promotional grant of the
	 * entitlement for that customer ends. Fails as `failRevokes` says.
	 */
	const revoke = async (
		customer: string,
		body: BodyInit | null | undefined
	) => {
		const during = state.onRevoke;
		state.onRevoke = undefined;
		await during?.();
		const { entitlement_id: entitlementId } = JSON.parse(String(body)) as {
			entitlement_id: string;
		};
		revokes.push({ customer, entitlementId });
		const fails = state.revokeFails;
		if (fails.count > 0) {
			fails.count -= 1;
			return new Response(null, { status: fails.status });
		}
		const now = Date.now();
		const kept = grants.filter(
			(g) =>
				!(
					g.customer === customer &&
					g.entitlementId === entitlementId &&
					g.expiresAt > now
				)
		);
		grants.splice(0, grants.length, ...kept);
		return Response.json({ id: customer, object: "customer" });
	};

	vi.stubGlobal(
		"fetch",
		vi.fn((input: string | URL | Request, init?: RequestInit) => {
			const raw = String(input instanceof Request ? input.url : input);
			if (!raw.startsWith(`${api}${base}/`)) {
				return Promise.resolve(new Response(null, { status: 200 }));
			}
			const auth = new Headers(init?.headers).get("Authorization");
			if (auth !== `Bearer ${SECRET_KEY}`) {
				return Promise.resolve(new Response(null, { status: 401 }));
			}
			if (state.down > 0) {
				return Promise.resolve(new Response(null, { status: state.down }));
			}
			const url = new URL(raw);
			const [kind, id, sub, action] = url.pathname
				.slice(base.length + 1)
				.split("/")
				.map(decodeURIComponent);
			if (kind === "customers" && id && sub === "purchases") {
				return Promise.resolve(listPage(id, url));
			}
			if (
				kind === "customers" &&
				id &&
				sub === "actions" &&
				action === "grant_entitlement" &&
				init?.method === "POST"
			) {
				return grant(id, init.body);
			}
			if (
				kind === "customers" &&
				id &&
				sub === "actions" &&
				action === "revoke_granted_entitlement" &&
				init?.method === "POST"
			) {
				return revoke(id, init.body);
			}
			if (kind === "customers" && id && sub === "subscriptions") {
				// Promotional grants, over or not, as the subscriptions they are.
				return Promise.resolve(
					Response.json({
						items: grants
							.filter((g) => g.customer === id)
							.map((g, i) => ({
								current_period_ends_at: g.expiresAt,
								ends_at: g.expiresAt,
								entitlements: {
									items: [{ id: g.entitlementId, object: "entitlement" }],
									object: "list",
								},
								id: `sub${i}`,
								object: "subscription",
								product_id: null,
								store: "promotional",
							})),
						object: "list",
					})
				);
			}
			if (kind === "entitlements" && !id) {
				return Promise.resolve(
					Response.json({
						items: [
							{
								id: "entl_other",
								lookup_key: "Xolace Pro",
								object: "entitlement",
							},
							{
								id: PLUS_ENTITLEMENT_RC_ID,
								lookup_key: "xolace-plus",
								object: "entitlement",
							},
						],
						object: "list",
					})
				);
			}
			if (kind === "products" && id && !sub) {
				return Promise.resolve(product(id));
			}
			return Promise.resolve(new Response(null, { status: 404 }));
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
		/**
		 * The next `count` grants answer `status`; with `applied`, RevenueCat
		 * applies each one first, as when its answer is lost on the way back.
		 */
		failGrants(count: number, status = 503, applied = false) {
			state.grantFails = { applied, count, status };
		},
		/** The next `count` revokes answer `status` and revoke nothing (#1031). */
		failRevokes(count: number, status = 503) {
			state.revokeFails = { count, status };
		},
		/** Every promotional grant RevenueCat was asked for, duplicates too. */
		grantRequests,
		/** The promotional grants RevenueCat applied (#1028), less those revoked. */
		grants,
		/**
		 * Runs `during` once, while the next grant is on its way to
		 * RevenueCat: what happens before a grant in flight lands.
		 */
		onNextGrant(during: () => Promise<void>) {
			state.onGrant = during;
		},
		/**
		 * Runs `during` once, while the next revoke is on its way to
		 * RevenueCat: what happens before a revoke in flight lands (#1031).
		 */
		onNextRevoke(during: () => Promise<void>) {
			state.onRevoke = during;
		},
		/** RevenueCat pages its lists at most `size` items at a time. */
		pageSize(size: number) {
			state.pageSize = size;
		},
		/** Every revoke RevenueCat was asked for (#1031). */
		revokes,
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
	store?: string;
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
