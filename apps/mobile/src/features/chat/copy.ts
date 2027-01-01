import { CHAT_MESSAGE_MAX_CHARS, ERROR_CODES } from "@xolace/backend/shared";

/** A line of a card. */
export interface Tip {
	/** What a screen reader says instead, where the words are of something only seen. */
	spoken?: string;
	text: string;
}

/** The other person did it, or you. */
const said = (what: string) => ({
	they: (name: string) => `${name} ${what}`,
	you: `You ${what}`,
});

/** For someone in a chat, or one that has just been taken from them. */
const NEED_HELP = {
	spoken: "Need help now? Tap the Get help now button at the top, any time.",
	text: "Need help now? Tap the red lifebuoy at the top, any time.",
} satisfies Tip;

/** What they can still do, then where help is. */
const andHelp = (still: string) => ({
	spoken: `${still} ${NEED_HELP.spoken}`,
	text: `${still} ${NEED_HELP.text}`,
});

const SUPPORT = "support@xolaceinc.com";

export const COPY = {
	/** What someone does with a chat. */
	acts: {
		archive: "Archive",
		block: "Block",
		/** Its own words once they have rated it. */
		change_rating: "Change your rating",
		/** For both people. Only the Xolacer has this and Rest. */
		end: "End this chat",
		mute: "Mute",
		/** Inside Mute. */
		muteFor: {
			always: "Until I turn it back on",
			eight_hours: "For 8 hours",
			hour: "For 1 hour",
			week: "For 1 week",
		},
		profile: "View profile",
		rate: "Rate this chat",
		read: "Mark as read",
		report: (name: string) => `Report ${name}`,
		rest: "Rest this chat",
		unarchive: "Unarchive",
		unmark: "Mark as read",
		unmute: "Unmute",
		unread: "Mark as unread",
		/** On its own: in Android's menu, and to a screen reader. */
		whole: {
			always: "Mute until I turn it back on",
			eight_hours: "Mute for 8 hours",
			hour: "Mute for 1 hour",
			week: "Mute for 1 week",
		},
	},
	/** What Xolace tells everyone, which nobody answers. */
	announcements: {
		/** To a screen reader, as one comes while they read. `what`: its title, or its text. */
		arrived: (what: string) => `New from Xolace. ${what}`,
		/** Where the composer would be, beside a lock. */
		closed: "Only Xolace can write here.",
		/** The same, for someone who can react. */
		closedReacts: "Only Xolace can write here. Drop a reaction instead.",
		link: {
			cant: "Couldn't open that link",
			/** What a link does, to a screen reader. */
			inside: "Opens in Xolace",
			outside: "Opens outside Xolace",
		},
		name: "Xolace",
		/** In its thread, once the only one is deleted. */
		none: "No announcements right now",
		/** To a screen reader, after the counts of the emoji used most. */
		others: (count: number) =>
			count === 1 ? "1 other" : `${count.toLocaleString()} others`,
		/** To a screen reader: each emoji with its count. */
		reactions: (counts: string) => `Reactions: ${counts}`,
		/** A card, to a screen reader. `more`: that it was edited, and its reactions. */
		spoken: (
			title: string | undefined,
			text: string,
			time: string,
			more: string[] = []
		) =>
			["Announcement", title, text, time, ...more].filter(Boolean).join(". "),
		unread: (count: string) => `${count} unread`,
		/** The name with its seal, to a screen reader. */
		verified: "Xolace, verified",
	},
	archived: {
		body: "Chats you archive wait here. One comes back when they write to you again.",
		empty: "Nothing archived",
		spoken: (count: string) =>
			count === "1" ? "Archived, 1 chat" : `Archived, ${count} chats`,
		title: "Archived",
	},
	/** Xolace took chat off their account. The address is one that people at Xolace read. */
	banned: {
		address: SUPPORT,
		body: "Xolace closed it for breaking our chat rules. Everything else in Xolace still works.",
		email: "Email support",
		mistake: `If you think this is a mistake, write to ${SUPPORT}.`,
		noMail: "No mail app found",
		title: "Chat is no longer available on your account",
	},
	/** Asked before a block. What they are told of who can still read depends on their side. */
	block: {
		body: (
			name: string,
			{ ended, role }: { ended: boolean; role: "seeker" | "xolacer" }
		) => {
			const it = ended ? "this one" : "it";
			return [
				ended
					? "This is for good, and you can't start another chat."
					: "The chat ends for good, and you can't start another.",
				role === "seeker"
					? `You can still read ${it}, but ${name} can't.`
					: `You can both still read ${it}.`,
				`${name} isn't told you blocked them.`,
			].join(" ");
		},
		cancel: "Cancel",
		confirm: "Block",
		/** For a Xolacer in an open chat, who has both. */
		orEnd: 'If you only want to finish, choose "End this chat".',
		title: (name: string) => `Block ${name}?`,
	},
	blocked: {
		delete: "Delete",
		edit: "Edit",
		label: "This message wasn't sent",
		spoken: (reason: string) => `This message wasn't sent. ${reason}`,
	},
	/** Cards from Xolace, each for one person's eyes only. */
	card: {
		/** What a screen reader says as one arrives. Out loud, so never what it is about. */
		arrived: (name: string) =>
			`Xolace added a card to this chat. ${name} can't see it.`,
		cant: {
			call: "This phone can't make calls.",
			text: "This phone can't send texts.",
		},
		/**
		 * Never says what the seeker was shown, nor that Xolace knows: staff are told only of the
		 * worst.
		 */
		guide: {
			steps: [
				{ text: "Listen first. You don't have to fix it." },
				{ text: 'Ask plainly: "Are you safe right now?" It\'s okay to ask.' },
				{
					text: "Try not to judge or argue, and don't promise to keep it secret.",
				},
				{
					spoken:
						"If they're in danger, ask them to call their local emergency number. For other help, they can tap the Get help now button at the top of the chat.",
					text: "If they're in danger, ask them to call their local emergency number. For other help, they can tap the red lifebuoy at the top of the chat.",
				},
				{
					spoken:
						"You don't have to carry this alone. The Get help now button is there for you too.",
					text: "You don't have to carry this alone. The lifebuoy is there for you too.",
				},
			],
			title: "They may need extra care right now",
		},
		/** To the person who reported, once Xolace has closed it. Never what was decided. */
		outcome: {
			acted: {
				steps: [
					{
						text: "Thank you for telling us. A person at Xolace read your report and acted on it. We can't share what we did.",
					},
				],
				title: "We took action",
			},
			reviewed: {
				steps: [
					{
						text: "Thank you for telling us. A person at Xolace read it. We can't share what we decided.",
					},
				],
				title: "We looked into your report",
			},
			/** They told us they were worried about someone, however it closed. */
			worry: {
				steps: [
					{
						text: "Thank you for looking out for them. We can't share what happens next. If they're in danger now, ask them to call their local emergency number.",
					},
				],
				title: "We read what you told us",
			},
		},
		/** Under the first two, while they can still do either. */
		outcomeGoesOn: {
			text: "If it goes on, you can report it again or block them.",
		},
		/** Not "only you": at the worst, staff are told which help lines a card showed. */
		private: (name: string) => `From Xolace. ${name} can't see this.`,
		/**
		 * Reaches people who are fine too, since either check can bring it. So it never says that
		 * something they wrote was read, or how it sounded.
		 */
		resources: {
			body: "If you're in danger, call your local emergency number. If it all feels like too much, there are people you can talk to. If you're okay, you can leave this here.",
			reach: { call: "Call", text: "Text" },
			title: "Help is here if you need it",
		},
		/** The first thing a seeker sees in a chat with a Xolacer. */
		tips: {
			steps: (name: string): Tip[] => [
				{ text: `${name} is a trained peer, not a therapist.` },
				{
					text: "Keep your full name, number, socials and address to yourself.",
				},
				NEED_HELP,
			],
			title: "Before you start",
		},
		/** Never says who reported them, or that anyone did. */
		warning: {
			body: { text: "Something you sent in this chat broke our chat rules." },
			/** While they can still write there. */
			goOn: {
				text: "You can keep talking here. If it happens again, we may stop you sending messages for a while.",
			},
			title: "A warning from Xolace",
		},
	},
	composer: {
		/** The same, to the one who blocked the other. Only they are told. */
		blocked: (name: string) => `You blocked ${name}`,
		cancelEdit: "Cancel edit",
		closed: "You can't send messages here.",
		editing: "Edit message",
		/** The button that opens the emoji grid. */
		emoji: "Emoji",
		/** In its place, once the chat is over. */
		ended: { text: "You can still read it.", title: "This chat has ended" },
		/** On the draft they had in it by then. */
		endedDraft: "Copy your draft",
		/** Beside it. "Delete" alone could be read as the chat. */
		endedDraftDelete: "Delete draft",
		field: "Message",
		/** In its place while Xolace has locked the chat: the same for both people. */
		locked: {
			title: "Xolace has stopped messages in this chat",
			...andHelp(
				"You can both still read it. Your other chats aren't affected."
			),
		},
		/** Why it can't be picked back up, until they say when they were born. */
		needsBirthDate: "Add your date of birth to pick this back up.",
		/** Over the server's reason, when it refuses to pick the chat back up. */
		notYet: "You can't pick this up yet",
		/** To a screen reader, as it comes back. */
		open: "You can write here again",
		pickUp: "Pick this back up",
		/** In its place while the chat rests, over that button. */
		resting: {
			text: "Either of you can pick it back up.",
			title: "This chat is resting",
		},
		/** In its place while Xolace has stopped them from sending. Nobody else is told. */
		restricted: {
			title: (when?: string) =>
				when
					? `You can't send messages until ${when}`
					: "You can't send messages right now",
			...andHelp(
				"This is for breaking our chat rules and applies to every chat. You can still read them."
			),
		},
		send: "Send",
		/** Over the field, with Send off, while the message is longer than the server takes. */
		tooLong: (over: number) =>
			over === 1
				? "It's 1 character too long."
				: `It's ${over.toLocaleString()} characters too long.`,
	},
	/** In place of the title, or under the name, while Xolace can't be reached. */
	connecting: "Connecting…",
	day: { today: "Today", yesterday: "Yesterday" },
	/** Asked before a message is deleted on the server. */
	delete: {
		body: {
			everyone: "It's deleted for everyone in this chat. This can't be undone.",
			/** One the other person never had. */
			unsent: "This can't be undone.",
		},
		cancel: "Cancel",
		confirm: "Delete",
		failed: "Couldn't delete that",
		title: "Delete this message?",
	},
	draft: (text: string) => `Draft: ${text}`,
	/** Over the oldest message shown. Never both: there is more to load, or there isn't. */
	earlier: {
		/** While the server can't be asked for more. */
		connect: "Connect to see earlier messages",
		/** At the start of a chat that began on the old chat. Its row says it too, until they talk. */
		gone: "Earlier messages aren't available",
	},
	/** Under a message that was changed after it was sent. */
	edited: "Edited",
	/** The groups in the emoji grid. */
	emoji: {
		activities: "Activities",
		flags: "Flags",
		food: "Food and drink",
		nature: "Animals and nature",
		objects: "Objects",
		people: "People",
		smileys: "Smileys",
		symbols: "Symbols",
		travel: "Travel and places",
	},
	empty: {
		body: "When a Xolacer accepts your request, your chat with them opens here.",
		title: "No chats yet",
	},
	/** Asked before a Xolacer ends a chat. */
	end: {
		body: (name: string) =>
			`It ends for both of you, for good. ${name} will see that it has ended. You can both still read it.`,
		cancel: "Cancel",
		confirm: "End chat",
		title: "End this chat?",
	},
	event: {
		accepted: said("accepted the request"),
		asked_again: said("asked to talk again"),
		/** By an End or a block: the other person isn't told which, or by whom. */
		ended: { they: () => "This chat has ended", you: "You ended this chat" },
		picked_back_up: said("picked this back up"),
		/** Nobody rested it: nothing was said for two weeks. */
		quiet: "This chat went quiet, so it's resting",
		rested: said("rested this chat"),
	},
	gone: {
		body: "It may have been closed, or it isn't yours to open.",
		/** One they had open, or on this phone. It never says why it went. */
		left: {
			body: "It has closed, and it's gone from your chats.",
			copy: "Copy unsent words",
			/** Always there, whatever they wrote, so that it gives nothing away. */
			help: NEED_HELP,
			title: "This chat is no longer available",
		},
		title: "This chat isn't here",
	},
	header: {
		back: "Back",
		/** `unread` is what waits in their other chats. */
		backWith: (unread: string) => `Back. ${unread} in other chats`,
		typing: (name: string) => `${name}, typing`,
	},
	help: "Get help now",
	holding: {
		body: "Your chats and announcements open here soon, in a chat we've rebuilt. Nothing to do: we'll let you know.",
		title: "Chat is moving in",
	},
	/** The one-time intro. Each of these is a promise: change one only with the code behind it. */
	intro: {
		continue: "Continue",
		/** Only to someone who had chats on the old chat. */
		earlier: {
			body: "Messages from the old chat aren't here. Your chats and the people in them are.",
			title: "Earlier messages",
		},
		encryption: {
			body: "AI checks messages for safety, so Xolace can step in when someone may be in danger. Staff only see part of a chat if it gets reported.",
			title: "Not end-to-end encrypted",
		},
		new: {
			body: "Edit or delete what you sent, see when it's been read, keep a draft, and read your chats with no signal.",
			title: "What's new",
		},
		policy: {
			body: "There's one way to report.",
			link: "Read the chat policy",
			title: "Our chat policy changed",
		},
		/** In the list's filter menu. */
		reopen: "What's new in chat",
		title: "Chat, rebuilt",
	},
	/** The list's: what it shows, and finding a chat in it. */
	list: {
		filter: "Filter",
		filters: { all: "All chats", requests: "Requests", unread: "Unread" },
		loading: "Loading your chats",
		menuTitle: "Show",
		noMatch: (query: string) => `No chats match “${query}”`,
		noUnread: "No unread chats",
		search: "Search",
		showAll: "Show all chats",
		unreadBelow: (count: number) => `${count} unread`,
		unreadBelowSpoken: (count: number) =>
			count === 1
				? "1 unread chat further down. Scroll to it"
				: `${count} unread chats further down. Scroll to the first`,
	},
	loading: "Loading",
	/** What a hold on a message opens. */
	menu: {
		close: "Close",
		copy: "Copy",
		delete: "Delete for everyone",
		edit: "Edit",
		/** The smiley after the six, which opens the emoji grid. */
		more: "More reactions",
		/** What opens the menu for a screen reader, which can't hold and slide. */
		react: "React",
		reactWith: (emoji: string) => `React with ${emoji}`,
		report: "Report message",
		takeOff: (emoji: string) => `Remove your ${emoji}`,
	},
	muted: "Muted",
	/** Over the composer, while they read further up. */
	newMessages: (count: number | string) =>
		String(count) === "1" ? "1 new message" : `${count} new messages`,
	notSent: {
		/** The whole of what a tap on "Not sent – tap to send" does, to a screen reader. */
		again: "Send again",
		copied: "Copied",
		copy: "Copy",
		delete: "Delete",
		label: "Not sent",
		reasons: {
			[ERROR_CODES.chatBanned]: "Chat is no longer available on your account.",
			// The same as ended: it never says that someone blocked.
			[ERROR_CODES.chatBlocked]: "This chat has ended.",
			[ERROR_CODES.chatEnded]: "This chat has ended.",
			[ERROR_CODES.chatLocked]: "Xolace has stopped messages in this chat.",
			[ERROR_CODES.chatNotLive]: "Chat isn't available right now.",
			[ERROR_CODES.chatReadOnly]: "You can read here, but not write.",
			[ERROR_CODES.chatResting]: "This chat is resting.",
			[ERROR_CODES.chatRestricted]: "You can't send messages right now.",
			[ERROR_CODES.chatTooLong]: `It's longer than ${CHAT_MESSAGE_MAX_CHARS.toLocaleString()} characters.`,
			expired: "tap to send",
			other: "tap to send",
		},
		spoken: (reason: string) => `Not sent. ${reason}`,
	},
	/** Under your own message until the other person has it. */
	onItsWay: { sending: "Sending", waiting: "Waiting to send" },
	/** Replies, and what they quote. `whom`: the other person's name, or `you` or `yourself`. */
	quote: {
		cancel: "Cancel reply",
		/** An original from further back than this phone knows, until the reply is sent. */
		elsewhere: "An earlier message",
		/** Whatever the reason: deleted, removed, or never theirs to see. */
		gone: "Message unavailable",
		/** What a tap on a quote does, to a screen reader. */
		hint: "Goes to that message",
		reply: "Reply",
		replyingTo: (whom?: string) => (whom ? `Replying to ${whom}` : "Replying"),
		/** Before the reply itself. */
		spoken: (whom: string | undefined, text: string) =>
			whom ? `In reply to ${whom}: ${text}` : `In reply to: ${text}`,
		you: "you",
		yourself: "yourself",
	},
	/** A reaction, to a screen reader, after the message it is on. `name` is null for your own. */
	reacted: (name: string | null, emoji: string) =>
		`${name ?? "You"} reacted ${emoji}`,
	/** The ticks, to a screen reader. */
	receipt: { read: "Read", sent: "Sent" },
	/** In place of a message that was taken back. */
	removed: {
		byYou: "You deleted a message",
		deleted: "This message was deleted",
		hidden: "Removed by Xolace",
	},
	/** Requests to a Xolacer: the row over their chats, the list of them, and one's card. */
	requests: {
		accept: "Accept",
		/** They have a chat already, which accepting opens again. */
		again: "You've talked before. Accepting opens the same chat again.",
		close: "Close",
		confirm: {
			body: (name: string) =>
				`${name} will hear you can't take this one on. Nothing else.`,
			cancel: "Cancel",
			decline: "Decline",
			title: "Not now?",
		},
		decline: "Not now",
		failed: {
			accept: "Couldn't accept this",
			adultsOnly: "Chats with Xolacers are for adults, 18 and over.",
			decline: "Couldn't decline this",
			other: "Check your connection and try again.",
			seekerFull:
				"They have as many chats open as they can right now. You can still accept until this expires.",
			xolacerFull: (max: number) =>
				`You have ${max} chats open, the most at once. You can still accept until this expires.`,
		},
		from: { direct: "From your profile", suggestion: "Just after a session" },
		gone: {
			body: "It may have expired, or it's been answered already.",
			title: "This request isn't here any more",
		},
		/** How long is left to answer. */
		left: {
			hours: (count: number) => ({
				spoken: `Expires in ${count} ${count === 1 ? "hour" : "hours"}`,
				text: `Expires in ${count} h`,
			}),
			minutes: (count: number) => ({
				spoken: `Expires in ${count} ${count === 1 ? "minute" : "minutes"}`,
				text: `Expires in ${count} min`,
			}),
			soon: {
				spoken: "Expires in less than a minute",
				text: "Expires in less than a minute",
			},
		},
		spoken: (count: string) => `Requests, ${count} waiting`,
		status: "New request",
		tips: {
			harm: {
				spoken:
					"If they mention harm, tap the Get help now button in the chat. You don't have to carry it alone.",
				text: "If they mention harm, tap the red lifebuoy in the chat. You don't have to carry it alone.",
			},
			listen: {
				text: "You're a peer, not a therapist. Listen first; you don't need to fix it.",
			},
			private: {
				text: "Keep it on Xolace. Never share your number, socials or where you are.",
			},
			title: "Before you say yes",
		},
		title: (name: string) => `${name} would like to talk`,
		unseen: "They won't know you've read this until you answer.",
	},
	restrictedUntil: (when: string) => `You can't send messages until ${when}.`,
	/** On the message that Xolace can't be reached, as the app starts. */
	saved: {
		open: "Open your chats",
		openHint: "Opens the chats saved on this phone.",
	},
	settings: {
		failed: {
			body: "Check your connection and try again.",
			title: "Couldn't save that",
		},
	},
	/** Someone whose account is deleted, in a sentence: "Deleted account" is nobody's name. */
	somebodyGone: { first: "This person", later: "this person" },
	someone: "Someone",
	/** A message as a screen reader says it. `name` is null for your own. */
	spoken: (name: string | null, text: string, time: string) =>
		`${name ?? "You"}: ${text}, ${time}`,
	/** By the name in the list, once a chat isn't open. */
	status: { ended: "Ended", resting: "Resting" },
	/** The list's. */
	title: "Connect",
	/** The way back from older messages, with nothing new to tell of. */
	toNewest: "Newest messages",
	typing: "typing…",
	typingBubble: (name: string) => `${name} is typing…`,
	/** What a screen reader says of a row in the list. */
	unread: {
		count: (count: number) =>
			count === 1 ? "1 unread message" : `${count} unread messages`,
		many: { count: "99+", spoken: "More than 99 unread messages" },
		marked: "Unread",
	},
	/** Under a message of yours: a change to it that nobody else has. */
	unsentEdit: {
		discard: "Discard",
		edit: "Edit",
		label: "Edit not sent",
		/** Where they aren't the same as for a message (`notSent`). */
		reasons: {
			[ERROR_CODES.chatEditTooLate]:
				"A message can only be edited for 15 minutes.",
			[ERROR_CODES.rateLimited]: "You're sending too fast. Try again soon.",
			other: "Something went wrong. Try again.",
		},
		spoken: (reason: string) => `Edit not sent. ${reason}`,
	},
	/** Under the name while the phone is offline. */
	waitingForNetwork: "Waiting for network…",
	/** A Xolacer's own profile, from the list. */
	xolacer: {
		edit: "Edit profile",
		menu: "Your Xolacer profile",
		menuPaused: "Your Xolacer profile, you're paused",
		pause: "Pause new requests",
		pauseBody: "Chats you're in carry on",
		paused: {
			body: "No new requests reach you. Your chats carry on.",
			hint: "Takes new requests again.",
			title: "You're paused",
		},
		pausedTitle: "Paused: no new requests",
		resume: "Resume new requests",
		resumeBody: "People can ask you to talk again",
		see: "See your profile",
		setUp: {
			body: "People can't find you until it's published.",
			title: "Set up your Xolacer profile",
		},
	},
	you: (text: string) => `You: ${text}`,
} as const;
