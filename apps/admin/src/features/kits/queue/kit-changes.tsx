import { Badge } from "@xolace/ui/components/badge";
import { needLabel } from "../shelf-model";
import { kindLabel, type StaffItem } from "./item-label";
import type { KitDiff, Review } from "./review-model";

/**
 * What a new version changes against the one on the shelf (#1245), or a
 * fix against the one that was delisted (#1247), drawn on the
 * version itself: what it says now is in place, what it said before under it.
 */

type ItemDiff = KitDiff["items"][number];
type Was = NonNullable<ItemDiff["was"]>;

/** Each thing an item says or does that's different now, as it was. */
const wasLines = (was: Was, item: StaffItem) =>
	[
		{ from: kindLabel(was), label: "Does", to: kindLabel(item) },
		{ from: was.name, label: "Name", to: item.name },
		{ from: was.whenToUse, label: "When", to: item.whenToUse },
		{
			from: was.steps.join(" / "),
			label: "Steps",
			to: item.steps.join(" / "),
		},
		{
			from: was.howToTell,
			label: "How to tell it's helping",
			to: item.howToTell,
		},
		{ from: was.note ?? "", label: "The maker's note", to: item.note ?? "" },
	].filter(({ from, to }) => from !== to);

export function ItemTags({ diff }: { diff?: ItemDiff }) {
	return (
		<>
			{diff?.change === "added" ? <Badge variant="mint">New</Badge> : null}
			{diff?.reworded ? <Badge variant="sky">Reworded</Badge> : null}
			{diff?.actionChanged ? (
				<Badge variant="ember">What it does changed</Badge>
			) : null}
		</>
	);
}

/** What one item said before, line by line; nothing for one that's new or the same. */
export function ItemWas({ diff, item }: { diff?: ItemDiff; item: StaffItem }) {
	return diff?.was ? <WasLines lines={wasLines(diff.was, item)} /> : null;
}

function WasLines({
	lines,
}: {
	lines: { from: string; label: string; verb?: string }[];
}) {
	return (
		<dl className="border-line border-l-2 pl-3 text-ink-muted">
			{lines.map(({ from, label, verb = "was" }) => (
				<div key={label}>
					<dt className="inline">
						{label} {verb}:{" "}
					</dt>
					<dd className="inline">
						{from ? <del>{from}</del> : "nothing written"}
					</dd>
				</div>
			))}
		</dl>
	);
}

/** Over the items: which version it replaces, and what changed about the kit itself. */
export function KitChanges({
	diff,
	kind,
}: {
	diff: KitDiff;
	kind?: Review["kind"];
}) {
	const { coverKey, forWhen, items, name, needs, reordered, since } = diff;
	const lines = [
		{ from: name, label: "Name" },
		{ from: forWhen, label: "For when" },
		{ from: coverKey, label: "Cover" },
		{
			from: needs?.map(needLabel).join(" · "),
			label: "Needs",
			verb: "were",
		},
	].flatMap(({ from, ...line }) =>
		from === undefined ? [] : [{ ...line, from }]
	);
	const same = lines.length === 0 && items.length === 0 && !reordered;
	const against =
		kind === "fix" || kind === "link_fix"
			? `version ${since}, which was delisted`
			: `version ${since}, which is on the shelf`;
	return (
		<section aria-label="What changes" className="flex flex-col gap-2">
			<p className="type-small text-ink-muted">
				{same ? `The same as ${against}` : `Against ${against}`}
				{reordered ? ". The items come in another order" : ""}.
			</p>
			{lines.length > 0 ? <WasLines lines={lines} /> : null}
		</section>
	);
}

/** The items the new version leaves out. */
export function TakenOut({ items }: { items: KitDiff["items"] }) {
	const out = items.flatMap(({ change, was }) =>
		change === "removed" && was ? [was] : []
	);
	return out.length === 0 ? null : (
		<section aria-label="Taken out" className="flex flex-col gap-2 pt-5">
			<div>
				<Badge variant="coral">Taken out</Badge>
			</div>
			<ul className="list-disc pl-5 text-ink-muted">
				{out.map((item) => (
					<li key={item.itemKey}>
						<del>{item.name}</del> ({kindLabel(item)})
					</li>
				))}
			</ul>
		</section>
	);
}
