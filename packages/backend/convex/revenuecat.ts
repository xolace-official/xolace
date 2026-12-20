import { RevenueCat } from "convex-revenuecat";
import { components, internal } from "./_generated/api";

// Explicit annotation breaks the type-inference cycle: this file references
// internal.premium.*, whose module imports lib/premium.ts, which imports back
// into this instance.
export const revenuecat: RevenueCat = new RevenueCat(components.revenuecat, {
	hooks: {
		onEntitlementActivated: internal.premium.onEntitlementActivated,
		onEntitlementDeactivated: internal.premium.onEntitlementDeactivated,
	},
	REVENUECAT_WEBHOOK_AUTH: process.env.REVENUECAT_WEBHOOK_AUTH,
});
