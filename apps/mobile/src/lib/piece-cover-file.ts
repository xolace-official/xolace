import { ImageFormat, Skia, TileMode } from "@shopify/react-native-skia";
import { Directory, File, Paths } from "expo-file-system";
import { coverColors } from "@/lib/piece-cover";

/**
 * A piece's default cover (#997) as a PNG file, for the lock screen and
 * Control Center, which take artwork only as a URL. The app draws the cover
 * (`PieceArt`); this draws the same wash and note offscreen with Skia, once
 * per piece, into the caches folder. A `data:` URL won't do: Android's
 * player opens the artwork with `java.net.URL`, which has no `data:` scheme.
 */

/** Pixels a side: sharp on the lock screen's largest artwork. */
const SIDE = 600;
/** The note, as a share of the side, as `PieceArt` draws it. */
const NOTE = 0.32;
/** Material's `music_note` on its 24-unit grid (Apache 2.0), the glyph `PieceArt` draws on Android. */
const NOTE_PATH =
	"M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z";
const GRID = 24;
const PNG_QUALITY = 100;
const FOLDER = "piece-covers";

const drawn = new Map<string, string>();

function draw(id: string, ink: string): Uint8Array | null {
	const surface = Skia.Surface.MakeOffscreen(SIDE, SIDE);
	const note = Skia.Path.MakeFromSVGString(NOTE_PATH);
	if (!(surface && note)) {
		return null;
	}
	const canvas = surface.getCanvas();
	const [from, to] = coverColors(id);
	const wash = Skia.Paint();
	wash.setShader(
		Skia.Shader.MakeLinearGradient(
			{ x: 0, y: 0 },
			{ x: SIDE, y: SIDE },
			[Skia.Color(from), Skia.Color(to)],
			null,
			TileMode.Clamp
		)
	);
	canvas.drawRect(Skia.XYWHRect(0, 0, SIDE, SIDE), wash);

	const fill = Skia.Paint();
	fill.setAntiAlias(true);
	fill.setColor(Skia.Color(ink));
	const size = SIDE * NOTE;
	const offset = (SIDE - size) / 2;
	canvas.translate(offset, offset);
	canvas.scale(size / GRID, size / GRID);
	canvas.drawPath(note, fill);

	surface.flush();
	return surface
		.makeImageSnapshot()
		.encodeToBytes(ImageFormat.PNG, PNG_QUALITY);
}

/**
 * The `file://` URL of piece `id`'s cover, drawn now if it isn't on disk;
 * undefined if it can't be drawn or written (the lock screen then shows no
 * art, as before). Synchronous, so the lock screen has it the moment play starts.
 */
export function pieceCoverFile(id: string, ink: string): string | undefined {
	const key = `${id}:${ink}`;
	const known = drawn.get(key);
	if (known) {
		return known;
	}
	try {
		const dir = new Directory(Paths.cache, FOLDER);
		dir.create({ idempotent: true, intermediates: true });
		const file = new File(dir, `${id}-${ink.replace(/\W/g, "")}.png`);
		if (!(file.exists && file.size > 0)) {
			const png = draw(id, ink);
			if (!png) {
				return undefined;
			}
			file.writeSync(png);
		}
		drawn.set(key, file.uri);
		return file.uri;
	} catch (e) {
		console.error("[pieceCoverFile] couldn't draw the cover:", e);
		return undefined;
	}
}
