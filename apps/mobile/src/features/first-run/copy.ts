export const LANDING_COPY = {
	body: "Type it or talk it out. Xolace reads it back, so you can hear what you meant.",
	cta: "Come on in",
	haveAccount: "I already have an account",
	title: "Say the thing\nyou haven’t said.",
} as const;

interface Beat {
	body: string;
	id: "mirror" | "vent" | "crowd" | "xolacers";
	label: string;
	/** How long the card stays before the next. */
	ms: number;
	title: string;
}

export const BEATS: readonly Beat[] = [
	{
		body: "Start anywhere, in any order. The Mirror finds the feeling underneath.",
		id: "mirror",
		label: "The Mirror",
		ms: 7600,
		title: "Say it messy.\nHear it clearly.",
	},
	{
		body: "Nothing is saved and nothing answers back. Press and hold to let it out.",
		id: "vent",
		label: "Vent",
		ms: 7200,
		title: "Or just\nlet it go.",
	},
	{
		body: "See the words of people who’ve been there. Never their names, or yours.",
		id: "crowd",
		label: "Around you",
		ms: 6600,
		title: "Somebody else\nhas felt this.",
	},
	{
		body: "Trained volunteers who are good at listening. Peers, not therapists.",
		id: "xolacers",
		label: "Xolacers",
		ms: 7000,
		title: "And some nights,\na real person.",
	},
];

export const STORY = {
	position: (n: number, of: number, label: string) => `${n} of ${of}. ${label}`,
	seatButton: "Pull up a seat",
} as const;

export const SEAT = {
	apple: "Continue with Apple",
	back: "Back",
	fluxLabel: "Flux by the fire, with a seat beside them",
	/** Opens the gift code sheet (#1027); the code waits for sign-in. */
	giftCode: "Have a gift code?",
	google: "Continue with Google",
	privacy: "Privacy Policy",
	seatedSub: "Flux has a question for you.",
	seatedTitle: "There’s your seat.",
	sub: "Sign in and sit down.\nWhat you write is never sold.",
	terms: "Terms",
	termsAfter: ".",
	termsAnd: " and ",
	termsBefore: "By continuing you agree to the ",
	title: "There’s room here.",
} as const;

export const SIGN_IN_ERROR = {
	description: "Something went wrong. Try again.",
	label: (provider: "apple" | "google") =>
		`Couldn't sign in with ${provider === "apple" ? "Apple" : "Google"}`,
} as const;
