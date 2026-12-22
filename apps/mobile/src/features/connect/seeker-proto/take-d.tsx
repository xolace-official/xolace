// PROTOTYPE (throwaway, #1290). Take D, the mix the user asked for after trying A, B and C:
// - C's roster sheet over Connect, opened from the floating button;
// - a card opens A's full Xolacer page, pushed inside that same sheet ("‹ Xolacers" back);
// - "Ask to talk" there, the first time, turns the sheet into C's three swipe pages, the
//   last of which sends; once seen, Ask sends straight away;
// - sent, the sheet closes and the request waits in C's strip over Connect. Reopening the
//   person's page shows the request's state in the button's place, as in A.
import { Modal } from "react-native";
import Animated, { FadeIn, SlideInRight } from "react-native-reanimated";
import { ConnectMini } from "./parts/connect-mini";
import { Profile } from "./take-a";
import { PrimerPages, RosterSheet, sendAndClose } from "./take-c";
import { actions, useSeeker } from "./use-seeker-proto";

export function TakeD() {
	const s = useSeeker();
	return (
		<>
			<ConnectMini take="d" />
			<Modal
				animationType="slide"
				onRequestClose={() => actions.go("connect")}
				presentationStyle="pageSheet"
				visible={s.screen !== "connect"}
			>
				<SheetBody />
			</Modal>
		</>
	);
}

/** Each step slides in from the right, as a push inside the sheet; back fades in. */
function SheetBody() {
	const s = useSeeker();
	let step: "primer" | "profile" | "roster" = "roster";
	if (s.primer) {
		step = "primer";
	} else if (s.screen === "profile") {
		step = "profile";
	}
	return (
		<Animated.View
			className="flex-1 bg-background"
			entering={
				step === "roster" ? FadeIn.duration(200) : SlideInRight.duration(280)
			}
			key={step}
		>
			{step === "primer" ? <PrimerPages /> : null}
			{step === "profile" ? (
				<Profile
					onAsk={() => (s.primerSeen ? sendAndClose() : actions.ask())}
					sheet
					take="d"
				/>
			) : null}
			{step === "roster" ? (
				<RosterSheet onOpen={(id) => actions.go("profile", id)} />
			) : null}
		</Animated.View>
	);
}
