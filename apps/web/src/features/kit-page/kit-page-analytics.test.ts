import { expect, test } from "vitest";

import { onlyAllowed } from "./kit-page-analytics";

const ID = "k3x9p2m7q1w8e5r4t6y0u2i9";
const event = (name: string) => ({
	$set_once: { $initial_current_url: `https://app.xolaceinc.com/kit/${ID}` },
	event: name,
	properties: {
		$current_url: `https://app.xolaceinc.com/kit/${ID}`,
		$pathname: `/kit/${ID}`,
		$process_person_profile: false,
		$referrer: "https://chat.example/thread",
		$session_entry_url: `https://app.xolaceinc.com/kit/${ID}`,
		distinct_id: "anonymous",
		kit_source: "link_only",
		platform: "ios",
		token: "phc_test",
	},
	uuid: "0",
});

test("a kit page's event keeps its own words and nothing of the link or where it was opened from", () => {
	const sent = onlyAllowed(event("kit_page_viewed"));

	expect(sent?.properties).toEqual({
		$process_person_profile: false,
		distinct_id: "anonymous",
		kit_source: "link_only",
		platform: "ios",
		token: "phc_test",
	});
	expect(JSON.stringify(sent)).not.toContain(ID);
});

test("nothing PostHog sends by itself leaves a kit's page", () => {
	expect(onlyAllowed(event("$pageview"))).toBeNull();
});
