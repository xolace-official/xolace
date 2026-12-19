// PROTOTYPE (#1191) variant C: Xolace asks a few questions; the kit builds above the thread. Throwaway.
import { useRef, useState } from "react";
import { ScrollView, type ScrollViewInstance, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { CtaButton } from "@/components/shared/cta-button";
import { cn } from "@/lib/cn";
import {
	COPY,
	draftForNeed,
	INSTALLED_KIT,
	type MakePath,
	NEEDS,
	type ProtoDraft,
	seedDraft,
	XOLACE_CONTENT,
} from "./fixtures";
import { applyFlag, Chip, finishKit, KindIcon, KitCover } from "./parts";

interface Msg {
	from: "xolace" | "you";
	id: number;
	text: string;
}
interface Ask {
	choices: { label: string; run: () => void }[];
	text: string;
}

export function MakeC({ from }: { from: MakePath }) {
	const insets = useSafeAreaInsets();
	const scroll = useRef<ScrollViewInstance>(null);
	const [kit, setKit] = useState<ProtoDraft>(seedDraft(from));
	const [msgs, setMsgs] = useState<Msg[]>([]);
	const [done, setDone] = useState(false);

	const say = (
		you: string,
		next: (k: ProtoDraft) => Ask | null,
		k: ProtoDraft
	) => {
		setKit(k);
		const ask = next(k);
		setMsgs((m) => [
			...m,
			{ from: "xolace", id: m.length, text: current.text },
			{ from: "you", id: m.length + 1, text: you },
		]);
		setCurrent(
			ask ?? { choices: [], text: "Here's your kit. Save it, or keep talking." }
		);
		if (!ask) {
			setDone(true);
		}
		setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50);
	};

	const askName = (k: ProtoDraft): Ask => ({
		choices: [...COPY.nameIdeas.slice(0, 2), k.name]
			.filter(Boolean)
			.map((n) => ({
				label: n,
				run: () => say(n, () => null, { ...k, name: n }),
			})),
		text: "What should it be called?",
	});
	const askAdd = (k: ProtoDraft): Ask => ({
		choices: [
			{
				label: "A vent",
				run: () =>
					say("A vent", askName, {
						...k,
						items: [...k.items, { ...XOLACE_CONTENT[1] }],
					}),
			},
			{
				label: "A reflection",
				run: () =>
					say("A reflection", askName, {
						...k,
						items: [...k.items, { ...XOLACE_CONTENT[2] }],
					}),
			},
			{
				label: "A piece for it",
				run: () => say("A piece for it (opens Make)", askName, k),
			},
			{ label: "That's it", run: () => say("That's it", askName, k) },
		],
		text: "Anything else? A lot of people add a way to let it out.",
	});
	const askFlag = (k: ProtoDraft): Ask => {
		const item = k.items.find((i) => i.flag);
		if (!item?.flag) {
			return askAdd(k);
		}
		const swap = (fixed: typeof item) => ({
			...k,
			items: k.items.map((i) => (i.key === item.key ? fixed : i)),
		});
		return {
			choices: [
				{
					label: "Use that",
					run: () => say("Use that", askFlag, swap(applyFlag(item))),
				},
				{
					label: "Keep mine",
					run: () =>
						say("Keep mine", askFlag, swap({ ...item, flag: undefined })),
				},
			],
			text: `\u201c${item.flag.field === "name" ? item.name : item.whenToUse}\u201d: ${item.flag.reason} How about \u201c${item.flag.suggestion}\u201d?`,
		};
	};
	const first = (): Ask => {
		if (from === "tools") {
			return {
				choices: [
					{
						label: "Yes, all five",
						run: () => say("Yes, all five", askFlag, kit),
					},
					{
						label: "Not the track",
						run: () =>
							say("Not the track", askFlag, {
								...kit,
								items: kit.items.filter((i) => i.kind !== "track"),
							}),
					},
				],
				text: "These five keep helping you the night before an exam. Make them a kit?",
			};
		}
		if (from === "remix") {
			return {
				choices: [
					{
						label: "Drop the read",
						run: () =>
							say("Drop the read", askAdd, {
								...kit,
								items: kit.items.filter((i) => i.kind !== "read"),
							}),
					},
					{ label: "Keep it all", run: () => say("Keep it all", askAdd, kit) },
				],
				text: `Starting from ${INSTALLED_KIT.name} by ${INSTALLED_KIT.maker}. Anything to drop?`,
			};
		}
		return {
			choices: NEEDS.slice(0, 5).map((n) => ({
				label: n,
				run: () => say(n, askFlag, draftForNeed(n)),
			})),
			text: "What's this kit for? I'll start from what already helps you.",
		};
	};
	const [current, setCurrent] = useState<Ask>(first);

	return (
		<View className="flex-1">
			<View className="mx-4 mb-2 gap-2 rounded-card bg-surface p-3">
				<View className="flex-row items-center gap-3">
					<KitCover cover={kit.cover} size={44} />
					<View className="flex-1">
						<AppText numberOfLines={1} variant="callout" weight="semibold">
							{kit.name || "Your new kit"}
						</AppText>
						<AppText
							color="muted"
							variant="footnote"
						>{`${kit.items.length} items`}</AppText>
					</View>
				</View>
				<ScrollView
					contentContainerClassName="gap-2"
					horizontal
					showsHorizontalScrollIndicator={false}
				>
					{kit.items.map((i) => (
						<View
							className="flex-row items-center gap-1.5 rounded-full bg-surface-secondary py-1 pr-3 pl-1"
							key={i.key}
						>
							<KindIcon item={i} size={10} />
							<AppText variant="caption">{i.name}</AppText>
						</View>
					))}
				</ScrollView>
			</View>
			<ScrollView
				contentContainerClassName="gap-2 px-4"
				contentContainerStyle={{ paddingBottom: insets.bottom + 170 }}
				ref={scroll}
			>
				{[...msgs, { from: "xolace" as const, id: -1, text: current.text }].map(
					(m) => (
						<View
							className={cn(
								"max-w-[85%] rounded-card px-3.5 py-2.5",
								m.from === "you"
									? "self-end bg-accent"
									: "self-start bg-surface"
							)}
							key={m.id}
						>
							<AppText
								color={m.from === "you" ? "accentForeground" : "foreground"}
								variant="callout"
							>
								{m.text}
							</AppText>
						</View>
					)
				)}
				<View className="flex-row flex-wrap gap-2 pt-1">
					{current.choices.map((c) => (
						<Chip key={c.label} label={c.label} onPress={c.run} />
					))}
				</View>
			</ScrollView>
			{done ? (
				<View
					className="absolute inset-x-0 bottom-0 bg-background px-4 pt-3"
					style={{ paddingBottom: insets.bottom + 72 }}
				>
					<CtaButton label="Save kit" onPress={() => finishKit(kit)} />
				</View>
			) : null}
		</View>
	);
}
