import { Badge } from "@xolace/ui/components/badge";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@xolace/ui/components/card";
import { needLabel } from "../shelf-model";
import { kindLabel, type StaffItem } from "./item-label";
import { ItemTags, ItemWas, KitChanges, TakenOut } from "./kit-changes";
import type { KitDiff, Review, StaffVersion } from "./review-model";

const FLAG = {
	names_condition: "Names a condition",
	names_person: "Names a person",
} as const satisfies Record<StaffItem["keptFlags"][number], string>;

/**
 * A version of a kit, word for word and in the order the app draws it. What
 * the app doesn't show is marked: words Xolace drafted, and flags kept. With a
 * `diff`, so is what it changes on the shelf (#1245).
 */
export function KitVersion({
	diff,
	kind,
	version,
}: {
	diff?: KitDiff | null;
	kind?: Review["kind"];
	version: StaffVersion;
}) {
	const changes = new Map(diff?.items.map((item) => [item.itemKey, item]));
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
					{version.needs.map(needLabel).join(" · ")} · version {version.number}
				</p>
				{diff ? <KitChanges diff={diff} kind={kind} /> : null}
			</CardHeader>
			<CardContent>
				<ol className="flex flex-col divide-y-2 divide-line">
					{version.items.map((item) => (
						<KitItem
							diff={changes.get(item.itemKey)}
							item={item}
							key={item.itemKey}
						/>
					))}
				</ol>
				{diff ? <TakenOut items={diff.items} /> : null}
			</CardContent>
		</Card>
	);
}

function KitItem({
	diff,
	item,
}: {
	diff?: KitDiff["items"][number];
	item: StaffItem;
}) {
	return (
		<li className="flex flex-col gap-2 py-5 first:pt-0 last:pb-0">
			<div className="flex flex-wrap items-center gap-2">
				<span className="type-eyebrow text-ink-muted">{kindLabel(item)}</span>
				<ItemTags diff={diff} />
				{item.draftedBy === "xolace" ? (
					<Badge variant="sky">Drafted by Xolace</Badge>
				) : null}
				{item.keptFlags.map((flag) => (
					<Badge key={flag} variant="coral">
						{FLAG[flag]}, kept
					</Badge>
				))}
				{item.takenDown ? <Badge variant="coral">Taken down</Badge> : null}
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
			<ItemWas diff={diff} item={item} />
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
