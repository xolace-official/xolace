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

type Listed = {
	product_id: string;
	store_purchase_identifier: string;
	environment?: string;
	store?: string;
	status?: string;
};

/**
 * Stubs `fetch`: RevenueCat's customer purchases list answers from
 * `buy`'s records; any other URL gets an empty 200 (talk's ElevenLabs calls).
 */
export function stubRevenueCat() {
	vi.stubEnv("REVENUECAT_PACKS_WEBHOOK_AUTH", PACKS_AUTH);
	vi.stubEnv("REVENUECAT_SECRET_KEY", SECRET_KEY);
	vi.stubEnv("REVENUECAT_PROJECT_ID", PROJECT);
	const customers = new Map<string, Listed[]>();
	const asked: string[] = [];
	const state = { down: 0 };
	const prefix = `https://api.revenuecat.com/v2/projects/${PROJECT}/customers/`;
	vi.stubGlobal(
		"fetch",
		vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
			const url = String(input instanceof Request ? input.url : input);
			if (!url.startsWith(prefix)) {
				return new Response(null, { status: 200 });
			}
			const auth = new Headers(init?.headers).get("Authorization");
			if (auth !== `Bearer ${SECRET_KEY}`) {
				return new Response(null, { status: 401 });
			}
			if (state.down > 0) {
				return new Response(null, { status: state.down });
			}
			const customer = decodeURIComponent(
				url.slice(prefix.length).split("/")[0] ?? ""
			);
			asked.push(customer);
			const items = customers.get(customer);
			if (!items) {
				return new Response(null, { status: 404 });
			}
			return Response.json({ items, next_page: null, object: "list" });
		})
	);
	return {
		/** The customers RevenueCat was asked about, in order. */
		asked,
		/** RevenueCat lists a one-time purchase for `customer`. */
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
			const list = customers.get(customer) ?? [];
			list.push({
				environment: purchase.environment ?? "production",
				product_id: purchase.productId,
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
