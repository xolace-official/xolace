---
status: accepted
---

# Settings feedback is product feedback, and moves out of the reflection table

Settings › Follow & Support's "Send feedback" used to save into the `feedback` table as type `general`. That table belongs to the reflection loop: mirror misses, how a session left someone, giving up. What people write in Settings is **product feedback**: a problem with the app or an idea for it. So from now on Settings opens the same feedback sheet as "Report a problem", and everything lands in `product_feedback`, which admins read and which emails the feedback inbox. Old app builds that still call the Settings path are saved into `product_feedback` by the backend. A one-off migration moves the `general` rows already saved there too, tagged as kind "Other" because nobody chose between problem and idea, and deletes them from `feedback`.

## Considered options

- **Leave the old rows where they are and show both tables in admin.** No deletion, but admin would read the reflection table for one of its five types, and every later reader of that table would have to know that `general` isn't about reflections.
- **Copy the rows without deleting them.** Safe to undo, but each piece of feedback would exist twice, with two retention paths on account deletion.
- **Guess a kind (problem or idea) for each old row.** Each row would be mislabelled half the time. "Other" is honest, and nothing new can choose it.

## Consequences

- `feedback` keeps `general` in its type union so that old rows and old builds still validate, but nothing new is stored under it once the migration has run.
- The migration deletes rows, so it stays out of `runAll` and the release workflow doesn't run it. Once the deploy is live, a maintainer runs it by hand on each deployment (`bunx convex run migrations:run '{"fn": "migrations:moveGeneralFeedback"}'`); until then old Settings rows stay out of the admin inbox. It copies a row before it deletes it, so running it again moves nothing twice.
- Rows saved for old builds have no screen, theme or app version. They are recorded as coming from Settings, with the version unknown.
