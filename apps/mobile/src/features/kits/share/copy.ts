/** Every string on sharing a kit by link (#1240). */
export const KIT_SHARE = {
	care: {
		body: "Some words in this kit sound like you're carrying something really heavy. Before it goes to anyone, can we make sure you're okay?",
		breathe: "Breathe with me first",
		notNow: "Not right now",
		show: "Show me who I can talk to",
		talk: "Talk to a Xolacer",
		title: "I hear you.",
	},
	content: "Some words in this kit can't be sent to someone else.",
	failed: "Couldn't get the link. Try again.",
	getting: "Getting the link…",
	invalidName: "Just your first name: one word, in letters.",
	/** Taking a kit of theirs off the shelf, from its menu (#1246). */
	offShelf: {
		body: "No one new can find it, and its link stops working for good. People who added it keep their copy, without your name. To put it back, you send it for review again.",
		button: "Take it off the shelf",
		cancel: "Cancel",
		confirm: "Take it off",
		done: "It's off the shelf",
		failed: "Couldn't take it off the shelf. Try again.",
		title: "Take this kit off the shelf?",
	},
	/** The menu's, and the "lighter day" offer's; the page's button is `share`. */
	send: "Send a link",
	share: "Share",
	/** What's still to give or hear before the link goes out. */
	sheet: {
		agreeAndSend: "Agree and send the link",
		/** Counts items, the kit's name and its line, so "parts", not the ticket's "items". */
		flagged: (parts: number) =>
			parts === 1
				? "1 part of this kit still mentions things only you know."
				: `${parts} parts of this kit still mention things only you know.`,
		flaggedLine:
			'It could be an item, the kit\'s name or its "For when" line. Whoever opens the link will read it all. You can still send it.',
		line: "Anyone with the link can open this kit. You can stop sharing it any time.",
		name: "Your first name",
		nameExample: "Efua",
		nameHint: "It shows on the kit, so people know who made it.",
		piece:
			"The piece you made goes with it. Anyone who adds the kit can play it.",
		send: "Send the link",
		title: "Before you send it",
		unread: "Xolace couldn't look over the words this time.",
		unreadLine: "Check nothing in it is meant only for you.",
	},
	/** The same sheet, before the fix of a delisted kit goes to the team, for its link (#1247). */
	sheetFix: {
		agreeAndSend: "Agree and send it for review",
		line: "Someone on the team reads it first. Once we approve it, anyone with the link can open this kit.",
		send: "Send it for review",
	},
	stop: {
		body: "The link stops working for good. People who added the kit keep their copy. If you share it again, it gets a new link.",
		button: "Stop sharing",
		cancel: "Cancel",
		confirm: "Stop sharing",
		done: "The link doesn't work anymore",
		failed: "Couldn't stop sharing. Try again.",
		title: "Stop sharing this kit?",
	},
	unavailable: "Couldn't check the kit's words just now. Try again in a bit.",
	/** On their kit, changed since its link last went out (#1243). */
	unsent: {
		body: "The link still opens the version you sent before, and anyone with your kit still has that one. Send it again to share your changes.",
		send: "Send the new version",
		title: "Your changes aren't out yet",
	},
} as const;
