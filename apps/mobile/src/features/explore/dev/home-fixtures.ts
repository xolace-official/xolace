import type { Id } from "@xolace/backend/dataModel";
import type { KitsSection } from "@/components/support-kit/support-kit-model";
import { art } from "@/features/explore/dev/covers";
import { type TrackId, trackOf } from "@/features/explore/dev/fixtures";
import type {
	ContinueCard,
	ForYou,
	HomeEntry,
	HomeTrack,
	ShelfTrack,
	ShortItem,
} from "@/features/explore/home/home-model";
import type { DayPhase } from "@/lib/day-phase";

const homeTrack = (id: TrackId): HomeTrack => ({ ...trackOf(id), plus: true });

const shelfTrack = (id: TrackId): ShelfTrack => {
	const t = trackOf(id);
	return {
		_id: t._id,
		attribution: t.attribution,
		family: t.family,
		slug: t.slug,
		thumbhash: t.thumbhash,
		thumbUrl: t.thumbUrl,
		title: t.title,
	};
};

const entry = (
	id: string,
	title: string,
	kind: HomeEntry["kind"],
	readMin: number,
	a: string,
	b: string
): HomeEntry => ({
	_id: `dev-${id}` as Id<"library_entries">,
	coverThumbUrl: art(a, b),
	dek: "",
	kind,
	plus: false,
	primarySubject: "sleep",
	readMin,
	slug: `dev-${id}`,
	title,
});

const ENTRIES = {
	breakk: entry(
		"breakk",
		"Taking a real break",
		"advice",
		3,
		"#E0F4EC",
		"#8CCBB0"
	),
	loud: entry(
		"loud",
		"Why your mind gets loud at night",
		"explainer",
		6,
		"#F6D3B8",
		"#E79A7E"
	),
	panic: entry(
		"panic",
		"What a panic attack is doing",
		"explainer",
		4,
		"#FCE1C8",
		"#E8A87C"
	),
	twoam: entry(
		"twoam",
		"Small things to try when sleep won’t come",
		"advice",
		4,
		"#DDE6F6",
		"#9DB2E0"
	),
	yes: entry(
		"yes",
		"When yes keeps costing you",
		"advice",
		4,
		"#FDE9C6",
		"#E3A857"
	),
} as const;

const letting = homeTrack("letting");
const thoughts = homeTrack("thoughts");
const SECONDS = 60;
const LEFT_MIN = 4;

export const CONT: readonly ContinueCard[] = [
	{
		id: letting._id,
		kind: "track",
		minutesLeft: LEFT_MIN,
		plus: true,
		positionSec: letting.durationSec - LEFT_MIN * SECONDS,
		track: letting,
		updatedAt: 3,
	},
	{
		entry: ENTRIES.loud,
		id: ENTRIES.loud._id,
		kind: "entry",
		percentRead: 40,
		plus: false,
		updatedAt: 2,
	},
	{
		id: thoughts._id,
		kind: "track",
		minutesLeft: 10,
		plus: true,
		positionSec: SECONDS,
		track: thoughts,
		updatedAt: 1,
	},
];

export const HOUR: Record<DayPhase, HomeTrack[]> = {
	dawn: ["softer", "first", "land"].map((id) => homeTrack(id as TrackId)),
	day: ["land", "clear", "naming"].map((id) => homeTrack(id as TrackId)),
	evening: ["home", "warm", "kinder"].map((id) => homeTrack(id as TrackId)),
	late: ["notonly", "quiet", "letting"].map((id) => homeTrack(id as TrackId)),
};

export const FOR_YOU: ForYou = {
	axis: "lifeArea",
	slug: "work",
	tracks: ["leave", "weight", "tide"].map((id) => homeTrack(id as TrackId)),
	word: "work",
};

export const FRESH: ShelfTrack[] = ["first", "tide", "naming", "toomuch"].map(
	(id) => shelfTrack(id as TrackId)
);

export const FEATURED: ShelfTrack = shelfTrack("setting");

export const SHORT: ShortItem[] = [
	{ kind: "track", plus: true, track: homeTrack("land") },
	{ entry: ENTRIES.twoam, kind: "entry", plus: false },
	{ kind: "track", plus: true, track: homeTrack("toomuch") },
	{ entry: ENTRIES.panic, kind: "entry", plus: false },
	{ kind: "track", plus: true, track: homeTrack("notonly") },
	{ entry: ENTRIES.breakk, kind: "entry", plus: false },
];

/** Explore's support kits section, as `kits.shelf.section` returns it. */
export const KITS: KitsSection = {
	kits: [
		{
			coverKey: "dawn",
			id: "kit_exam_night" as Id<"kits">,
			itemKinds: ["exercise", "plain", "vent", "plain"],
			maker: { credit: { kind: "team" }, type: "team" },
			name: "Exam night, sorted",
			needs: [{ label: "Exams", slug: "exams" }],
		},
		{
			coverKey: "fern",
			id: "kit_first_week" as Id<"kits">,
			itemKinds: ["xolacer", "track", "reflection"],
			maker: {
				credit: { campus: "KNUST", firstName: "Ama", kind: "person" },
				type: "xolacer",
			},
			name: "First week on campus",
			needs: [{ label: "New place", slug: "new_place" }],
		},
		{
			coverKey: "a-cover-from-the-future",
			id: "kit_sleep" as Id<"kits">,
			itemKinds: ["track", "hologram", "read"],
			maker: {
				credit: { kind: "partner", name: "Campus Care" },
				type: "partner",
			},
			name: "When sleep won't come",
			needs: [{ label: "Sleep", slug: "sleep" }],
		},
	],
	line: "What helps, from people who've been there",
	title: "Kits for exam season",
};
