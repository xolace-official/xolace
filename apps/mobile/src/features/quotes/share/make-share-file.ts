import { Directory, File, Paths } from "expo-file-system";
import {
	requestPermissionsAsync,
	saveToLibraryAsync,
} from "expo-media-library/legacy";
import { type ComponentRef, createRef } from "react";
import type { View } from "react-native";
import { capturePng, shareLocalFile } from "@/lib/share-file";
import { exportQuoteVideo } from "@/modules/quote-video";
import { QUOTE_COPY } from "../copy";
import type { ShareFmt } from "../motion/quote-ui";
import type { QuoteBackground } from "../quotes-model";
import { ambientFileName, loopFileName, type ShareKind } from "./share-kind";

/** The image is 1080 wide; the video's overlay matches the loop's 720. */
const IMAGE_W = 1080;
const VIDEO_W = 720;
const STORY = 16 / 9;

export interface ShareFile {
	kind: ShareKind;
	uri: string;
}

/** The off-screen capture cards: the whole card for a still, the words alone for a video. */
export const CARD_REF = createRef<ComponentRef<typeof View>>();
export const OVERLAY_REF = createRef<ComponentRef<typeof View>>();

const capture = (ref: typeof CARD_REF, px: number, fmt: ShareFmt) =>
	capturePng(
		ref.current,
		{ height: fmt === "story" ? px * STORY : px, width: px },
		QUOTE_COPY.errors.cardNotReady
	);

const LOOPS = "quote-loops";
const pending = new Map<string, Promise<string>>();

async function download(url: string, name: string): Promise<string> {
	const dir = new Directory(Paths.cache, LOOPS);
	dir.create({ idempotent: true, intermediates: true });
	const file = new File(dir, name);
	if (file.exists && file.size > 0) {
		return file.uri;
	}
	const got = await File.downloadFileAsync(url, file, { idempotent: true });
	return got.uri;
}

/** Kept in caches and reused; a download already under way is shared. */
function cached(url: string, name: string): Promise<string> {
	const inFlight = pending.get(url);
	if (inFlight) {
		return inFlight;
	}
	const run = download(url, name).finally(() => pending.delete(url));
	pending.set(url, run);
	return run;
}

/**
 * A local copy of a loop, for the export (AVFoundation reads a file, not the R2 URL). Warming it
 * when Share opens and tapping Save at once fetch it once.
 */
export function localLoop(background: QuoteBackground): Promise<string> {
	const url = background.videoUrl;
	if (!url) {
		return Promise.reject(new Error(QUOTE_COPY.errors.loopMissing));
	}
	return cached(url, loopFileName(background.key, url)).catch((e: unknown) => {
		console.error("[quotes] loop download failed", e);
		throw new Error(QUOTE_COPY.errors.loopMissing, { cause: e });
	});
}

/**
 * A local copy of the loop's ambient sound, when it has one. The loop's mp4 is silent; the
 * video carries this sound whether or not sound is on in the app. Best effort: if it can't be
 * fetched, the video is made silent rather than not at all.
 */
export async function localAmbient(
	background: QuoteBackground
): Promise<string | undefined> {
	const url = background.audioUrl;
	if (!url) {
		return;
	}
	try {
		return await cached(url, ambientFileName(background.key, url));
	} catch (e) {
		console.error("[quotes] ambient download failed", e);
	}
}

async function makeVideo(
	background: QuoteBackground,
	fmt: ShareFmt
): Promise<string> {
	const [videoUri, audioUri, overlayUri] = await Promise.all([
		localLoop(background),
		localAmbient(background),
		capture(OVERLAY_REF, VIDEO_W, fmt),
	]);
	try {
		const out = await exportQuoteVideo({
			audioUri,
			focusY: background.focus?.y,
			overlayUri,
			size: fmt,
			videoUri,
		});
		return out.uri;
	} catch (e) {
		console.error("[quotes] video export failed", e);
		throw new Error(QUOTE_COPY.errors.videoFailed, { cause: e });
	}
}

/**
 * Makes the share file on the phone. Still: view-shot of the off-screen card at 1080 px. Video:
 * view-shot of the transparent overlay at 720 px, put over one loop by the QuoteVideo module.
 * `kind` comes from `shareKindOf`, so a video is only asked for where it can be made.
 */
export async function makeShareFile(
	background: QuoteBackground,
	fmt: ShareFmt,
	kind: ShareKind
): Promise<ShareFile> {
	if (kind === "video") {
		return { kind, uri: await makeVideo(background, fmt) };
	}
	return { kind, uri: await capture(CARD_REF, IMAGE_W, fmt) };
}

/** Save to Photos with add-only permission; an image or an mp4. */
export async function saveToPhotos(uri: string): Promise<void> {
	const perm = await requestPermissionsAsync(true);
	if (!perm.granted) {
		throw new Error(QUOTE_COPY.errors.cantSave);
	}
	await saveToLibraryAsync(uri);
}

export const shareFile = (file: ShareFile): Promise<void> =>
	shareLocalFile(
		file.uri,
		file.kind === "video" ? "video" : "image",
		QUOTE_COPY.errors.noShare
	);
