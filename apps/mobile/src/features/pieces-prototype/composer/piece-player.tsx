// PROTOTYPE (#986): a finished piece in the app's own full-screen player, on fixtures.
// The production player plays no pieces yet; this shows how one would sit there. Throwaway.
import { useLocalSearchParams } from "expo-router";
import { fixture } from "@/features/player/dev/fixture-player";
import { findPiece } from "./store";

const cover = (hue: number) =>
	`data:image/svg+xml;utf8,${encodeURIComponent(
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},45%,32%)"/><stop offset="1" stop-color="hsl(${(hue + 40) % 360},55%,60%)"/></linearGradient></defs><rect width="100" height="100" fill="url(#g)"/><text x="50" y="62" font-size="34" text-anchor="middle" fill="white" fill-opacity=".85">♪</text></svg>`
	)}`;

export function PiecePlayer() {
	const { id } = useLocalSearchParams<{ id: string }>();
	const p = findPiece(id);
	const hue = [...(id ?? "x")].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
	const { Screen } = fixture({
		track: {
			attributionText: "Made by you · Only you hear this",
			durationSec: p?.durationSec ?? 60,
			family: "music",
			showCrisisLine: false,
			thumbUrl: cover(hue),
			title: p?.title ?? "Your piece",
		},
	});
	return <Screen />;
}
