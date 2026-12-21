// PROTOTYPE (throwaway, #1290). Take C's request: not a row, a strip pinned over Connect's
// list, with the time left drawn as a ring. Tapping it opens a small sheet that says what
// happens next. Once accepted it hands over to a chat row and says so once.
import { Modal, Pressable, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { AppText } from "@/components/shared/app-text";
import { CtaButton } from "@/components/shared/cta-button";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useTokenColor } from "@/lib/use-token-color";
import { XolacerAvatar } from "../../parts/xolacer-avatar";
import { LEFT_TO_ANSWER } from "../seeker-fixtures";
import { actions, useSeeker, xolacerOf } from "../use-seeker-proto";
import { openThread } from "./bits";

const RING = 44;
const STROKE = 3;

/** The 48 hours as a ring around the face: full when sent, empty when it runs out. */
function Countdown({
	id,
	name,
	left,
}: {
	id: string;
	name: string;
	left: number;
}) {
	const accent = useTokenColor("accent");
	const track = useTokenColor("separator");
	const r = (RING - STROKE) / 2;
	const c = 2 * Math.PI * r;
	return (
		<View style={{ height: RING, width: RING }}>
			<Svg height={RING} style={{ position: "absolute" }} width={RING}>
				<Circle
					cx={RING / 2}
					cy={RING / 2}
					fill="none"
					r={r}
					stroke={track}
					strokeWidth={STROKE}
				/>
				<Circle
					cx={RING / 2}
					cy={RING / 2}
					fill="none"
					r={r}
					stroke={accent}
					strokeDasharray={`${c * left} ${c}`}
					strokeLinecap="round"
					strokeWidth={STROKE}
					transform={`rotate(-90 ${RING / 2} ${RING / 2})`}
				/>
			</Svg>
			<View className="absolute inset-[5px]">
				<XolacerAvatar id={id} name={name} size={RING - 10} />
			</View>
		</View>
	);
}

export function WaitingStrip() {
	const s = useSeeker();
	const muted = useTokenColor("muted");
	const r = s.request;
	if (!r) {
		return null;
	}
	const x = xolacerOf(r.xolacerId);
	const copy = {
		accepted: {
			line: "Say hello. Your chat is below.",
			title: `${x.name} accepted`,
		},
		declined: {
			line: "Nothing to do with you. Others have space now.",
			title: `${x.name} couldn't take this one on`,
		},
		expired: {
			line: "No answer in 2 days. Ask again, or someone else.",
			title: "Your request ran out",
		},
		requested: {
			line: `${LEFT_TO_ANSWER} to answer · we'll let you know`,
			title: `Waiting on ${x.name}`,
		},
	}[r.status];
	const press = () => {
		if (r.status === "accepted") {
			openThread("c");
		} else if (r.status === "requested") {
			actions.showStatus();
		} else {
			actions.go("roster");
		}
	};
	return (
		<>
			<PressScale
				card
				className="mx-4 mb-3 flex-row items-center gap-3 rounded-[22px] bg-surface p-3"
				onPress={press}
			>
				{r.status === "requested" ? (
					<Countdown id={x.id} left={0.97} name={x.name} />
				) : (
					<XolacerAvatar
						id={x.id}
						muted={r.status !== "accepted"}
						name={x.name}
						size={RING}
					/>
				)}
				<View className="flex-1 gap-0.5">
					<AppText variant="callout" weight="semibold">
						{copy.title}
					</AppText>
					<AppText color="muted" variant="caption">
						{copy.line}
					</AppText>
				</View>
				<Icon
					color={muted}
					name={{ android: "chevron_right", ios: "chevron.right" }}
					size={12}
				/>
			</PressScale>
			<StatusSheet />
		</>
	);
}

function StatusSheet() {
	const s = useSeeker();
	const r = s.request;
	if (!r) {
		return null;
	}
	const x = xolacerOf(r.xolacerId);
	return (
		<Modal
			animationType="slide"
			onRequestClose={actions.closeSheet}
			transparent
			visible={s.sheet === "status"}
		>
			<Pressable className="flex-1 bg-black/30" onPress={actions.closeSheet} />
			<View
				className="items-center gap-3 rounded-t-[32px] bg-background px-6 pt-7 pb-12"
				style={{ borderCurve: "continuous" }}
			>
				<Countdown id={x.id} left={0.97} name={x.name} />
				<AppText center variant="headline">
					{x.name} has your request
				</AppText>
				<AppText center color="muted" variant="footnote">
					They choose whether to accept, and it may take a while. If there's no
					answer in 2 days the request runs out and you can ask again. Either
					way, we'll let you know.
				</AppText>
				<View className="mt-3 w-full gap-1">
					<CtaButton
						label="Find someone else meanwhile"
						onPress={() => actions.go("roster")}
					/>
					<PressScale
						className="h-12 justify-center"
						onPress={actions.closeSheet}
					>
						<AppText center color="accentInk" variant="body">
							OK
						</AppText>
					</PressScale>
				</View>
			</View>
		</Modal>
	);
}
