import { type Infer, v } from "convex/values";

/**
 * What a support kit holds, as settled in #1183 and #1217. Every union here is
 * widened, never narrowed (store-gap): an app that meets a kind or credit it
 * doesn't know draws a plain item or no maker line.
 */

/** A kit's numbers as its maker reads them (#1254), each unset below its threshold. */
export const roundedNumbers = {
	/** From 5 people: the band they fill (5, 10, 20, 50), then the nearest 10. */
	addedBand: v.optional(v.number()),
	/** How many in 10 said it helped, once 10 have answered. */
	helpedTenths: v.optional(v.number()),
	/** As `addedBand`. */
	remixedBand: v.optional(v.number()),
};

export const makerTypeValidator = v.union(
	v.literal("user"),
	v.literal("xolacer"),
	v.literal("partner"),
	v.literal("team")
);
export type MakerType = Infer<typeof makerTypeValidator>;

/**
 * The credit a kit shows, typed by the maker and never read from their
 * profile. Absent on a user's kit until they're first asked for it (at the
 * first Send a link). Withdrawal and account deletion turn it into "former".
 */
export const creditValidator = v.union(
	v.object({
		campus: v.optional(v.string()),
		firstName: v.string(),
		kind: v.literal("person"),
	}),
	v.object({ kind: v.literal("partner"), name: v.string() }),
	v.object({ kind: v.literal("team") }),
	v.object({ kind: v.literal("former") })
);
export type KitCredit = Infer<typeof creditValidator>;

/**
 * "Wording approved in writing by ‹partner› on ‹date›", as the admin who entered
 * a version of a partner's kit says it (#1246), for staff alone.
 */
export const partnerApprovalValidator = v.object({
	/** The day on the letter or email: "2026-12-18". */
	approvedOn: v.string(),
	/** Where the team keeps it: nothing is uploaded. */
	keptAt: v.string(),
});

/** Who on the team changed something, by their Clerk id, and when. */
export const changeValidator = v.object({ at: v.number(), by: v.string() });

export const shelfStateValidator = v.union(
	v.literal("none"),
	v.literal("listed"),
	v.literal("delisted"),
	v.literal("taken_down"),
	v.literal("withdrawn")
);

/** What an item's text says, the same shape as a tool memory item. */
const itemWords = {
	howToTell: v.string(),
	name: v.string(),
	/** The maker's "why it helped me". Never becomes a memory item. */
	note: v.optional(v.string()),
	steps: v.array(v.string()),
	whenToUse: v.string(),
};

const itemText = {
	...itemWords,
	/** Stable across versions; a new key when what the item opens changes. */
	itemKey: v.string(),
};

/** What Xolace flags in an item's words before anyone else reads them (#1191). */
export const wordingFlagValidator = v.union(
	v.literal("names_person"),
	v.literal("names_condition")
);
export type WordingFlag = Infer<typeof wordingFlagValidator>;

/** Why a review didn't put a kit on the shelf: the codes of `KIT_REVIEW_REASONS`. */
export const reviewReasonValidator = v.union(
	v.literal("content_gone"),
	v.literal("eating_disorders"),
	v.literal("extreme_cold"),
	v.literal("fasting"),
	v.literal("health_claim"),
	v.literal("medication"),
	v.literal("names_condition"),
	v.literal("names_person"),
	v.literal("self_harm"),
	v.literal("something_else"),
	v.literal("substances")
);

/** Why a kit or an item was taken down (#1248): `KIT_TAKEDOWN_REASONS`. */
export const takedownReasonValidator = v.union(
	v.literal("child_safety"),
	v.literal("eating_disorders"),
	v.literal("illegal"),
	v.literal("self_harm")
);

/** Any reason a maker can be given: a review's or a delisting's, or a takedown's. */
export const whyReasonValidator = v.union(
	...reviewReasonValidator.members,
	v.literal("child_safety"),
	v.literal("illegal")
);

/** What a review decides. */
export const reviewOutcomeValidator = v.union(
	v.literal("approved"),
	v.literal("changes_asked"),
	v.literal("rejected")
);
export type ReviewOutcome = Infer<typeof reviewOutcomeValidator>;

/** Where a review stands; `taken_back` by its maker before anyone decided. */
export const reviewStateValidator = v.union(
	v.literal("waiting"),
	v.literal("taken_back"),
	reviewOutcomeValidator
);

/**
 * What a review is about, when it isn't a kit's first way onto the shelf
 * (#1245): `update`, a new version of a kit on it; `content_gone`, one the
 * server opened itself, since something the listed version opens is gone; `fix`,
 * a changed version of a delisted kit, to put it back on the shelf, and
 * `link_fix`, one that opens its link again and nothing more (#1247).
 */
export const reviewKindValidator = v.union(
	v.literal("update"),
	v.literal("content_gone"),
	v.literal("fix"),
	v.literal("link_fix")
);

/** What a kit is reported for: the codes of `KIT_REPORT_REASONS` (#1247). */
export const reportReasonValidator = v.union(
	v.literal("child_safety"),
	v.literal("dangerous_advice"),
	v.literal("eating_disorders"),
	v.literal("harassment"),
	v.literal("medical_claims"),
	v.literal("private_info"),
	v.literal("self_harm"),
	v.literal("something_else")
);
export type ReportReason = Infer<typeof reportReasonValidator>;

/** Where someone in the app reports a kit from. */
export const appSurfaceValidator = v.union(
	v.literal("shelf"),
	v.literal("page"),
	v.literal("installed")
);

export const reportSurfaceValidator = v.union(
	appSurfaceValidator,
	v.literal("web")
);

/** `upheld` whatever was done about it; what that was is on the kit. */
export const reportCaseStateValidator = v.union(
	v.literal("open"),
	v.literal("dismissed"),
	v.literal("upheld")
);

/** What a maker is told a review decided; an app skips one it doesn't know. */
export const reviewNoticeValidator = v.union(
	reviewOutcomeValidator,
	v.literal("appeal_rejected"),
	v.literal("content_changes_asked"),
	v.literal("link_rejected"),
	v.literal("update_approved"),
	v.literal("update_changes_asked"),
	v.literal("update_rejected")
);
export type ReviewNotice = Infer<typeof reviewNoticeValidator>;

/**
 * What else is told in Your kits (#1247). To a maker: `delisted_by_report`, off
 * the shelf while someone looks; `delisted`, by the team, with why; `relisted`;
 * `submissions_paused`; `taken_down` and `item_taken_down`, with why (#1248). To
 * someone who reported a kit: `report_looked_at`, never what came of it. To
 * someone who had a copy of what was taken down: `copy_taken_down` or
 * `copy_item_taken_down`, never why.
 */
export const standingNoticeValidator = v.union(
	v.literal("delisted_by_report"),
	v.literal("delisted"),
	v.literal("relisted"),
	v.literal("submissions_paused"),
	v.literal("report_looked_at"),
	v.literal("taken_down"),
	v.literal("item_taken_down"),
	v.literal("copy_taken_down"),
	v.literal("copy_item_taken_down")
);
export type StandingNotice = Infer<typeof standingNoticeValidator>;

/** Who wrote an item's words, and which of Xolace's flags the maker kept. */
const itemProvenance = {
	draftedBy: v.union(v.literal("xolace"), v.literal("maker")),
	keptFlags: v.optional(v.array(wordingFlagValidator)),
};

/**
 * A Xolace item points at its content by a key that is the same on every
 * deployment, never a database id: an exercise by `exercises.title`, a track
 * by `audio_tracks.slug`, a Lantern read by `library_entries.slug`, a Xolacer
 * by specialty slug only, a piece by the maker's own piece.
 */
const keyedKind = v.union(
	v.literal("exercise"),
	v.literal("track"),
	v.literal("read"),
	v.literal("xolacer"),
	v.literal("piece")
);

export const plainActionValidator = v.union(
	v.object({ kind: v.literal("timer"), minutes: v.number() }),
	/** A slot the installer fills from their own people, e.g. "someone who makes you laugh". */
	v.object({ kind: v.literal("reach_out"), slot: v.string() })
);

/**
 * What Xolace flags in an item's words, and its wording for them, whole
 * fields, to take or leave. A flag can come with no wording at all.
 */
export const suggestionValidator = v.object({
	action: v.optional(plainActionValidator),
	flags: v.array(wordingFlagValidator),
	howToTell: v.optional(v.string()),
	name: v.optional(v.string()),
	/** Only before a kit is submitted (#1244): a draft has no notes yet. */
	note: v.optional(v.string()),
	/** Their words it flagged ("Kofi"); empty when it didn't say which. */
	says: v.array(v.string()),
	steps: v.optional(v.array(v.string())),
	whenToUse: v.optional(v.string()),
});

/** New words for the kit's name or its "for when…" line, if Xolace has some. */
const newWords = v.object({ xolaces: v.optional(v.string()) });

/**
 * What still mentions things only the maker knows, before a kit goes to review
 * (#1244): each part to change, with Xolace's words for it where it has some.
 */
export const kitWordingValidator = v.object({
	forWhen: v.optional(newWords),
	items: v.array(
		v.object({ itemKey: v.string(), suggestion: suggestionValidator })
	),
	name: v.optional(newWords),
});
export type KitWording = Infer<typeof kitWordingValidator>;

export const kitItemValidator = v.union(
	v.object({
		...itemText,
		...itemProvenance,
		contentKey: v.string(),
		kind: keyedKind,
	}),
	v.object({
		...itemText,
		...itemProvenance,
		kind: v.union(v.literal("vent"), v.literal("reflection")),
	}),
	v.object({
		...itemText,
		...itemProvenance,
		action: v.optional(plainActionValidator),
		kind: v.literal("plain"),
	})
);
/**
 * One item as its maker saves it (#1238): a kit item without its key, which
 * the server mints. A piece is the maker's own, by its id (#1239).
 */
const madeItem = {
	...itemWords,
	...itemProvenance,
	/** Editing a kit (`saveVersion`), or remixing one (`save`): the item it was, by its key there. */
	itemKey: v.optional(v.string()),
	/** The maker's own tool it was drafted from: they keep that, not a copy. */
	toolId: v.optional(v.id("memory_items")),
};
export const madeItemValidator = v.union(
	v.object({
		...madeItem,
		contentKey: v.string(),
		kind: keyedKind,
	}),
	v.object({
		...madeItem,
		kind: v.union(v.literal("vent"), v.literal("reflection")),
	}),
	v.object({
		...madeItem,
		action: v.optional(plainActionValidator),
		kind: v.literal("plain"),
	})
);
export type MadeItem = Infer<typeof madeItemValidator>;
export type KitItem = Infer<typeof kitItemValidator>;
export type KitItemKind = KitItem["kind"];

/**
 * One item a draft holds, before Xolace looks at its words: one of the maker's
 * own tools (#1238), an item of the kit they're remixing, or something of
 * Xolace's it picks from (#1239).
 */
export const draftToolValidator = v.object({
	action: v.optional(plainActionValidator),
	contentKey: v.optional(v.string()),
	howToTell: v.string(),
	/** Unique in the draft; nothing the app sends back. */
	key: v.string(),
	kind: v.union(
		v.literal("exercise"),
		v.literal("track"),
		v.literal("read"),
		v.literal("xolacer"),
		v.literal("piece"),
		v.literal("vent"),
		v.literal("reflection"),
		v.literal("plain")
	),
	name: v.string(),
	/** In the kit as drafted; the rest are offered beside them. */
	picked: v.boolean(),
	steps: v.array(v.string()),
	/** The tool it's drafted from, sent back on save. */
	toolId: v.optional(v.id("memory_items")),
	whenToUse: v.string(),
});

/** One item of a kit its maker is editing (`make.editing`): its key goes back on save. */
export const editingItemValidator = v.object({
	...draftToolValidator.fields,
	draftedBy: itemProvenance.draftedBy,
	/** Unset on what it doesn't hold yet: the maker's other tools. */
	itemKey: v.optional(v.string()),
	keptFlags: itemProvenance.keptFlags,
	note: itemWords.note,
});

/** Which way into the maker a kit started from (#1191): one maker, one draft. */
export const madeFromValidator = v.union(
	v.literal("tools"),
	v.literal("scratch"),
	v.literal("remix")
);
export type MadeFrom = Infer<typeof madeFromValidator>;

/**
 * Where an add came from (#1223, amending #1217's list): the shelf or a kit's
 * page in the app, or a link opened in the app or carried through an install.
 */
export const installSourceValidator = v.union(
	v.literal("shelf"),
	v.literal("link_in_app"),
	v.literal("link_after_install_referrer"),
	v.literal("link_after_install_paste")
);
export type InstallSource = Infer<typeof installSourceValidator>;

/**
 * A reach out slot's fill: a `person` memory item, or a contact kept on the
 * phone. `deviceKey` is a random key of that one install of the app, so the
 * phone that picked the contact knows the fill is still its own; it names
 * nothing about the person, the contact or the phone. Older fills have none.
 */
export const reachOutFillValidator = v.union(
	v.object({ personItemId: v.id("memory_items") }),
	v.object({ deviceKey: v.optional(v.string()), onDevice: v.literal(true) })
);

/** The moments that may offer a kit item unasked (#1195). */
export const experimentMomentValidator = v.union(
	v.literal("event_check_in"),
	v.literal("moment_check_in"),
	v.literal("solo_path"),
	v.literal("next_step")
);
export type ExperimentMoment = Infer<typeof experimentMomentValidator>;

/**
 * A stress experiment (#1251), on the check-in that asks about it after. It
 * names the item, never its words. `installId` and `itemKey` go with the item;
 * the rest stays, so the week's count holds.
 */
export const stressExperimentValidator = v.object({
	/** A crisis near it is counted on admin's Watch, so it isn't twice (`./watchCrises.ts`). */
	crisisFlagged: v.optional(v.literal(true)),
	/** Set once, when it's answered, dismissed or lapses (`./experimentCard.ts`). */
	endedAt: v.optional(v.number()),
	/** The check-in whose next step offered it. */
	fromCardId: v.optional(v.id("follow_up_cards")),
	installId: v.optional(v.id("kit_installs")),
	itemKey: v.optional(v.string()),
	moment: experimentMomentValidator,
	offeredAt: v.number(),
	/** The session it was offered on. Not the card's own: it isn't about that session. */
	sessionId: v.optional(v.id("sessions")),
});
export type StressExperiment = Infer<typeof stressExperimentValidator>;

/** One kit item in someone's installed kit: membership, never the words. */
export const installItemValidator = v.object({
	/**
	 * The maker's own tool the item stood for until it was forgotten or deleted
	 * (`./ownTools.ts`): undoing the forget points `toolId` back at it.
	 */
	goneToolId: v.optional(v.id("memory_items")),
	/** Back-offs for unasked offers (#1195): "heavier" answers, ignored offers. */
	heavierCount: v.optional(v.number()),
	ignoredCount: v.optional(v.number()),
	itemKey: v.string(),
	/**
	 * Set on the maker's copy when `toolId` is a tool of their own the item was
	 * drafted from (#1238): no kit tool was made, and the kit never deletes it.
	 */
	own: v.optional(v.literal(true)),
	/** Not offered again before this. */
	quietUntil: v.optional(v.number()),
	reachOut: v.optional(reachOutFillValidator),
	removed: v.optional(v.boolean()),
	timerMinutes: v.optional(v.number()),
	/** The tool chain the item became, or is (`own`): its first version's id. */
	toolId: v.id("memory_items"),
	/** Set while the words are their own, not the maker's (`./edits.ts`). */
	userEditedAt: v.optional(v.number()),
	/** The kit version this item last took its words from. */
	version: v.number(),
});
export type InstallItem = Infer<typeof installItemValidator>;

// ---- What a client reads. No maker id, ever (#1217). ----

export const clientMakerValidator = v.object({
	credit: v.optional(creditValidator),
	type: makerTypeValidator,
});

export const clientNeedValidator = v.object({
	label: v.string(),
	slug: v.string(),
});

/**
 * What a remix says of the kit it was made from (`./remix.ts`): its name and
 * maker, or neither ("a kit on Xolace").
 */
export const remixOfValidator = v.object({
	original: v.optional(
		v.object({ maker: clientMakerValidator, name: v.string() })
	),
});

export const kitCardValidator = v.object({
	coverKey: v.string(),
	id: v.id("kits"),
	itemKinds: v.array(v.string()),
	/** Their copy of a kit shared by link, which Xolace hasn't checked (#1240). */
	linkOnly: v.optional(v.literal(true)),
	maker: clientMakerValidator,
	name: v.string(),
	needs: v.array(clientNeedValidator),
	/** Set on a remix, however much it changed. */
	remixOf: v.optional(remixOfValidator),
});

export const clientItemValidator = v.object({
	action: v.optional(plainActionValidator),
	contentKey: v.optional(v.string()),
	howToTell: v.string(),
	itemKey: v.string(),
	kind: v.string(),
	name: v.string(),
	note: v.optional(v.string()),
	steps: v.array(v.string()),
	/** The content it opens is gone: draw it as a plain item marked unavailable. */
	unavailable: v.optional(v.literal(true)),
	whenToUse: v.string(),
});

/** How long lay between a stress experiment and a crisis, in bands (`./watchCrises.ts`). */
export const crisisGapValidator = v.union(
	v.literal("same_session"),
	v.literal("under_6h"),
	v.literal("6_to_24h")
);
export type CrisisGap = Infer<typeof crisisGapValidator>;

/** What a crisis flag says: a kit, an item and a moment, and nothing that leads to anyone. */
export const crisisFlagFields = {
	/** How many times in the week it came out the same. */
	cases: v.number(),
	/** The crisis came first: the offer shouldn't have been made. */
	crisisFirst: v.boolean(),
	gap: crisisGapValidator,
	itemKey: v.string(),
	moment: experimentMomentValidator,
};

/**
 * A flag on admin's Watch (#1255, #1198): for the team to look at, and nothing
 * acts on it. `at` orders them, and is only as exact as may be told: the time of
 * an admin's decision, the UTC day of a third "heavier", the UTC week of a crisis.
 */
export const watchFlagValidator = v.union(
	v.object({
		at: v.number(),
		kind: v.literal("banned"),
		kitId: v.id("kits"),
		reason: takedownReasonValidator,
	}),
	v.object({
		...crisisFlagFields,
		at: v.number(),
		kind: v.literal("crisis"),
		kitId: v.id("kits"),
	}),
	v.object({
		at: v.number(),
		itemKey: v.string(),
		kind: v.literal("heavier"),
		kitId: v.id("kits"),
	}),
	v.object({
		at: v.number(),
		caseId: v.id("kit_report_cases"),
		kind: v.literal("report"),
		kitId: v.id("kits"),
	})
);
export const watchKindValidator = v.union(
	...watchFlagValidator.members.map((m) => m.fields.kind)
);
export type WatchKind = Infer<typeof watchKindValidator>;
