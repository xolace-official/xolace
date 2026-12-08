import { describe, expect, it } from "vitest";
import {
	type ConnectPlanInput,
	connectPlan,
} from "@/lib/stream-chat/connect-plan";

const ME = "user_me";
const OTHER = "user_other";
const MINE = { clerkUserId: ME };

const fresh: ConnectPlanInput = {
	cachedCredential: null,
	cachedEnabled: false,
	clerkUserId: ME,
	liveStatus: undefined,
};

describe("connectPlan", () => {
	const cases: {
		label: string;
		input: Partial<ConnectPlanInput>;
		expected: ReturnType<typeof connectPlan>;
	}[] = [
		{
			expected: { activateNow: true, clearCredential: false, resetDb: false },
			input: { cachedCredential: MINE, cachedEnabled: true },
			label:
				"returning chat user: cached enabled + own credential → connect on cold start",
		},
		{
			expected: { activateNow: false, clearCredential: false, resetDb: false },
			input: { cachedCredential: MINE, cachedEnabled: true, liveStatus: false },
			label:
				"kill switch flipped: cached true, live false → no connect, credential kept",
		},
		{
			expected: { activateNow: false, clearCredential: true, resetDb: true },
			input: { cachedCredential: { clerkUserId: OTHER }, cachedEnabled: true },
			label:
				"Clerk user changed: wipe the other account off the device, no connect yet",
		},
		{
			expected: { activateNow: false, clearCredential: true, resetDb: true },
			input: { cachedCredential: MINE, cachedEnabled: true, clerkUserId: null },
			label: "sign-out: user gone → wipe",
		},
	];

	for (const c of cases) {
		it(c.label, () => {
			expect(connectPlan({ ...fresh, ...c.input })).toEqual(c.expected);
		});
	}
});
