import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { PhotoAvatar } from "@/components/shared/photo-avatar";
import { PressScale } from "@/components/shared/press-scale";
import { EaseView } from "@/design/ease";
import { COPY } from "../copy";
import { useToday } from "../today-data";
import { useTodayFrame } from "../today-frame";
import { todayRiseProps } from "../today-rise";

const FACE = 36;
const RING = 2.5;
const OVERLAP = 13;
const RISE_SLOT = 0;
/** Closer than a module: it goes with the Reflect card. */
const GAP = 20;

/** Under the Reflect card: a person to talk to instead. */
export function XolacersLine() {
	const { actions, state } = useToday();
	const { intro, reduced, waiting } = useTodayFrame();
	if (!state.xolacers) {
		return null;
	}
	const { faces, here } = state.xolacers;
	const { hint, line, title } = COPY.xolacers;
	return (
		<EaseView
			{...todayRiseProps(RISE_SLOT, intro, reduced, waiting)}
			className="mx-5"
			style={{ marginTop: GAP }}
		>
			<PressScale
				accessibilityHint={hint}
				accessibilityLabel={`${title} ${line(here)}`}
				card
				className="min-h-11 flex-row items-center justify-between gap-3"
				onPress={actions.openXolacers}
				testID="today-xolacers"
			>
				<View className="shrink gap-0.5">
					<AppText variant="subhead" weight="semibold">
						{title}
					</AppText>
					<AppText color="muted" variant="footnote">
						{line(here)}
					</AppText>
				</View>
				<View className="flex-row" style={{ marginRight: -RING }}>
					{faces.map(({ id, name, photoUrl }, i) => (
						<View
							className="rounded-full bg-background"
							key={id}
							style={{
								marginLeft: i ? -OVERLAP : 0,
								padding: RING,
								zIndex: faces.length - i,
							}}
						>
							<PhotoAvatar name={name} photoUrl={photoUrl} size={FACE} />
						</View>
					))}
				</View>
			</PressScale>
		</EaseView>
	);
}
