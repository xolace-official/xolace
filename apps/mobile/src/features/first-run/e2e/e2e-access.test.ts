import { describe, expect, it } from "vitest";
import {
	DEFAULT_E2E_EMAIL,
	type E2EAccessInput,
	e2eAccess,
	isTestAddress,
} from "./e2e-access";

const base: E2EAccessInput = {
	defaultEmail: undefined,
	dev: true,
	e2eFlag: undefined,
	publishableKey: "pk_test_abc",
	requestedEmail: undefined,
};

describe("e2eAccess", () => {
	it("is off in a build that is neither a dev client nor the e2e profile", () => {
		expect(e2eAccess({ ...base, dev: false })).toEqual({ state: "off" });
		expect(e2eAccess({ ...base, dev: false, e2eFlag: "0" })).toEqual({
			state: "off",
		});
	});

	it("stays off in a store-shaped build even with a live key", () => {
		expect(
			e2eAccess({ ...base, dev: false, publishableKey: "pk_live_abc" })
		).toEqual({ state: "off" });
	});

	it("turns on in a dev client and in the e2e profile", () => {
		expect(e2eAccess(base)).toEqual({ email: DEFAULT_E2E_EMAIL, state: "on" });
		expect(e2eAccess({ ...base, dev: false, e2eFlag: "1" })).toEqual({
			email: DEFAULT_E2E_EMAIL,
			state: "on",
		});
	});

	it("refuses a test build pointed at the production Clerk instance", () => {
		const access = e2eAccess({
			...base,
			e2eFlag: "1",
			publishableKey: "pk_live_abc",
		});
		expect(access.state).toBe("misconfigured");
	});

	it("refuses a missing key", () => {
		expect(e2eAccess({ ...base, publishableKey: undefined }).state).toBe(
			"misconfigured"
		);
	});

	it("prefers the deep-link address, then the build default", () => {
		expect(
			e2eAccess({
				...base,
				defaultEmail: "ci+clerk_test@example.com",
				requestedEmail: "fresh+clerk_test@example.com",
			})
		).toEqual({ email: "fresh+clerk_test@example.com", state: "on" });
		expect(
			e2eAccess({ ...base, defaultEmail: "ci+clerk_test@example.com" })
		).toEqual({ email: "ci+clerk_test@example.com", state: "on" });
	});

	it("refuses a real address, which would need a real inbox", () => {
		const access = e2eAccess({ ...base, requestedEmail: "someone@gmail.com" });
		expect(access.state).toBe("misconfigured");
	});
});

describe("isTestAddress", () => {
	it.each([
		"agent+clerk_test@example.com",
		"Agent+Clerk_Test@Example.com",
		"ci+clerk_test_run42@example.com",
	])("accepts %s", (email) => {
		expect(isTestAddress(email)).toBe(true);
	});

	it.each([
		"agent@example.com",
		"agent+clerk@example.com",
		"agent+clerk_testx@example.com",
		"a+clerk_test@",
		"+clerk_test@example.com",
	])("rejects %s", (email) => {
		expect(isTestAddress(email)).toBe(false);
	});
});
