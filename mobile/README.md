# iOS distribution

Run EAS commands from `mobile/`. The linked Expo project is
[`@shrootbuck/pickle-balls`](https://expo.dev/accounts/shrootbuck/projects/pickle-balls).
The release app uses `https://pickle-balls.com` by default.

| Purpose                                      | Command                                                                      |
| -------------------------------------------- | ---------------------------------------------------------------------------- |
| Simulator preview, no Apple signing required | `eas build -p ios --profile simulator`                                       |
| Install a completed simulator build          | `eas build:run -p ios`                                                       |
| Development client for a registered iPhone   | `eas build -p ios --profile development`, then `npx expo start --dev-client` |
| Internal preview for registered iPhones      | `eas build -p ios --profile preview`                                         |
| Upload a production build to TestFlight      | `eas build -p ios --profile production --auto-submit`                        |

The Apple team is `3X2RCQM3LU`, the bundle ID is `com.pickleballs.app`, and
EAS submits to [App Store Connect app 6843584777](https://appstoreconnect.apple.com/apps/6843584777).
The preview and store builds share a bundle ID. Installing one replaces the
other on that iPhone. Register new preview phones with `eas device:create`,
then refresh their ad hoc profile and rebuild or re-sign the preview.

## Live updates

One foreground WebSocket watches the signed-in session. On first connection,
network change or resume, the client reconciles bootstrap and visible reads.
A lost connection falls back to foreground reads while retrying. Hidden pages
refresh when focused, and switching viewer or circle discards cached reads.
Expo Observe records connection status and elapsed time in `realtime.connection`.
For `realtime.sync`, time runs from the first queued hint to completion of the
requested reads. This is a client measurement, not server-to-screen latency.
Neither event includes content, request paths or account identifiers.

The local `expo-task-proof` browser suite runs two simultaneous authenticated
clients. It checks a live proof badge and verdict on opposite clients before
reloading to confirm persistence.

## Candidate builds and updates

The Expo GitHub integration uses `mobile` as its base directory. On a relevant
push to `main`, `ios-candidate.yml` runs mobile typechecking, isolated tests,
and an iOS export from the clean EAS archive. It publishes an iOS update to
the `preview` channel using the production environment. A missing matching
device fingerprint triggers a preview build for registered iPhones. A missing
production fingerprint triggers a store build and upload to TestFlight. No
App Store review submission or public OTA is part of this workflow.

Install the physical **preview** build from its EAS build page. Launch the app
online, then close and reopen it after the candidate update downloads. Use
EAS's update details to identify the exact iOS update group being tested.
Test the critical task, upload, approval, notification and account flows using
the live backend. Record the tested group and the full healthy web and worker
commit from `https://pickle-balls.com/api/health?release=1`.

## Promote a tested release

Run the following from `mobile/` only after testing that group against that
backend. Replace both placeholders with the recorded values.

```sh
eas workflow:run .eas/workflows/promote-ios.yml --ref main \
  -F tested_group=GROUP_UUID -F tested_backend=FULL_GIT_SHA --wait
```

The manual workflow checks project, preview branch, runtime compatibility,
source ancestry, and the live web and worker commits. A later backend-only
commit can qualify after testing the candidate against that deployment. It
republishes the selected group's existing iOS bundle and assets to production.
If the new functionality requires a new native binary, test its exact build
number in TestFlight and follow the [App Store checklist](#app-store-submission).
An OTA reaches only devices running a compatible binary.

The root `.easignore` selects shared modules for the mobile build. When adding
a new shared import, include its path there and in the candidate workflow's
push filters. To rerun a candidate on the current commit:

```sh
eas workflow:run .eas/workflows/ios-candidate.yml --ref main --wait
```

## iPhone notifications

EAS manages the team's APNs key for `com.pickleballs.app`. Inspect the assigned
key with `eas credentials -p ios`. The notifications plugin adds the push
entitlement during prebuild. If enhanced push security is enabled in Expo,
configure the server-only `EXPO_PUSH_ACCESS_TOKEN` in both web and worker.

Register in Settings → Notifications, then use a different member of the same
circle to submit proof. Check delivery while the receiving phone is locked.
Tap the alert and verify it opens that proof in its circle. Disable proof
alerts and repeat, then disable the device or sign out and verify it stops
receiving alerts. Expo push receipts are polled by the scheduled worker every
five minutes after the initial 15-minute receipt delay.

## Apple Health

Sleep requires a new native build. Check the signed HealthKit and background delivery entitlements, test with a physical iPhone and include the [sleep data flows](../docs/sleep.md) in App Review notes. Disclose optional account-linked Health data for App Functionality.

## App Store submission

1. Verify Sign in with Apple with both Share My Email and Hide My Email.
   Confirm that connecting Apple to an existing account keeps its circles.
   See [Authentication](../docs/authentication.md) for rotation details.
2. Update the existing app record with this version's screenshots and listing.
   Use https://pickle-balls.com/support and https://pickle-balls.com/privacy.
3. Select the processed production candidate in TestFlight. Run the
   locked-phone notification test, upload a photo and video, approve a peer's
   proof, report and block a peer, and delete a
   disposable account. Check iPad layout as well as iPhone before capturing
   screenshots for the supported devices.
4. Answer App Privacy using the actual release and third-party services.
   Account-linked data includes names, email addresses, account identifiers,
   photos and videos, posts and replies, task and streak entries, and optional
   mood and Screen Time submissions. Check health-related entries, device
   identifiers for push delivery, app interactions, support correspondence,
   and operational diagnostics against Apple's definitions. Review OpenRouter
   and the inference provider's current data practices. Complete the age
   rating, content rights, encryption/export questions, and distribution
   regions for this build. [Apple's data definitions](https://developer.apple.com/app-store/app-privacy-details/)
5. Follow the [reviewer walkthrough](../docs/app-review.md) to reuse the
   isolated App Review circle. Verify the active invitation is in the private
   review notes and the sign-in instructions match this build. Supply a monitored
   contact and select the tested build.
   [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)
6. For each version, default to **Automatically release this version** in
   [App Store Version Release](https://developer.apple.com/help/app-store-connect/manage-your-apps-availability/select-an-app-store-version-release-option/).
   Under [Phased Release for App Store Automatic Updates](https://developer.apple.com/help/app-store-connect/update-your-app/release-a-version-update-in-phases/),
   select **Release update to all users immediately**. Save, reopen the version
   and verify both selections and the build number before submitting for review.
7. After approval, verify the version is available in the intended storefronts.
   Check actual adoption in the admin Versions view before retiring client APIs.

## Expo Observe

Native releases containing `expo-observe` report startup, bundle and update timings to the Expo project's Observe dashboard. Time to interactive is measured the first time a focused Today screen has a circle and its task list, including an empty list. Launches that never reach Today have no task-list measurement. Metro development builds do not dispatch. Expo Go and the web client skip Observe.

Error reports use fixed labels for a failed Today request and unhandled JavaScript errors. For unhandled JavaScript errors, the report preserves fatal severity and up to twelve compiled bundle line/column positions. Raw messages, function names, file paths and native exception events are excluded from delivery. Navigation integrations, request tracing and per-account attributes are disabled. Keep task titles, names, URLs, identifiers and media out of diagnostics.

For the first iOS build containing Observe, add **Location → Coarse Location** in App Store Connect. Select **Analytics**, **not linked to the user**, and **not used for tracking**. Expo stores the connection IP and derives the country. The remaining applicable answers already published for version 1.0 build 2 are:

| App Store data type                     | Purpose                      | Linked to user                                           | Tracking |
| --------------------------------------- | ---------------------------- | -------------------------------------------------------- | -------- |
| Device ID                               | App Functionality, Analytics | Yes, the app also associates push devices with accounts  | No       |
| Performance Data, Other Diagnostic Data | App Functionality            | Yes, the backend also records account-linked diagnostics | No       |
| Crash Data                              | App Functionality            | No                                                       | No       |
| Product Interaction                     | App Functionality            | Yes, task and circle actions are linked to accounts      | No       |

The Observe integration sends no navigation or custom product-interaction events. Publish the coarse-location change when rolling out the Observe-enabled binary. The earlier build 2 does not include this SDK. [Expo's store privacy guidance](https://docs.expo.dev/eas/observe/reference/store-privacy-declarations/)
