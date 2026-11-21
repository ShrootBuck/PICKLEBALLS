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

Once Apple activates the membership, use the Apple team responsible for
`com.pickleballs.app` during signing setup. The first submission needs the
App Store Connect app record and submission credentials. Test the processed
build in TestFlight, then select the build for review in App Store Connect.

## Over-the-air updates

Install an update-enabled build first. Simulator and internal previews follow
the `preview` channel. TestFlight and App Store builds follow `production`.
Publish an iOS preview from the mobile directory:

```sh
eas update --platform ios --channel preview --environment preview --message "Describe the change"
```

Check the change in the preview app. By default it checks on launch and applies
a downloaded update on a subsequent launch. For production, run the same
command from the tested revision with `--channel production --environment production`.
The native fingerprint must match the installed binary. A change to native
modules, entitlements, or native configuration can require a new build.
Store review policies still apply to updates.

The repository-root `.easignore` selects the mobile app and the shared modules
it imports. Include new shared imports there when adding them.

## iPhone notifications

Once the Apple Developer membership is active, manage the iOS push credentials
for `com.pickleballs.app` under `eas credentials -p ios`. Create or select an
APNs key for the same Apple team, then build a signed development or TestFlight
app. The Expo Notifications config plugin enables the push entitlement during
prebuild. If enhanced push security is enabled in the Expo project, configure
the server-only `EXPO_PUSH_ACCESS_TOKEN` in both the web service and worker.

Register in Settings → Notifications, then use a different member of the same
circle to submit proof. Check delivery while the receiving phone is locked.
Tap the alert and verify it opens that proof in its circle. Disable proof
alerts and repeat, then disable the device or sign out and verify it stops
receiving alerts. Expo push receipts are polled by the scheduled worker every
five minutes after the initial 15-minute receipt delay.

## First App Store submission

1. When Apple activates the team, register the bundle ID, configure Apple
   sign-in, and enter the production OAuth settings described in
   [Authentication](../docs/authentication.md). Verify both sharing an email
   address and Hide My Email. Confirm that connecting Apple to an existing
   account keeps the same circles.
2. Create the iOS app record for Pickle Balls in App Store Connect. Suggested
   subtitle: **Tasks with your circle**. Suggested description: “Make a
   commitment, share photo or video proof, and have your circle review it.
   Set repeating tasks, track streaks, and check in together.”
   Use https://pickle-balls.com/support for support and
   https://pickle-balls.com/privacy for the privacy policy.
3. Build and upload the production profile above. In TestFlight, run the
   locked-phone notification test, upload a photo and video, approve a peer's
   proof, report and block a peer, try the signed-out demo, and delete a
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
5. Follow the [reviewer walkthrough](../docs/app-review-demo.md) to generate
   a fresh private review circle and prepare review notes. Supply a monitored
   contact, verify that the invitation still works, select the tested build,
   and submit for review. [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)
