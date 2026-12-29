const ROOT_EMOTIONS = [
	"anger",
	"sadness",
	"grief",
	"fear",
	"anxiety",
	"joy",
	"love",
	"surprise",
	"disgust",
	"shame",
	"guilt",
	"confusion",
	"numbness",
] as const;

const CHILD_EMOTION_PARENT = {
	calm: "joy",
	demotivation: "numbness",
	disappointment: "sadness",
	embarrassment: "shame",
	exhaustion: "numbness",
	frustration: "anger",
	gratitude: "joy",
	homesickness: "sadness",
	hope: "joy",
	hopelessness: "sadness",
	loneliness: "sadness",
	"not-belonging": "sadness",
	overwhelm: "anxiety",
	pride: "joy",
	regret: "guilt",
	relief: "joy",
	"self-doubt": "shame",
	stress: "anxiety",
	uncertainty: "confusion",
} as const;

export const PRIMARY_EMOTIONS = [
	...ROOT_EMOTIONS,
	...(Object.keys(
		CHILD_EMOTION_PARENT
	) as (keyof typeof CHILD_EMOTION_PARENT)[]),
] as const;

/**
 * The `classifierVersion` of an entry the classifier gave no reading of. Its emotion,
 * intensity and specificity only fill the row: nothing may treat them as how the person felt.
 */
export const UNREAD_VERSION = "unread";

export const isUnread = (row: { classifierVersion: string }) =>
	row.classifierVersion === UNREAD_VERSION;

export type PrimaryEmotion = (typeof PRIMARY_EMOTIONS)[number];

export function emotionFamily(emotion: string): string[] {
	return hasOwn(CHILD_EMOTION_PARENT, emotion)
		? [emotion, (CHILD_EMOTION_PARENT as Record<string, string>)[emotion]]
		: [emotion];
}

export function freeEmotionFamily(word: string): string[] {
	const w = word.trim().toLowerCase();
	return [...new Set([w, ...emotionFamily(canonicalFacet("emotion", w))])];
}

function hasOwn(obj: object, key: string): boolean {
	return Object.hasOwn(obj, key);
}

export const THEMATIC_TAGS = [
	"work",
	"relationships",
	"family",
	"identity",
	"health",
	"finances",
	"purpose",
	"self-worth",
	"loss",
	"change",
	"conflict",
	"isolation",
	"achievement",
	"creativity",
	"trauma",
	"abuse",
	"neglect",
	"studies",
	"friendships",
	"romance",
	"belonging",
	"settling-in",
	"future",
	"burnout",
	"sleep",
	"parenting",
	"caregiving",
	"addiction",
	"body-image",
	"social-media",
	"housing",
	"news",
	"comparison",
] as const;

export type ThematicTag = (typeof THEMATIC_TAGS)[number];

export const DOMAINS = [
	"self",
	"purpose",
	"work",
	"love",
	"family",
	"belonging",
	"health",
	"money",
] as const;

export type Domain = (typeof DOMAINS)[number];

export const DOMAIN_LABELS: Record<Domain, string> = {
	belonging: "Belonging",
	family: "Family",
	health: "Health & Rest",
	love: "Love & Friendship",
	money: "Money & Home",
	purpose: "Purpose & Future",
	self: "Self",
	work: "Work & Studies",
};

export const LIFE_AREA_HOME: Record<
	ThematicTag,
	Domain | "texture" | "sensitive"
> = {
	abuse: "sensitive",
	achievement: "texture",
	addiction: "sensitive",
	belonging: "belonging",
	"body-image": "self",
	burnout: "work",
	caregiving: "family",
	change: "texture",
	comparison: "self",
	conflict: "texture",
	creativity: "purpose",
	family: "family",
	finances: "money",
	friendships: "love",
	future: "purpose",
	health: "health",
	housing: "money",
	identity: "self",
	isolation: "belonging",
	loss: "texture",
	neglect: "sensitive",
	news: "texture",
	parenting: "family",
	purpose: "purpose",
	relationships: "love",
	romance: "love",
	"self-worth": "self",
	"settling-in": "belonging",
	sleep: "health",
	"social-media": "belonging",
	studies: "work",
	trauma: "sensitive",
	work: "work",
};

export const lifeAreasOf = (domain: Domain): ThematicTag[] =>
	THEMATIC_TAGS.filter((tag) => LIFE_AREA_HOME[tag] === domain);

const LEGACY_LIFE_AREA: Record<string, ThematicTag> = {
	direction: "purpose",
	"self-awareness": "identity",
};

export function domainOf(tag: string): Domain | null {
	let area: ThematicTag | null = null;
	if (hasOwn(LIFE_AREA_HOME, tag)) {
		area = tag as ThematicTag;
	} else if (hasOwn(LEGACY_LIFE_AREA, tag)) {
		area = LEGACY_LIFE_AREA[tag];
	}
	if (!area) {
		return null;
	}
	const home = LIFE_AREA_HOME[area];
	return home === "texture" || home === "sensitive" ? null : home;
}

const ALIASES: Record<"emotion" | "lifeArea", Record<string, string>> = {
	emotion: {
		afraid: "fear",
		angry: "anger",
		anxious: "anxiety",
		apathy: "numbness",
		ashamed: "shame",
		bereavement: "grief",
		betrayal: "anger",
		bitterness: "anger",
		despair: "sadness",
		desperate: "anxiety",
		desperation: "anxiety",
		disconnection: "sadness",
		dread: "fear",
		emptiness: "sadness",
		frightened: "fear",
		grieving: "grief",
		guilty: "guilt",
		heartache: "grief",
		heartbreak: "grief",
		heartbroken: "grief",
		helplessness: "sadness",
		homesick: "homesickness",
		hopeful: "hope",
		hopeless: "hopelessness",
		humiliation: "shame",
		hurt: "sadness",
		inadequacy: "shame",
		insecurity: "anxiety",
		isolation: "sadness",
		lonely: "loneliness",
		nervousness: "anxiety",
		"out-of-place": "not-belonging",
		overwhelmed: "overwhelm",
		pain: "sadness",
		panic: "anxiety",
		rage: "anger",
		rejection: "sadness",
		remorse: "guilt",
		resentment: "anger",
		resignation: "numbness",
		revulsion: "disgust",
		sad: "sadness",
		scared: "fear",
		"self-doubting": "self-doubt",
		sorrow: "sadness",
		stressed: "stress",
		terrified: "fear",
		terror: "fear",
		uncertain: "uncertainty",
		unmotivated: "demotivation",
		worried: "anxiety",
		worry: "anxiety",
		worthlessness: "shame",
	},
	lifeArea: {
		"grief-and-loss": "loss",
		"life-after-uni": "future",
		money: "finances",
		wellbeing: "health",
	},
};

export function canonicalFacet(axis: string, slug: string): string {
	if (!hasOwn(ALIASES, axis)) {
		return slug;
	}
	const aliases = (ALIASES as Record<string, Record<string, string>>)[axis];
	return hasOwn(aliases, slug) ? aliases[slug] : slug;
}
