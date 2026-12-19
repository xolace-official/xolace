// PROTOTYPE (#1191): "Your kits", holding the three ways into making a kit. Throwaway.
import { Alert, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useTokenColor } from "@/lib/use-token-color";
import { COPY, INSTALLED_KIT, type ProtoDraft } from "./fixtures";
import { Chip, KitCover, openMaker } from "./parts";
import { ForWhatsComing, NeedGrid } from "./shelf-b";
import { SHELF } from "./shelf-fixtures";
import { KitRowWide, openShelf } from "./shelf-parts";
import { useShelf } from "./shelf-store";
import { ShelfSwitcher } from "./shelf-switcher";
import { setDay, useProto } from "./variant-store";

function KitRow({
	kit,
	by,
	action,
	onAction,
}: {
	kit: ProtoDraft;
	by: string;
	action: string;
	onAction: () => void;
}) {
	return (
		<View className="flex-row items-center gap-3 py-2.5">
			<KitCover cover={kit.cover} size={52} />
			<View className="flex-1">
				<AppText numberOfLines={1} variant="body" weight="semibold">
					{kit.name}
				</AppText>
				<AppText color="muted" numberOfLines={1} variant="footnote">
					{`${by} · ${kit.items.length} items`}
				</AppText>
			</View>
			<PressScale
				className="rounded-full bg-surface px-3 py-1.5"
				onPress={onAction}
			>
				<AppText color="accent" variant="footnote" weight="semibold">
					{action}
				</AppText>
			</PressScale>
		</View>
	);
}

const shareLater = (kit: ProtoDraft) =>
	Alert.alert(kit.name, "Share whenever you like.", [
		{ text: "Send a link" },
		{ text: "Put it on the shelf" },
		{ style: "cancel", text: "Not now" },
	]);

export function KitsHome() {
	const insets = useSafeAreaInsets();
	const { day, saved } = useProto();
	const { installed, shelf } = useShelf();
	const accentInk = useTokenColor("accent-ink");
	return (
		<View className="flex-1 bg-background">
			<ScrollView
				contentContainerClassName="gap-6 px-4 pt-4"
				contentContainerStyle={{ paddingBottom: insets.bottom + 120 }}
				contentInsetAdjustmentBehavior="automatic"
			>
				<View className="gap-2 rounded-card border border-accent border-dashed p-3">
					<AppText color="accentInk" variant="overline">
						PROTOTYPE · TODAY FEELS
					</AppText>
					<View className="flex-row gap-2">
						<Chip
							label="Lighter"
							on={day === "lighter"}
							onPress={() => setDay("lighter")}
						/>
						<Chip
							label="Heavy"
							on={day === "heavy"}
							onPress={() => setDay("heavy")}
						/>
					</View>
				</View>

				<View className="gap-3 rounded-card border-continuous bg-accent-wash p-4">
					<View className="flex-row items-center gap-2">
						<Icon
							color={accentInk}
							name={{ android: "auto_awesome", ios: "sparkles" }}
							size={16}
						/>
						<AppText color="accentInk" variant="overline">
							{COPY.makeOffer.title.toUpperCase()}
						</AppText>
					</View>
					<AppText variant="body">{COPY.makeOffer.body}</AppText>
					<GlassButton
						className="h-11 items-center justify-center rounded-full"
						fill="accent"
						onPress={() => openMaker("tools")}
					>
						<AppText
							color="accentForeground"
							variant="callout"
							weight="semibold"
						>
							{COPY.makeOffer.cta}
						</AppText>
					</GlassButton>
				</View>

				<PressScale
					className="flex-row items-center gap-3 rounded-card bg-surface p-4"
					onPress={() => openMaker("scratch")}
				>
					<Icon
						color={accentInk}
						name={{ android: "add", ios: "plus.circle.fill" }}
						size={26}
					/>
					<View className="flex-1">
						<AppText variant="body" weight="semibold">
							Make a kit
						</AppText>
						<AppText color="muted" variant="footnote">
							Things that help you, for a moment you know is coming
						</AppText>
					</View>
				</PressScale>

				{saved.length > 0 ? (
					<View>
						<AppText variant="headline">Made by you</AppText>
						{saved.map((k) => (
							<KitRow
								action="Share"
								by="You"
								key={`${k.name}-${k.items.length}`}
								kit={k}
								onAction={() => shareLater(k)}
							/>
						))}
					</View>
				) : null}

				<View>
					<AppText variant="headline">Installed</AppText>
					{SHELF.filter((k) => installed.includes(k.id)).map((k) => (
						<KitRowWide key={k.id} kit={k} />
					))}
					<KitRow
						action="Remix"
						by={INSTALLED_KIT.maker}
						kit={INSTALLED_KIT}
						onAction={() => openMaker("remix")}
					/>
				</View>

				{/* PROTOTYPE (#1192): in B the shelf lives here; elsewhere one way to it. */}
				{shelf === "B" ? (
					<>
						<ForWhatsComing />
						<NeedGrid />
					</>
				) : (
					<PressScale
						className="flex-row items-center gap-3 rounded-card bg-surface p-4"
						onPress={openShelf}
					>
						<AppText className="flex-1" variant="body" weight="semibold">
							Find a kit
						</AppText>
						<AppText color="muted" variant="footnote">
							The shelf
						</AppText>
					</PressScale>
				)}
			</ScrollView>
			<ShelfSwitcher dim="shelf" />
		</View>
	);
}
