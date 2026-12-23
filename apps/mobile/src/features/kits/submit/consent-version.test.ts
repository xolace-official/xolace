import { createHash } from "node:crypto";
import { KIT_CONSENT_VERSIONS } from "@xolace/backend/shared";
import { expect, it } from "vitest";
import { CONSENT_VERSION, KIT_SUBMIT } from "./copy";

const PINNED: Record<string, string> = {
	"shelf.v1": "4dfc84cd930fbca8",
	"shelf.v2": "3bf8cbeaffb27935",
};

it("names the exact wording of the three consents a maker gave", () => {
	const shown = createHash("sha256")
		.update(JSON.stringify(KIT_SUBMIT.consents))
		.digest("hex")
		.slice(0, 16);
	expect(
		shown,
		"The consents' wording changed: add a version to KIT_CONSENT_VERSIONS, send it, and pin the new text under it."
	).toBe(PINNED[CONSENT_VERSION]);
	expect(KIT_CONSENT_VERSIONS).toContain(CONSENT_VERSION);
});
