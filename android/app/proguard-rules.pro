# Keep Gson model fields so JSON mapping still works if shrinking is enabled later.
-keepclassmembers class com.sgu.medicare.data.** { <fields>; }
