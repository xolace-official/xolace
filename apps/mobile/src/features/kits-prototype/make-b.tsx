// PROTOTYPE (#1191) variant B: step by step; you commit each step. Throwaway.
import { useState } from "react";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { CtaButton } from "@/components/shared/cta-button";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { cn } from "@/lib/cn";
import { useTokenColor } from "@/lib/use-token-color";
import {
	COPY,
	COVERS,
	type MakePath,
	MY_TOOL_CHOICES,
	NEEDS,
	type ProtoDraft,
	type ProtoItem,
	seedDraft,
	XOLACE_CONTENT,
} from "./fixtures";
import {
	applyFlag,
	Chip,
	Field,
	finishKit,
	ItemLine,
	KitCover,
	pickItemToAdd,
} from "./parts";

const STEPS = ["For when", "Pick", "Tidy", "Name"] as const;

function Check({ on }: { on: boolean }) {
	const ink = useTokenColor("accent-foreground");
	return (
		<View
			className={cn(
				"h-6 w-6 items-center justify-center rounded-full border",
				on ? "border-accent bg-accent" : "border-border"
			)}
		>
			{on ? (
				<Icon
					color={ink}
					name={{ android: "check", ios: "checkmark" }}
					size={12}
					weight="bold"
				/>
			) : null}
		</View>
	);
}

export function MakeB({ from }: { from: MakePath }) {
	const insets = useSafeAreaInsets();
	const seed = seedDraft(from);
	const [kit, setKit] = useState<ProtoDraft>(seed);
	const [step, setStep] = useState(0);
	const [tidyAt, setTidyAt] = useState(0);
	const pool: ProtoItem[] = [
		...(from === "remix" ? seed.items : MY_TOOL_CHOICES),
		...XOLACE_CONTENT.filter(
			(x) => !seed.items.some((s) => s.kind === x.kind && s.name === x.name)
		),
	];
	const picked = (i: ProtoItem) => kit.items.some((k) => k.key === i.key);
	const toggle = (i: ProtoItem) =>
		setKit({
			...kit,
			items: picked(i)
				? kit.items.filter((k) => k.key !== i.key)
				: [...kit.items, { ...i }].slice(0, 8),
		});
	const toTidy = kit.items.filter((i) => i.flag);
	const current = toTidy[Math.min(tidyAt, toTidy.length - 1)];
	const resolve = (next: ProtoItem) => {
		setKit({
			...kit,
			items: kit.items.map((k) => (k.key === next.key ? next : k)),
		});
		setTidyAt(0);
	};
	const canNext = [
		kit.forWhen.length > 0 && kit.needs.length > 0,
		kit.items.length >= 3,
		true,
		kit.name.length > 0,
	][step];

	return (
		<View className="flex-1">
			<View className="flex-row gap-1.5 px-4 pt-1 pb-3">
				{STEPS.map((s, i) => (
					<View className="flex-1 gap-1" key={s}>
						<View
							className={cn(
								"h-1 rounded-full",
								i <= step ? "bg-accent" : "bg-surface-secondary"
							)}
						/>
						<AppText
							color={i === step ? "foreground" : "subtle"}
							variant="caption"
						>
							{s}
						</AppText>
					</View>
				))}
			</View>
			<ScrollView
				contentContainerClassName="gap-4 px-5"
				contentContainerStyle={{ paddingBottom: insets.bottom + 160 }}
				keyboardShouldPersistTaps="handled"
			>
				{step === 0 ? (
					<>
						<AppText variant="title">When is this kit for?</AppText>
						<View className="rounded-card bg-surface p-3">
							<Field
								onChange={(forWhen) => setKit({ ...kit, forWhen })}
								placeholder="The night before an exam, when…"
								value={kit.forWhen}
							/>
						</View>
						<AppText color="muted" variant="callout">
							Pick up to three
						</AppText>
						<View className="flex-row flex-wrap gap-2">
							{NEEDS.map((n) => (
								<Chip
									key={n}
									label={n}
									on={kit.needs.includes(n)}
									onPress={() =>
										setKit({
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
				) : null}
				{step === 1 ? (
					<>
						<AppText variant="title">What goes in it?</AppText>
						<AppText
							color="muted"
							variant="callout"
						>{`${kit.items.length} picked · 3 to 8`}</AppText>
						<AppText variant="overline">
							{from === "remix" ? "FROM THE KIT" : "THINGS THAT HELP YOU"}
						</AppText>
						{pool
							.slice(
								0,
								from === "remix" ? seed.items.length : MY_TOOL_CHOICES.length
							)
							.map((i) => (
								<PressScale key={i.key} onPress={() => toggle(i)}>
									<ItemLine item={i} right={<Check on={picked(i)} />} />
								</PressScale>
							))}
						<AppText variant="overline">FROM XOLACE</AppText>
						{pool
							.slice(
								from === "remix" ? seed.items.length : MY_TOOL_CHOICES.length
							)
							.map((i) => (
								<PressScale key={i.key} onPress={() => toggle(i)}>
									<ItemLine item={i} right={<Check on={picked(i)} />} />
								</PressScale>
							))}
						<PressScale
							onPress={() =>
								pickItemToAdd((it) =>
									setKit({ ...kit, items: [...kit.items, it] })
								)
							}
						>
							<AppText color="accent" variant="callout" weight="semibold">
								Write your own, or make a piece…
							</AppText>
						</PressScale>
					</>
				) : null}
				{step === 2 ? (
					<>
						<AppText variant="title">Tidy the words</AppText>
						{current ? (
							<View className="gap-3 rounded-card bg-surface p-4">
								<AppText
									color="muted"
									variant="footnote"
								>{`${toTidy.length} to look at`}</AppText>
								<AppText variant="headline">{current.name}</AppText>
								<AppText color="muted" variant="callout">
									{current.flag?.reason}
								</AppText>
								<View className="gap-1 rounded-row bg-surface-secondary p-3">
									<AppText color="subtle" variant="caption">
										YOURS
									</AppText>
									<AppText variant="callout">
										{current.flag?.field === "name"
											? current.name
											: current.whenToUse}
									</AppText>
								</View>
								<View className="gap-1 rounded-row bg-accent-wash p-3">
									<AppText color="accentInk" variant="caption">
										XOLACE SUGGESTS
									</AppText>
									<AppText variant="callout">
										{current.flag?.suggestion}
									</AppText>
								</View>
								<View className="flex-row gap-2">
									<Chip
										label="Use Xolace's"
										on
										onPress={() => resolve(applyFlag(current))}
									/>
									<Chip
										label="Keep mine"
										onPress={() => resolve({ ...current, flag: undefined })}
									/>
								</View>
							</View>
						) : (
							<AppText color="muted" variant="callout">
								All tidy. Every item makes sense to someone who isn't you.
							</AppText>
						)}
					</>
				) : null}
				{step === 3 ? (
					<>
						<AppText variant="title">Name it</AppText>
						<View className="rounded-card bg-surface p-3">
							<Field
								big
								onChange={(name) => setKit({ ...kit, name })}
								placeholder="Name your kit"
								value={kit.name}
							/>
						</View>
						<View className="flex-row flex-wrap gap-2">
							{COPY.nameIdeas.map((n) => (
								<Chip
									key={n}
									label={n}
									on={kit.name === n}
									onPress={() => setKit({ ...kit, name: n })}
								/>
							))}
						</View>
						<View className="flex-row flex-wrap gap-3">
							{COVERS.map((c, i) => (
								<PressScale
									className={cn(
										"rounded-tile p-0.5",
										kit.cover === i && "border-2 border-accent"
									)}
									key={c.join()}
									onPress={() => setKit({ ...kit, cover: i })}
								>
									<KitCover cover={i} size={56} />
								</PressScale>
							))}
						</View>
						<AppText color="subtle" variant="caption">
							{COPY.disclaimer}
						</AppText>
					</>
				) : null}
			</ScrollView>
			<View
				className="absolute inset-x-0 bottom-0 flex-row items-center gap-3 bg-background px-4 pt-3"
				style={{ paddingBottom: insets.bottom + 72 }}
			>
				{step > 0 ? (
					<PressScale className="px-3" onPress={() => setStep(step - 1)}>
						<AppText color="muted" variant="callout">
							Back
						</AppText>
					</PressScale>
				) : null}
				<View className="flex-1">
					<CtaButton
						disabled={!canNext}
						label={step === 3 ? "Save kit" : "Next"}
						onPress={() => (step === 3 ? finishKit(kit) : setStep(step + 1))}
					/>
				</View>
			</View>
		</View>
	);
}
