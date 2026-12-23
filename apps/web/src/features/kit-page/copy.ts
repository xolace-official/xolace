import type { WebReason } from "./report-model";

/**
 * Every string on a kit's public page. Where the app says the same thing, the
 * words match its own (`apps/mobile/src/features/kits/copy.ts`,
 * `apps/mobile/src/components/support-kit/copy.ts`): change both.
 */
export const KIT_WEB = {
	add: {
		button: "Add to Xolace",
		/**
		 * iPhone, once the tap has put the link on the clipboard. iOS turns down a
		 * paste of something copied a while ago, so it names the way back too.
		 */
		copied:
			"We copied this kit's link. Once you're in, tap Paste, or tap the link again.",
		desktop: "Xolace is on iPhone and Android. Open this link on your phone.",
		stores: { android: "Google Play", ios: "App Store" },
		/** iPhone: the App Store carries no link over, so the link is tapped again. */
		tapAgain: "Already installed? Tap the link again.",
		update: "Update Xolace",
	},
	/** No reason: switched off, delisted, taken down and unknown all read the same. */
	closed: "This kit isn't available anymore",
	failed: {
		retry: "Try again",
		title: "Couldn't load this page",
	},
	footer: {
		crisis: "Not safe right now? Get help now",
		disclaimer: "Tips from people, not medical advice or treatment.",
		report: "Something wrong with this kit? Email",
		/** Where the page has the form (`report`): the address asks for one to come down. */
		reportForm: "Or email",
		reportSubject: "A kit that should come down",
	},
	item: {
		howToTell: "How you can tell it worked",
		steps: "Steps",
		unavailable: "No longer in Xolace",
		whenToUse: "When to use it",
	},
	kind: {
		exercise: "Exercise",
		piece: "The maker's piece",
		plain: "Something to do",
		read: "Lantern read",
		reflection: "A reflection",
		track: "Track",
		vent: "A vent",
		xolacer: "A Xolacer",
	},
	linkOnly: {
		line: "Open it in Xolace to see what's in it.",
		title: "Someone shared a support kit with you",
		unchecked: "Shared by link · not checked by Xolace",
	},
	madeBy: "Made by",
	/** The maker's name inside a remix's credit. */
	maker: {
		former: "a former maker",
		team: "the Xolace team",
	},
	makerLine: {
		former: "A former maker",
		partner: (name: string) => `With ${name}`,
		team: "Xolace team",
		xolacer: (firstName: string) => `${firstName}, Xolacer`,
	},
	/** The tab, and what a chat shows for the link: the same for every kit. */
	preview: {
		description: "Tips from people, not medical advice or treatment.",
		title: "A support kit on Xolace",
	},
	reachOut: (slot: string) => `Reach out: ${slot.toLowerCase()}`,
	remixedFrom: (kit: string, maker: string | null) =>
		maker ? `Remixed from ${kit} by ${maker}` : `Remixed from ${kit}`,
	remixedFromAKit: "Remixed from a kit on Xolace",
	/** Reporting it with no account (#1247). */
	report: {
		email: "Your email, if you'd like us to reply",
		emailHint: "We only use it to reply, and delete it once we've decided.",
		failed: {
			closed: "This kit isn't available anymore, so there's nothing to report.",
			email: "That email doesn't look right. Fix it, or leave it empty.",
			invalid: "Pick what's wrong, then send it again.",
			too_many:
				"That's a lot of reports for now. Try again later, or email us.",
			unsent: "Couldn't send that. Try again, or email us.",
		},
		note: "Anything we should know? (optional)",
		open: "Something wrong with this kit? Let us know",
		/** What a report is for, by what it's sent as; spam is stored as something else. */
		reasons: {
			child_safety: "A child isn't safe",
			dangerous_advice: "Dangerous advice: medicine, drugs, alcohol or food",
			eating_disorders: "It encourages an eating disorder",
			harassment: "It bullies or targets someone",
			medical_claims: "It gives medical advice",
			private_info: "It shares someone's private information",
			self_harm: "It could lead to suicide or self-harm",
			something_else: "Something else",
			spam: "Selling something or spam",
		} satisfies Record<WebReason, string>,
		send: "Send it",
		sending: "Sending…",
		sent: {
			body: "A person at Xolace will read it. The maker isn't told who reported it.",
			title: "Thanks for telling us",
		},
		title: "What's wrong with this kit?",
	},
	thingsToTry: (n: number) => `${n} ${n === 1 ? "thing" : "things"} to try`,
	timer: (minutes: number) => `${minutes}-minute timer`,
	vouched: "Vouched",
	vouchedByXolace: "vouched by Xolace",
	vouchedWhy:
		"We know who made this. It's not a promise that it will work for you: only you can tell that.",
	whatYouGet: {
		line: "Each one becomes yours to change. Use what helps, skip the rest.",
		title: "What you'll get",
	},
} as const;
