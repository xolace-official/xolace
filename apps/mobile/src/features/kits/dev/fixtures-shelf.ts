import type { Id } from "@xolace/backend/dataModel";
import type {
	KitCard,
	KitMaker,
} from "@/components/support-kit/support-kit-model";
import type { ShelfRead } from "../shelf/shelf-model";

const NEEDS = {
	exams: { label: "Exams", slug: "exams" },
	sleep: { label: "Can't sleep", slug: "cant-sleep" },
	sunday: { label: "Sunday dread", slug: "sunday-dread" },
};

const card = (
	name: string,
	coverKey: string,
	maker: KitMaker,
	needs: KitCard["needs"],
	itemKinds: KitCard["itemKinds"]
): KitCard => ({
	coverKey,
	id: `kit_${coverKey}` as Id<"kits">,
	itemKinds,
	maker,
	name,
	needs,
});

const TEAM = card(
	"Exam night, sorted",
	"dawn",
	{ credit: { kind: "team" }, type: "team" },
	[NEEDS.exams],
	["exercise", "plain", "xolacer"]
);
const STUDENT = card(
	"Night before the exam",
	"ember",
	{
		credit: { campus: "UG", firstName: "Kwame", kind: "person" },
		type: "user",
	},
	[NEEDS.exams, NEEDS.sleep],
	["exercise", "plain", "track", "plain"]
);
const REMIX: KitCard = {
	...card(
		"Sunday dread, sorted",
		"clay",
		{
			credit: { campus: "KNUST", firstName: "Efua", kind: "person" },
			type: "user",
		},
		[NEEDS.sunday],
		["plain", "read", "plain"]
	),
	remixOf: {},
};
const XOLACER = card(
	"Exam week, with help",
	"fern",
	{
		credit: { campus: "KNUST", firstName: "Ama", kind: "person" },
		type: "xolacer",
	},
	[NEEDS.exams],
	["xolacer", "reflection", "plain", "read"]
);
const PARTNER = card(
	"When sleep won't come",
	"dusk",
	{ credit: { kind: "partner", name: "Campus Care" }, type: "partner" },
	[NEEDS.sleep],
	["plain", "exercise", "track"]
);

export const SHELF: NonNullable<ShelfRead> = {
	fromStudents: [STUDENT, REMIX],
	fromXolacersAndPartners: [XOLACER, PARTNER],
	needs: Object.values(NEEDS),
	newest: [REMIX, PARTNER, STUDENT, XOLACER, TEAM],
	season: { kits: [TEAM, STUDENT, XOLACER], title: "Kits for exam season" },
};

export const EMPTY_SHELF: NonNullable<ShelfRead> = {
	fromStudents: [],
	fromXolacersAndPartners: [],
	needs: [NEEDS.exams],
	newest: [],
};
