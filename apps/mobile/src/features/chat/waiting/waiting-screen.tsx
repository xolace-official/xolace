import { ActivityIndicator, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { Loading } from "@/components/shared/loading";
import { FooterButton } from "../asking/footer-button";
import { COPY } from "../copy";
import { Quiet, SheetBody } from "../small-sheet";
import { WAITING } from "./copy";
import { useWaitingScreen, type WaitingScreenData } from "./waiting-data";
import type { Way } from "./waiting-model";
import { Face } from "./waiting-strip";

const FACE = 72;

/** Over the chats: what happens next with a request, or what became of it. */
export function WaitingScreen() {
	const { state } = useWaitingScreen();
	return state.phase === "ready" ? (
		<Ready {...state} />
	) : (
		<SheetBody>
			<View className="items-center py-10">
				<Loading>
					<ActivityIndicator accessibilityLabel={COPY.loading} />
				</Loading>
			</View>
		</SheetBody>
	);
}

function Ready({
	row,
	says: { body, title, ways },
}: Extract<WaitingScreenData["state"], { phase: "ready" }>) {
	const { actions } = useWaitingScreen();
	const does: Record<Way, { label: string; onPress: () => void }> = {
		others: { label: WAITING.find, onPress: actions.findOthers },
		page: { label: WAITING.seePage(row.name), onPress: actions.seePage },
	};
	const [first, ...rest] = ways;
	return (
		<SheetBody>
			<View className="items-center gap-4">
				<View
					accessibilityLabel={row.left === undefined ? undefined : row.spoken}
					accessibilityRole={row.left === undefined ? undefined : "image"}
					accessible={row.left !== undefined}
				>
					<Face row={row} size={FACE} />
				</View>
				<View className="gap-2">
					<AppText accessibilityRole="header" center variant="headline">
						{title}
					</AppText>
					<AppText center color="muted" variant="footnote">
						{body}
					</AppText>
				</View>
			</View>
			<View className="gap-1">
				{first ? (
					<>
						<FooterButton {...does[first]} testID={`waiting-way-${first}`} />
						{rest.map((way) => (
							<Quiet key={way} {...does[way]} testID={`waiting-way-${way}`} />
						))}
						<Quiet
							label={WAITING.close}
							onPress={actions.close}
							testID="waiting-close"
						/>
					</>
				) : (
					<GlassButton
						accessibilityLabel={WAITING.close}
						className="min-h-14 items-center justify-center px-6 py-2"
						fill="secondary"
						onPress={actions.close}
						testID="waiting-close"
					>
						<AppText center variant="body" weight="semibold">
							{WAITING.close}
						</AppText>
					</GlassButton>
				)}
			</View>
		</SheetBody>
	);
}
