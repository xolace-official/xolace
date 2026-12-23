import {
	AudioLines,
	BookOpen,
	type LucideIcon,
	Music,
	Sparkles,
	SquarePen,
	Users,
	Wind,
} from "lucide-react";

import { KIT_WEB } from "./copy";
import { itemKind, itemLabel } from "./kit-page-model";
import type { PublicKitItem } from "./read-kit-page";

const ICON: Readonly<Record<ReturnType<typeof itemKind>, LucideIcon>> = {
	exercise: Wind,
	piece: Music,
	plain: SquarePen,
	read: BookOpen,
	reflection: Sparkles,
	track: Music,
	vent: AudioLines,
	xolacer: Users,
};

function Field({ label, text }: { label: string; text: string }) {
	return (
		<div>
			<p className="type-caption text-ink-muted">{label}</p>
			<p className="type-body">{text}</p>
		</div>
	);
}

/** One kit item, read-only: nothing opens or plays on the web. */
export function KitItem({ item }: { item: PublicKitItem }) {
	const Icon = ICON[itemKind(item)];
	return (
		<li className="flex flex-col gap-3 rounded-lg border-2 border-line bg-surface p-5">
			<p className="type-caption flex items-center gap-2 text-ink-muted">
				<span className="flex size-8 items-center justify-center rounded-full bg-lavender-soft text-lavender-text">
					<Icon aria-hidden className="size-4" />
				</span>
				{itemLabel(item)}
			</p>
			<h3 className="type-h3">{item.name}</h3>
			<Field label={KIT_WEB.item.whenToUse} text={item.whenToUse} />
			{item.steps.length > 0 ? (
				<div>
					<p className="type-caption text-ink-muted">{KIT_WEB.item.steps}</p>
					<ol className="type-body list-inside list-decimal">
						{item.steps.map((step, at) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: steps are fixed text in a fixed order.
							<li key={at}>{step}</li>
						))}
					</ol>
				</div>
			) : null}
			{item.howToTell ? (
				<Field label={KIT_WEB.item.howToTell} text={item.howToTell} />
			) : null}
			{item.note ? (
				<p className="type-body text-ink-muted italic">{`“${item.note}”`}</p>
			) : null}
		</li>
	);
}
