import { Badge } from "@xolace/ui/components/badge";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@xolace/ui/components/card";
import type { StaffVersion } from "./review-model";

/** The app's words for each kind (`apps/mobile/src/components/support-kit/copy.ts`). */
const KIND: Record<string, string> = {
	exercise: "Exercise",
	piece: "The maker's piece",
	plain: "Something to do",
	read: "Lantern read",
	reflection: "A reflection",
	track: "Track",
	vent: "A vent",
	xolacer: "A Xolacer",
};

const FLAG = {
	names_condition: "Names a condition",
	names_person: "Names a person",
} as const satisfies Record<StaffItem["keptFlags"][number], string>;

type StaffItem = StaffVersion["items"][number];

function kindLabel({ action, kind }: StaffItem): string {
	if (action?.kind === "timer") {
		return `${action.minutes}-minute timer`;
	}
	if (action?.kind === "reach_out") {
		return `Reach out: ${action.slot}`;
	}
	return KIND[kind] ?? kind;
}

/**
 * A version of a kit, word for word and in the order the app draws it. What
 * the app doesn't show is marked: words Xolace drafted, and flags kept.
 */
export function KitVersion({ version }: { version: StaffVersion }) {
	const forWhen = version.forWhen.trim();
	return (
		<Card>
			<CardHeader>
				<CardTitle>{version.name}</CardTitle>
				<p>
					For {forWhen.charAt(0).toLowerCase()}
					{forWhen.slice(1)}
				</p>
				<p className="type-small text-ink-muted">
					{version.needs.map(({ label }) => label).join(" · ")} · version{" "}
					{version.number}
				</p>
			</CardHeader>
			<CardContent>
				<ol className="flex flex-col divide-y-2 divide-line">
					{version.items.map((item) => (
						<KitItem item={item} key={item.itemKey} />
					))}
				</ol>
			</CardContent>
		</Card>
	);
}

function KitItem({ item }: { item: StaffItem }) {
	return (
		<li className="flex flex-col gap-2 py-5 first:pt-0 last:pb-0">
			<div className="flex flex-wrap items-center gap-2">
				<span className="type-eyebrow text-ink-muted">{kindLabel(item)}</span>
				{item.draftedBy === "xolace" ? (
					<Badge variant="sky">Drafted by Xolace</Badge>
				) : null}
				{item.keptFlags.map((flag) => (
					<Badge key={flag} variant="coral">
						{FLAG[flag]}, kept
					</Badge>
				))}
				{item.unavailable ? (
					<Badge variant="ember">What it opens is gone</Badge>
				) : null}
			</div>
			<h3 className="font-semibold text-ink">{item.name}</h3>
			<Words label="When">{item.whenToUse}</Words>
			{item.steps.length > 0 ? (
				<ol className="list-decimal pl-5">
					{item.steps.map((step, n) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: steps can repeat; the order is the identity
						<li key={n}>{step}</li>
					))}
				</ol>
			) : null}
			<Words label="How to tell it's helping">{item.howToTell}</Words>
			<Words label="The maker's note">{item.note}</Words>
			{item.contentKey ? (
				<p className="type-small text-ink-muted">
					Opens <code>{item.contentKey}</code>
				</p>
			) : null}
		</li>
	);
}

function Words({ children, label }: { children?: string; label: string }) {
	return children ? (
		<p>
			<span className="text-ink-muted">{label}: </span>
			{children}
		</p>
	) : null;
}
