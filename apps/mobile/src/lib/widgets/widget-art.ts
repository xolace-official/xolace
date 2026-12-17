import { captureException } from "@sentry/react-native";
import { Asset } from "expo-asset";
import { Directory, File } from "expo-file-system";
import { Platform } from "react-native";

/**
 * The widget's art: one pose of Flux per headline, which the frosted layout
 * draws in the space its words leave. A widget can't load the app's bundled
 * images, so the app copies them to the App Group folder expo-widgets shares
 * with it (`widgetsDirectory`) and names that folder in the payload
 * (`artDirectory`). The layout keeps its own copy of these file names: a new
 * pose goes in `ART` here and in `looks` in both layouts
 * (`xolace-widget.ios.tsx`, `xolace-widget.android.tsx`), and Android's entry
 * also needs the file's aspect. A write waits up to `ART_WAIT_MS`
 * (`widget-store.ts`) for the copy; if it's slower the widget draws without
 * Flux and redraws once it lands.
 */
const ART = {
	"flux-fire.png": require("@/assets/images/widget/flux-fire.png"),
	"flux-hearts.png": require("@/assets/images/widget/flux-hearts.png"),
	"flux-note.png": require("@/assets/images/widget/flux-note.png"),
	"flux-stones.png": require("@/assets/images/widget/flux-stones.png"),
	"flux-wave.png": require("@/assets/images/widget/flux-wave.png"),
	"flux-whisper.png": require("@/assets/images/widget/flux-whisper.png"),
} as const;

/**
 * Android only: Glance can't draw gradients, so each headline colour's field
 * and Flux's glow are images, one field per tone and scheme. `bun run widget-art`
 * (`scripts/gen-widget-art.ts`) draws them from a copy of the iOS layout's
 * `tones`: change both, then regenerate. iOS draws both.
 */
const ANDROID_ART = {
	"field-dusk-dark.png": require("@/assets/images/widget/field-dusk-dark.png"),
	"field-dusk-light.png": require("@/assets/images/widget/field-dusk-light.png"),
	"field-ember-dark.png": require("@/assets/images/widget/field-ember-dark.png"),
	"field-ember-light.png": require("@/assets/images/widget/field-ember-light.png"),
	"field-frost-dark.png": require("@/assets/images/widget/field-frost-dark.png"),
	"field-frost-light.png": require("@/assets/images/widget/field-frost-light.png"),
	"field-gold-dark.png": require("@/assets/images/widget/field-gold-dark.png"),
	"field-gold-light.png": require("@/assets/images/widget/field-gold-light.png"),
	"field-lavender-dark.png": require("@/assets/images/widget/field-lavender-dark.png"),
	"field-lavender-light.png": require("@/assets/images/widget/field-lavender-light.png"),
	"field-rose-dark.png": require("@/assets/images/widget/field-rose-dark.png"),
	"field-rose-light.png": require("@/assets/images/widget/field-rose-light.png"),
	"flux-glow.png": require("@/assets/images/widget/flux-glow.png"),
} as const;

let copying: Promise<string> | null = null;

async function copyArt(): Promise<string> {
	const { widgetsDirectory } = await import("expo-widgets");
	if (!widgetsDirectory) {
		return "";
	}
	const folder = new Directory(widgetsDirectory);
	folder.create({ idempotent: true, intermediates: true });
	const art = Platform.OS === "android" ? { ...ART, ...ANDROID_ART } : ART;
	for (const [name, module] of Object.entries(art)) {
		// biome-ignore lint/performance/noAwaitInLoops: stops at the first asset that fails to load, before copying the rest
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
		captureException(error, { tags: { area: "widgets", op: "art" } });
		return "";
	});
	return copying;
}
