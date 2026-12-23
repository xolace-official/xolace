/** Every string on reporting a kit (#1247). */
export const KIT_REPORTING = {
	back: "Back",
	cancel: "Cancel",
	choices: {
		advice: "It gives medical advice",
		hurt: "It could hurt someone",
		other: "Something else",
		person: "It's about a real person",
		selling: "Selling something or spam",
	},
	closed: "This kit isn't available anymore, so there's nothing to report.",
	failed: "Couldn't send that. Try again.",
	hidden: "You won't see it on the shelf",
	hideFailed: "Couldn't hide it. Try again.",
	/** What "It could hurt someone" asks next. */
	hurt: {
		reasons: {
			child_safety: "A child isn't safe",
			dangerous_advice: "Dangerous advice: medicine, drugs, alcohol or food",
			eating_disorders: "Eating disorders",
			self_harm: "Suicide or self-harm",
		},
		title: "What could hurt someone?",
	},
	/** In a kit's menus. */
	menu: "Report this kit",
	sent: {
		body: "A person at Xolace will read it. The maker isn't told who reported it.",
		hide: "Hide it from me",
		keep: "Keep seeing it",
		title: "Thanks for telling us",
	},
	title: "What's wrong with this kit?",
	tooMany: "You've reported a lot today. Try again tomorrow.",
} as const;
