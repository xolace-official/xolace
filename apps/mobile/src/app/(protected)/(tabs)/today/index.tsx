import { usePathname } from "expo-router";
import { View } from "react-native";
import { useAppLock } from "@/features/app-lock/app-lock-data";
import { ComingBackHost } from "@/features/coming-back/coming-back-host";
import { ReturnPill } from "@/features/coming-back/pill/return-pill";
import { ReturnPillData } from "@/features/coming-back/return-pill-data";
import {
	useLaunchHold,
	useLaunchLanding,
	useLaunchRevealed,
} from "@/features/launch/launch-store";
import { useSkyBody } from "@/features/today/sky/use-sky-body";
import { TodayData, useToday } from "@/features/today/today-data";
import { TodayScreen } from "@/features/today/today-screen";
import { useTodayHolds } from "@/features/today/use-today-hold";
import { LANDING } from "@/lib/landing";
import { useLaunchStep } from "@/lib/launch-steps";

export default function TodayRoute() {
	const revealed = useLaunchRevealed();
	return (
		<View className="flex-1">
			<TodayData>
				<HoldForToday />
				<LandOnToday />
				<TodayScreen
					pill={(fallback) => (
						<ReturnPillData>
							<ReturnPill fallback={fallback} />
						</ReturnPillData>
					)}
					revealed={revealed}
				/>
			</TodayData>
			<ComingBackHost />
		</View>
	);
}

function HoldForToday() {
	const { state } = useToday();
	useLaunchHold(useTodayHolds(state.ready), "today");
	useLaunchStep("today", state.ready);
	return null;
}

/** The launch cover's dots land as Today's sun, but only while Today is what it uncovers. */
function LandOnToday() {
	const body = useSkyBody();
	const locked = useAppLock().state.covered;
	const inView = usePathname() === LANDING && !locked;
	useLaunchLanding(inView ? { body, kind: "sky" } : null);
	return null;
}
