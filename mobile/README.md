# Fadila Barber for iOS and Android

The web version remains in frontend. Both native targets bundle it locally and share the existing production API. Use a test environment and synthetic accounts for functional testing. Opening a test build with a real account connects to live data.

## Reproduce the build

Use Node 24. In mobile run `npm install` once. Keep the generated package-lock.json for reproducible builds. Run `npm run prepare:app -- android` or, on macOS with Xcode 26 and Swift Package Manager, `npm run prepare:app -- ios`. Re-run after changing the frontend. Android requires JDK 21 and the Android SDK. Run `npx cap open android` or `npx cap open ios`. GitHub Actions also creates a debug APK and an unsigned simulator build for testing. Neither job publishes to stores. Generated OS projects are local. Preserve any manual signing or capability changes before regenerating.

## Before distributing a signed build

* Verify ownership and availability of com.fadilabarber.app on both stores. Choose unique build numbers. Configure developer teams, Android signing and Apple provisioning locally. Keep private credentials out of source control and public workflows.
* Enable Push Notifications for the iOS target. Configure APNS_TEAM_ID, APNS_KEY_ID and APNS_PRIVATE_KEY on the API server. Use APNS_SANDBOX=true only for development tokens. The production topic defaults to com.fadilabarber.app.
* Register the Android app with Firebase and set GOOGLE_SERVICES_FILE to an absolute private path to google-services.json before preparing Android. Enable Firebase Cloud Messaging and configure FCM_PROJECT_ID, FCM_CLIENT_EMAIL and FCM_PRIVATE_KEY only on the server. Signing files and provider credentials are never needed by the test workflow.
* Check devices for notification consent, declined permission, notification taps on a cold and warm launch, recovery, biometric unlock, logout and role routing. A customer can request account deletion in account settings. Process requests in the owner dashboard, verify the retention rules, provide support and deletion URLs, and complete privacy disclosures and store pages before submission.
* Web service worker updates are separate from the versioned store packages. After a frontend change, rebuild and re-test both apps.

## Recovery copies

The owner can enable three rolling daily encrypted snapshots of business records in the same MongoDB. This covers accidental edits. It cannot recover a lost database or restore passwords, notification keys or login sessions. Keep a separate, protected database backup. The server needs its original SNAPSHOT_SECRET or original JWT_SECRET. To inspect the latest snapshot run `node services/snapshots.js` from backend with SOURCE_URI and a distinct RESTORE_URI for an empty isolated database and the same secret. Never point RESTORE_URI at production. Reconcile selected records manually after verification.
