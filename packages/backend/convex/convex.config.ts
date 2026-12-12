import credits from "@clipin/convex-credits/convex.config.js";
import actionCache from "@convex-dev/action-cache/convex.config.js";
import aggregate from "@convex-dev/aggregate/convex.config.js";
import batchWorker from "@convex-dev/batch-worker/convex.config.js";
import pushNotifications from "@convex-dev/expo-push-notifications/convex.config.js";
import migrations from "@convex-dev/migrations/convex.config.js";
import presence from "@convex-dev/presence/convex.config.js";
import r2 from "@convex-dev/r2/convex.config.js";
import rag from "@convex-dev/rag/convex.config.js";
import rateLimiter from "@convex-dev/rate-limiter/convex.config.js";
import resend from "@convex-dev/resend/convex.config.js";
import workflow from "@convex-dev/workflow/convex.config.js";
import workpool from "@convex-dev/workpool/convex.config.js";
import posthog from "@posthog/convex/convex.config.js";
import { defineApp } from "convex/server";
import { v } from "convex/values";
import revenuecat from "convex-revenuecat/convex.config.js";

const app = defineApp({
	env: {
		POSTHOG_FLAGS_POLLING_INTERVAL_SECONDS: v.optional(v.string()),
		POSTHOG_HOST: v.optional(v.string()),
		POSTHOG_PERSONAL_API_KEY: v.optional(v.string()),
		POSTHOG_PROJECT_TOKEN: v.string(),
	},
});
app.use(rateLimiter);
app.use(actionCache);
app.use(migrations);
app.use(pushNotifications);
app.use(workflow);
app.use(rag);
app.use(revenuecat);
app.use(presence);
// Named so future aggregates (e.g. streak distribution) can be mounted
// alongside this one instead of overloading a single unnamed instance.
app.use(aggregate, { name: "reflectionRank" });
app.use(r2);
// Weekly talk time (#596), reached only through convex/talk/time.ts.
app.use(credits);
// Outreach deliveries (#760), one pool per channel; reached only through
// convex/outreach/pools.ts.
app.use(workpool, { name: "outreachPush" });
app.use(workpool, { name: "outreachTelegram" });
app.use(workpool, { name: "outreachEmail" });
// Email sends (#914), reached only through convex/outreach/email/resend.ts.
// It keeps each email, address included, until it is cleaned up: the daily
// cleanup of ADR 0004 lands with #917.
app.use(resend);
// Telegram webhook updates (#765), reached only through convex/outreach/pools.ts.
app.use(workpool, { name: "telegramInbound" });
// Memory item extraction (#1078): the Batch Worker gathers each user's
// finished sessions, debounced, and the memory pool runs the extraction at
// low priority, apart from every user-facing pool. Reached only through
// convex/memory/items.ts and convex/memory/pools.ts.
app.use(batchWorker);
app.use(workpool, { name: "memoryWork" });
app.use(posthog, {
	env: {
		POSTHOG_FLAGS_POLLING_INTERVAL_SECONDS:
			app.env.POSTHOG_FLAGS_POLLING_INTERVAL_SECONDS,
		POSTHOG_HOST: app.env.POSTHOG_HOST,
		POSTHOG_PERSONAL_API_KEY: app.env.POSTHOG_PERSONAL_API_KEY,
		POSTHOG_PROJECT_TOKEN: app.env.POSTHOG_PROJECT_TOKEN,
	},
});

export default app;
