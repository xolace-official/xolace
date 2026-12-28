import { type ObjectType, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import {
	type MutationCtx,
	mutation,
	type QueryCtx,
	query,
} from "../_generated/server";
import { requireAdult } from "../age/gate";
import { requireAuth } from "../lib/auth";
import {
	ERROR_CODES,
	type ErrorCode,
	XOLACER_BIO_MAX_CHARS,
	XOLACER_NAME_MAX_CHARS,
} from "../lib/shared";
import { MAX_SPECIALTIES, specialtyValidator } from "../lib/specialties";
import { chatEnabled, getXolacerProfileByProfileId } from "./read";
import { refusal } from "./standing";

/** To builds on Stream an error with no code, as they have always had it. To the rest, `coded`. */
class Refused extends Error {
	readonly code: ErrorCode;
	constructor(code: ErrorCode, message: string) {
		super(message);
		this.code = code;
	}
}

const coded =
	<Args, Result>(core: (ctx: MutationCtx, args: Args) => Promise<Result>) =>
	async (ctx: MutationCtx, args: Args): Promise<Result> => {
		try {
			return await core(ctx, args);
		} catch (error) {
			throw error instanceof Refused
				? refusal(error.code, error.message)
				: error;
		}
	};

export const myProfileValidator = v.union(
	v.null(),
	v.object({
		active: v.boolean(),
		bio: v.optional(v.string()),
		complete: v.boolean(),
		displayName: v.optional(v.string()),
		photoUrl: v.optional(v.string()),
		specialties: v.array(specialtyValidator),
	})
);

export async function myProfileCore(ctx: QueryCtx) {
	if (!chatEnabled()) {
		return null;
	}
	const { user, profile } = await requireAuth(ctx);
	if (!user.isXolacer) {
		return null;
	}
	const xolacer = await getXolacerProfileByProfileId(ctx, profile._id);
	if (!xolacer) {
		return null;
	}
	return {
		active: xolacer.active,
		bio: xolacer.bio,
		complete: xolacer.complete,
		displayName: xolacer.displayName,
		photoUrl: xolacer.photoUrl,
		specialties: xolacer.specialties ?? [],
	};
}

export const myProfile = query({
	args: {},
	handler: myProfileCore,
	returns: myProfileValidator,
});

/** Where the caller stands as a Xolacer, for Connect. Null for anyone else. */
export const standing = query({
	args: {},
	handler: async (ctx) => {
		if (!chatEnabled()) {
			return null;
		}
		const { user, profile } = await requireAuth(ctx);
		if (!user.isXolacer) {
			return null;
		}
		const xolacer = await getXolacerProfileByProfileId(ctx, profile._id);
		return {
			paused: xolacer?.active === false,
			profileId: profile._id,
			published: xolacer?.complete ?? false,
		};
	},
	returns: v.union(
		v.null(),
		v.object({
			paused: v.boolean(),
			profileId: v.id("emotional_profiles"),
			published: v.boolean(),
		})
	),
});

export const upsertMyProfileArgs = {
	bio: v.optional(v.string()),
	displayName: v.optional(v.string()),
	photoUrl: v.optional(v.string()),
	specialties: v.optional(v.array(specialtyValidator)),
};

export async function upsertMyProfileCore(
	ctx: MutationCtx,
	args: ObjectType<typeof upsertMyProfileArgs>
) {
	if (!chatEnabled()) {
		throw new Refused(ERROR_CODES.chatNotLive, "Xolacer chat is not available");
	}
	const { user, profile } = await requireAuth(ctx);
	if (!user.isXolacer) {
		throw new Refused(ERROR_CODES.xolacerOnly, "Not a xolacer");
	}

	if (args.bio !== undefined && args.bio.length > XOLACER_BIO_MAX_CHARS) {
		throw new Refused(
			ERROR_CODES.xolacerProfileTooLong,
			`Bio must be ${XOLACER_BIO_MAX_CHARS} characters or fewer`
		);
	}
	if (
		args.displayName !== undefined &&
		args.displayName.length > XOLACER_NAME_MAX_CHARS
	) {
		throw new Refused(
			ERROR_CODES.xolacerProfileTooLong,
			`Display name must be ${XOLACER_NAME_MAX_CHARS} characters or fewer`
		);
	}
	if (args.specialties && args.specialties.length > MAX_SPECIALTIES) {
		throw new Refused(
			ERROR_CODES.xolacerTooManyTags,
			`Pick at most ${MAX_SPECIALTIES}`
		);
	}

	const existing = await getXolacerProfileByProfileId(ctx, profile._id);
	if (existing) {
		await ctx.db.patch("xolacer_profiles", existing._id, {
			...args,
			updatedAt: Date.now(),
		});
		const embedded = (x: { bio?: string; specialties?: string[] }) =>
			JSON.stringify([x.bio, x.specialties ?? []]);
		if (embedded(existing) !== embedded({ ...existing, ...args })) {
			await reindexXolacer(ctx, profile._id);
		}
		return null;
	}
	await ctx.db.insert("xolacer_profiles", {
		emotionalProfileId: profile._id,
		...args,
		active: true,
		complete: false,
		createdAt: Date.now(),
		updatedAt: Date.now(),
	});
	return null;
}

export const upsertMyProfile = mutation({
	args: upsertMyProfileArgs,
	handler: coded(upsertMyProfileCore),
	returns: v.null(),
});

export async function generatePhotoUploadUrlCore(ctx: MutationCtx) {
	if (!chatEnabled()) {
		throw new Refused(ERROR_CODES.chatNotLive, "Xolacer chat is not available");
	}
	const { user } = await requireAuth(ctx);
	if (!user.isXolacer) {
		throw new Refused(ERROR_CODES.xolacerOnly, "Not a xolacer");
	}
	return await ctx.storage.generateUploadUrl();
}

export const generatePhotoUploadUrl = mutation({
	args: {},
	handler: coded(generatePhotoUploadUrlCore),
	returns: v.string(),
});

export const setPhotoArgs = { storageId: v.id("_storage") };

export async function setPhotoCore(
	ctx: MutationCtx,
	args: ObjectType<typeof setPhotoArgs>
) {
	if (!chatEnabled()) {
		throw new Refused(ERROR_CODES.chatNotLive, "Xolacer chat is not available");
	}
	const { user, profile } = await requireAuth(ctx);
	if (!user.isXolacer) {
		throw new Refused(ERROR_CODES.xolacerOnly, "Not a xolacer");
	}

	const url = await ctx.storage.getUrl(args.storageId);
	if (!url) {
		throw new Refused(ERROR_CODES.uploadNotFound, "Upload not found");
	}

	const existing = await getXolacerProfileByProfileId(ctx, profile._id);
	if (existing) {
		await ctx.db.patch("xolacer_profiles", existing._id, {
			photoUrl: url,
			updatedAt: Date.now(),
		});
		return null;
	}
	await ctx.db.insert("xolacer_profiles", {
		active: true,
		complete: false,
		createdAt: Date.now(),
		emotionalProfileId: profile._id,
		photoUrl: url,
		updatedAt: Date.now(),
	});
	return null;
}

/** Resolves the uploaded file to its serving URL and stores that. */
export const setPhoto = mutation({
	args: setPhotoArgs,
	handler: coded(setPhotoCore),
	returns: v.null(),
});

export async function publishProfileCore(ctx: MutationCtx) {
	if (!chatEnabled()) {
		throw new Refused(ERROR_CODES.chatNotLive, "Xolacer chat is not available");
	}
	const { user, profile } = await requireAuth(ctx);
	if (!user.isXolacer) {
		throw new Refused(ERROR_CODES.xolacerOnly, "Not a xolacer");
	}
	await requireAdult(ctx, { profile, user }, "allow", Date.now());

	const xolacer = await getXolacerProfileByProfileId(ctx, profile._id);
	if (
		!(
			xolacer?.displayName &&
			xolacer.bio &&
			xolacer.photoUrl &&
			xolacer.specialties?.length
		)
	) {
		throw new Refused(
			ERROR_CODES.xolacerProfileIncomplete,
			"Profile is incomplete"
		);
	}
	await ctx.db.patch("xolacer_profiles", xolacer._id, {
		complete: true,
		updatedAt: Date.now(),
	});
	await reindexXolacer(ctx, profile._id);
	return null;
}

export const publishProfile = mutation({
	args: {},
	handler: coded(publishProfileCore),
	returns: v.null(),
});

export const setActiveArgs = { active: v.boolean() };

export async function setActiveCore(
	ctx: MutationCtx,
	args: ObjectType<typeof setActiveArgs>
) {
	if (!chatEnabled()) {
		throw new Refused(ERROR_CODES.chatNotLive, "Xolacer chat is not available");
	}
	const { user, profile } = await requireAuth(ctx);
	if (!user.isXolacer) {
		throw new Refused(ERROR_CODES.xolacerOnly, "Not a xolacer");
	}

	const xolacer = await getXolacerProfileByProfileId(ctx, profile._id);
	if (!xolacer) {
		throw new Refused(ERROR_CODES.xolacerProfileMissing, "No xolacer profile");
	}
	await ctx.db.patch("xolacer_profiles", xolacer._id, {
		active: args.active,
		updatedAt: Date.now(),
	});
	await reindexXolacer(ctx, profile._id);
	return null;
}

/**
 * Pause / unpause. Paused xolacers leave the roster and can't be requested or
 * resumed, while every conversation they already have keeps working.
 */
export const setActive = mutation({
	args: setActiveArgs,
	handler: coded(setActiveCore),
	returns: v.null(),
});

async function reindexXolacer(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">
) {
	await ctx.scheduler.runAfter(0, internal.ai.xolacers.embed.indexXolacer, {
		emotionalProfileId,
	});
}
