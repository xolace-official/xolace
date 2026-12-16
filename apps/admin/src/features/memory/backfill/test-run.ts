import type { Id } from "@xolace/backend/dataModel";

import type { BackfillRun } from "./backfill-model";

/** A run as the backend returns it, for the backfill's component tests. */
export const testRun = (overrides: Partial<BackfillRun> = {}): BackfillRun => ({
	backfillId: "backfill_1" as Id<"memory_backfills">,
	calls: 3100,
	createdAt: Date.UTC(2026, 11, 10, 9),
	estimate: {
		dollars: 12.4,
		embeddingTokens: 90_000,
		inputTokens: 9_000_000,
		outputTokens: 1_200_000,
	},
	requestedBy: "user_admin",
	scope: "active",
	sessions: 1240,
	sessionsDone: 0,
	since: Date.UTC(2026, 8, 11),
	state: "ready",
	until: Date.UTC(2026, 11, 10, 8),
	users: 310,
	usersDone: 0,
	usersSkipped: 0,
	...overrides,
});
