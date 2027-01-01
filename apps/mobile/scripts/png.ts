import { crc32, deflateSync } from "node:zlib";

const BYTE_VALUES = 256;
const PAETH = 4;

function chunk(type: string, data: Uint8Array): Buffer {
	const head = Buffer.alloc(8);
	head.writeUInt32BE(data.length, 0);
	head.write(type, 4, "ascii");
	const body = Buffer.concat([head.subarray(4), data]);
	const tail = Buffer.alloc(4);
	tail.writeUInt32BE(crc32(body), 0);
	return Buffer.concat([head.subarray(0, 4), body, tail]);
}

function paeth(left: number, up: number, upLeft: number): number {
	const p = left + up - upLeft;
	const toLeft = Math.abs(p - left);
	const toUp = Math.abs(p - up);
	const toUpLeft = Math.abs(p - upLeft);
	if (toLeft <= toUp && toLeft <= toUpLeft) {
		return left;
	}
	return toUp <= toUpLeft ? up : upLeft;
}

/** An 8-bit RGBA PNG of `pixels` (row by row, 4 bytes each). */
export function png(width: number, height: number, pixels: Uint8Array): Buffer {
	const stride = width * 4;
	const filtered = new Uint8Array(height * (stride + 1));
	for (let y = 0; y < height; y += 1) {
		filtered[y * (stride + 1)] = PAETH;
		for (let x = 0; x < stride; x += 1) {
			const at = y * stride + x;
			const left = x >= 4 ? (pixels[at - 4] ?? 0) : 0;
			const up = y > 0 ? (pixels[at - stride] ?? 0) : 0;
			const upLeft = x >= 4 && y > 0 ? (pixels[at - stride - 4] ?? 0) : 0;
			const difference = (pixels[at] ?? 0) - paeth(left, up, upLeft);
			filtered[y * (stride + 1) + 1 + x] =
				(difference + BYTE_VALUES) % BYTE_VALUES;
		}
	}
	const header = Buffer.alloc(13);
	header.writeUInt32BE(width, 0);
	header.writeUInt32BE(height, 4);
	header[8] = 8; // bit depth
	header[9] = 6; // RGBA
	return Buffer.concat([
		Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		chunk("IHDR", header),
		chunk("IDAT", deflateSync(filtered, { level: 9 })),
		chunk("IEND", new Uint8Array()),
	]);
}
