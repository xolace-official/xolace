import { describe, expect, it } from "vitest";
import { resolveTarget } from "./target";

const NO_DEV_DEPLOYMENT = /no dev deployment/;
const NOT_A_DEV_DEPLOYMENT = /not a dev deployment/;
const MENTIONS_DEPLOY_KEY = /CONVEX_DEPLOY_KEY/;

const DEV = { CONVEX_DEPLOYMENT: "dev:groovy-mink-123" };

describe("resolveTarget", () => {
	it("refuses a bare run with no dev deployment", () => {
		expect(() => resolveTarget([], {}, {})).toThrow(NO_DEV_DEPLOYMENT);
		expect(() =>
			resolveTarget(
				[],
				{},
				{ CONVEX_DEPLOYMENT: "prod:energetic-guineapig-283" }
			)
		).toThrow(NOT_A_DEV_DEPLOYMENT);
	});

	it("refuses a bare run while a deploy key is set", () => {
		expect(() =>
			resolveTarget([], { CONVEX_DEPLOY_KEY: "prod:staging|key" }, DEV)
		).toThrow(MENTIONS_DEPLOY_KEY);
	});

	it("reaches prod only when asked, without pushing functions", () => {
		expect(resolveTarget(["--prod"], {}, DEV)).toEqual({
			convexArgs: ["--prod"],
			label: "prod",
			pushFunctions: false,
		});
	});
});
