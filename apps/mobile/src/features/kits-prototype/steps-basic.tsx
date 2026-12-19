// PROTOTYPE (#1191): the "for when" and "name it" steps, shared by B and D. Throwaway.
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { cn } from "@/lib/cn";
import { COPY, COVERS, NEEDS, type ProtoDraft } from "./fixtures";
import { Chip, Field, KitCover } from "./parts";

type Meta = Omit<ProtoDraft, "items">;

export function StepForWhen({
	kit,
	onChange,
}: {
	kit: Meta;
	onChange: (k: Meta) => void;
}) {
	return (
		<>
			<AppText variant="title">When is this kit for?</AppText>
			<View className="rounded-card bg-surface p-3">
				<Field
					onChange={(forWhen) => onChange({ ...kit, forWhen })}
					placeholder="The night before an exam, when…"
					value={kit.forWhen}
				/>
			</View>
			<AppText color="muted" variant="callout">
				What's it about? Pick up to three
			</AppText>
			<View className="flex-row flex-wrap gap-2">
				{NEEDS.map((n) => (
					<Chip
						key={n}
						label={n}
						on={kit.needs.includes(n)}
						onPress={() =>
							onChange({
								...kit,
								needs: kit.needs.includes(n)
									? kit.needs.filter((x) => x !== n)
									: [...kit.needs, n].slice(-3),
							})
						}
					/>
				))}
			</View>
		</>
	);
}

export function StepName({
	kit,
	onChange,
}: {
	kit: Meta;
	onChange: (k: Meta) => void;
}) {
	return (
		<>
			<AppText variant="title">Name it</AppText>
			<View className="flex-row items-center gap-3 rounded-card bg-surface p-3">
				<KitCover cover={kit.cover} size={48} />
				<View className="flex-1">
					<Field
						big
						onChange={(name) => onChange({ ...kit, name })}
						placeholder="Name your kit"
						value={kit.name}
					/>
				</View>
			</View>
			<View className="flex-row flex-wrap gap-2">
				{COPY.nameIdeas.map((n) => (
					<Chip
						key={n}
						label={n}
						on={kit.name === n}
						onPress={() => onChange({ ...kit, name: n })}
					/>
				))}
			</View>
			<AppText color="muted" variant="callout">
				Cover
			</AppText>
			<View className="flex-row flex-wrap gap-3">
				{COVERS.map((c, i) => (
					<PressScale
						className={cn(
							"rounded-tile p-0.5",
							kit.cover === i && "border-2 border-accent"
						)}
						key={c.join()}
						onPress={() => onChange({ ...kit, cover: i })}
					>
						<KitCover cover={i} size={56} />
					</PressScale>
				))}
			</View>
			<AppText color="subtle" variant="caption">
				{COPY.disclaimer}
			</AppText>
		</>
	);
}
