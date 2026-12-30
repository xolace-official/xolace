# WorkManager makes its database by name. Before Room 2.7 its own rule keeps the class but not the
# constructor, which R8 then takes out, and a release build stops as it starts.
-keep class * extends androidx.room.RoomDatabase { void <init>(); }
