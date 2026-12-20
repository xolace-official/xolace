import {
	ConvexError,
	type GenericValidator,
	type Infer,
	type Validator,
} from "convex/values";
import { ValidationError, validate } from "convex-helpers/validators";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import type schema from "../schema";
import { describeInvalid, type FieldChange } from "./diff";
import type { ItemPayload, RecordType, SourceRecord } from "./records";

const TRAILING_ARRAY_INDEX = /\[\d+\]$/;

export type DiffAction = Infer<
	typeof schema.tables.import_items.validator.fields.action
>;

type MediaKind = "audio" | "cover" | "thumb";

export interface PlannedItem {
	action: DiffAction;
	baseVersion?: string;
	changes?: FieldChange[];
	media?: { bytes: number; kind: MediaKind; name: string }[];
	payload?: ItemPayload;
	rejection?: string;
	skipped: boolean;
	slug: string;
	title: string;
	type: RecordType;
	uploads?: { bytes: number; key: string }[];
	warnings?: string[];
}

export interface UploadNeed {
	bytes: number;
	index: number;
	key: string;
	part: "audio" | number;
}

export interface CompareScope {
	ctx: MutationCtx;
	dropEntries: Set<string>;
	dropSources: Map<string, SourceRecord>;
	now: number;
	uploads: Map<string, UploadNeed>;
}

export class Rejection extends Error {}

export const reject = (message: string): never => {
	throw new Rejection(message);
};

export function parseRecord<V extends Validator<unknown, "required", string>>(
	validator: V,
	value: unknown
): Infer<V> {
	try {
		if (!validate(validator, value, { throw: true })) {
			return reject("doesn't match the record shape");
		}
	} catch (error) {
		// A union reports only the last member it tried ("story"), so name them all.
		const allowed =
			error instanceof ValidationError && error.path
				? literalsAt(validator, error.path)
				: undefined;
		if (allowed && error instanceof ValidationError) {
			return reject(`"${error.path}" should be ${allowed}, not ${error.got}`);
		}
		throw error;
	}
	return value;
}

function literalsAt(validator: GenericValidator, path: string) {
	let field: GenericValidator | undefined = validator;
	for (const part of path.split(".")) {
		const name = part.replace(TRAILING_ARRAY_INDEX, "");
		if (field?.kind !== "object") {
			return;
		}
		field = field.fields[name];
		if (part !== name) {
			field = field?.kind === "array" ? field.element : undefined;
		}
	}
	if (
		field?.kind !== "union" ||
		!field.members.every((member) => member.kind === "literal")
	) {
		return;
	}
	const values = field.members.map((member) =>
		member.kind === "literal" ? String(member.value) : ""
	);
	const last = values.pop();
	return values.length > 0 ? `${values.join(", ")} or ${last}` : last;
}

const ROW_PREFIX =
	/^(?:library (?:entry|hub|source)|audio track|audio_tracks upsert rejected: slug) "[^"]+":?\s*/;

export function rejectionOf(error: unknown): string {
	if (error instanceof Rejection) {
		return error.message;
	}
	if (error instanceof ValidationError) {
		return describeInvalid(error);
	}
	if (error instanceof ConvexError && typeof error.data === "string") {
		return error.data.replace(ROW_PREFIX, "");
	}
	throw error;
}

const FNV_OFFSET = 0x81_1c_9d_c5;
const FNV_PRIME = 0x01_00_01_93;

/** FNV-1a over the row's JSON, which Convex returns in a stable field order. */
export function versionOf(row: object) {
	let hash = FNV_OFFSET;
	for (const char of JSON.stringify(row)) {
		hash ^= char.codePointAt(0) ?? 0;
		hash = Math.imul(hash, FNV_PRIME) >>> 0;
	}
	return hash.toString(16).padStart(8, "0");
}

export function trackVersionOf({
	peaks: _peaks,
	...track
}: Doc<"audio_tracks">) {
	return versionOf(track);
}

export const ADMIN_EDIT_WARNING =
	"Last edited in the admin. Applying replaces those edits with this file, so it starts left out: include it if the file is right.";

export const actionOf = (
	stored: unknown,
	changes: readonly FieldChange[]
): DiffAction => {
	if (!stored) {
		return "new";
	}
	return changes.length > 0 ? "changed" : "unchanged";
};

export function needUpload(
	scope: CompareScope,
	need: UploadNeed
): { bytes: number; key: string } {
	if (!scope.uploads.has(need.key)) {
		scope.uploads.set(need.key, need);
	}
	return { bytes: need.bytes, key: need.key };
}

export function planned(
	item: Omit<PlannedItem, "action" | "skipped"> & {
		editedBy?: string;
		stored: unknown;
	}
): PlannedItem {
	const { editedBy, stored, warnings = [], ...rest } = item;
	const action = actionOf(stored, rest.changes ?? []);
	const editedInAdmin = action === "changed" && editedBy !== undefined;
	const notes = editedInAdmin ? [ADMIN_EDIT_WARNING, ...warnings] : warnings;
	const applies = action === "new" || action === "changed";
	return {
		...rest,
		action,
		...(applies ? {} : { payload: undefined, uploads: undefined }),
		skipped: editedInAdmin,
		...(notes.length > 0 && { warnings: notes }),
	};
}
