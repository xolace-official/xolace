// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import {
	expectCode,
	seedMetadata,
	seedSession,
} from "../test/fixtures.helpers";
import {
	asNewUser,
	asUnauthed,
	type SeededUser,
} from "../test/harness.helpers";
import { aggregatesMock, revenuecatMock } from "../test/mocks.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../revenuecat", () => revenuecatMock());

const NOW = new Date(2026, 10, 15, 20).getTime();

beforeEach(() => {
	vi.useFakeTimers({ now: NOW });
});

afterEach(() => {
	vi.useRealTimers();
});

function at(offset: number, hours = 12, minutes = 0, seconds = 0, ms = 0) {
	const d = new Date(NOW);
	d.setHours(0, 0, 0, 0);
	d.setDate(d.getDate() + offset);
	d.setHours(hours, minutes, seconds, ms);
	return d.getTime();
}

interface Moment {
	createdAt: number;
	intensity: number;
}

const daily = (values: number[]): Moment[] =>
	values.map((intensity, i) => ({ createdAt: at(-i), intensity }));

async function seed(user: SeededUser, moments: Moment[]) {
	for (const m of moments) {
		const sessionId = await seedSession(user.root, user.profileId, {
			createdAt: m.createdAt,
			state: "completed",
		});
		await seedMetadata(user.root, sessionId, user.profileId, m);
	}
}

const band = (user: SeededUser) =>
	user.t.query(api.profile.intensity.getUsualBand, {});

describe("profile.intensity.getUsualBand", () => {
	it("refuses a signed-out caller", async () => {
		await expectCode(
			() => asUnauthed().query(api.profile.intensity.getUsualBand, {}),
			"not_authenticated"
		);
	});

	it("reads only the caller's moments", async () => {
		const user = await asNewUser(1);
		const other = await asNewUser(2, user.root);
		await seed(other, daily([9, 9, 9, 9, 9, 9, 9, 9]));
		expect(await band(user)).toBeNull();
		await seed(user, daily([2, 2, 2, 2, 2, 2, 2]));
		expect(await band(user)).toMatchObject({ days: 7, median: 2 });
	});
});
