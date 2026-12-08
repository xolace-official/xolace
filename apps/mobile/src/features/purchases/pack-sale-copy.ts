/**
 * How buying a credit pack is going (#968), wherever a pack is sold: the
 * "More talk time" sheet and "Plus & credits" (#970). Never reads as an
 * error once the store said bought.
 */
export const PACK_SALE_COPY = {
	/** The same, in credits: a pack bought for a piece (#1002). */
	credits: {
		arrived: (credits: number) =>
			`${credits.toLocaleString("en-US")} credits added. They never expire.`,
		onItsWay:
			"Your credits are on their way. They can take a few minutes to show up.",
		processing: "Adding your credits…",
	},
	status: {
		arrived: (minutes: number) =>
			`${minutes} talk minutes added. They never expire.`,
		failed: "Purchase didn't go through",
		failedHint: "Please try again.",
		onItsWay:
			"Your talk minutes are on their way. They can take a few minutes to show up.",
		processing: "Adding your talk minutes…",
	},
} as const;
