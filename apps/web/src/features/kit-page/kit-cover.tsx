import { Layers } from "lucide-react";

/** The app's fixed set of covers, in this site's colours; an unknown key draws the first. */
const COVERS: Readonly<Record<string, string>> = {
	clay: "from-coral-soft to-coral",
	dawn: "from-lavender-soft to-lavender",
	dusk: "from-pink-soft to-lavender-lip",
	ember: "from-ember-soft to-ember",
	fern: "from-mint-soft to-mint",
	stone: "from-surface-sunken to-ink-muted",
};

/** A kit's cover on a small pile of cards. */
export function KitCover({ coverKey }: { coverKey: string }) {
	const wash = Object.hasOwn(COVERS, coverKey) ? COVERS[coverKey] : COVERS.dawn;
	const card = `absolute inset-0 rounded-3xl bg-linear-to-br ${wash}`;
	return (
		<div aria-hidden className="relative m-3 size-32">
			<div className={`${card} -rotate-8 opacity-30`} />
			<div className={`${card} rotate-6 opacity-50`} />
			<div className={`${card} flex items-center justify-center text-ink`}>
				<Layers className="size-12" />
			</div>
		</div>
	);
}
