import * as Sentry from "@sentry/react-native";
import { Asset } from "expo-asset";
import { Directory, File } from "expo-file-system";

/**
 * The widget's art: one pose of Flux per headline, which the frosted layout
 * draws in the space its words leave. A widget can't load the app's bundled
 * images, so the app copies them to the App Group folder expo-widgets shares
 * with it (`widgetsDirectory`) and names that folder in the payload
 * (`artDirectory`). The layout keeps its own copy of these file names.
 */
const ART = {
	"flux-fire.png": require("@/assets/images/widget/flux-fire.png"),
	"flux-hearts.png": require("@/assets/images/widget/flux-hearts.png"),
	"flux-note.png": require("@/assets/images/widget/flux-note.png"),
	"flux-stones.png": require("@/assets/images/widget/flux-stones.png"),
	"flux-wave.png": require("@/assets/images/widget/flux-wave.png"),
	"flux-whisper.png": require("@/assets/images/widget/flux-whisper.png"),
} as const;

let copying: Promise<string> | null = null;

async function copyArt(): Promise<string> {
	const { widgetsDirectory } = await import("expo-widgets");
	if (!widgetsDirectory) {
		return "";
	}
	const folder = new Directory(widgetsDirectory);
	folder.create({ idempotent: true, intermediates: true });
	for (const [name, module] of Object.entries(ART)) {
		const [asset] = await Asset.loadAsync(module);
		if (!asset?.localUri) {
			return "";
		}
		// Overwritten on each run, so a new build's art replaces the last one's.
		const target = new File(folder, name);
		if (target.exists) {
			target.delete();
		}
		new File(asset.localUri).copy(target);
	}
	return folder.uri.endsWith("/") ? folder.uri : `${folder.uri}/`;
}

/**
 * The App Group folder holding the widget's art, copied there once a run;
 * "" when it can't be (no widget module, a failed copy), and the widget then
 * draws without Flux.
 */
export function widgetArtDirectory(): Promise<string> {
	copying ??= copyArt().catch((error: unknown) => {
		Sentry.captureException(error, { tags: { area: "widgets", op: "art" } });
		return "";
	});
	return copying;
}
