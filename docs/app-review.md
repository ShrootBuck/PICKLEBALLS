# App Review access

Apple reviewers tap **Demo sign-in** next to **Privacy**. Their shared account opens **Sunday Studio · App Review** as a regular member. This production circle is isolated from personal circles. Its sample owner, Riley, has no login. Never provide a personal account, development session cookie, or production administrative credential.

## Demo credentials

Reuse the active credentials in **App Store Connect → App Review Information → Sign-In Information**. For first setup, use the review ID from the shared circle command below. Run this in the deployed worker with a fresh file path.

```sh
bun --conditions=react-server scripts/app-review-login.ts issue REVIEW-ID /tmp/private-demo-login.txt
```

The file contains the username on line one and password on line two. Copy them only to the private sign-in fields, keep **Sign-in required** selected, verify access and delete the temporary copies. The server keeps a password hash. The credentials have no scheduled expiry. Sessions can expire and reviewers can sign back in. The demo member cannot join, create or leave circles, link social accounts or delete the shared account. Reviewers can use their own test accounts to try those flows.

To invalidate both the login and its sessions, run the command below. It preserves the sample circle and its posts. To rotate the password, issue a new login after revocation and update the private sign-in fields. The invitation for separate Apple test accounts is independent and must be revoked separately.

```sh
bun --conditions=react-server scripts/app-review-login.ts revoke REVIEW-ID
```

## Reuse the App Review circle

Run the command from the repository root in the deployed worker environment. Supply a new private output path each time. The command returns the existing link while it is active. On first use or after revocation, it creates a fresh isolated circle, disables its single-use invitation and creates one reusable link. The database requires an expiry date, so this operator-only link expires in December 9999. Ordinary group links keep their normal time limits.

```sh
bun --conditions=react-server scripts/app-review-circle.ts shared /tmp/app-review-notes.txt
```

The command prints a review ID for provisioning and revocation. The link goes only into the private file (mode 0600). Copy the reviewer portion into **App Store Connect → App Review Information → Notes** after provisioning the demo login. Omit the operator reference. Verify that the link appears only in the private notes, then delete the temporary copy. Check the current version's notes and credentials before each submission.

Anyone with this link can sign in and join, including future reviewers. Members see each other's posts. Use sample data only. Reviewers paste the link under **Your circles → Have an invitation?** and select **Join circle**. From an open circle, use **Settings → Switch circles** first. Returning members can select the circle directly. Riley's proof can be approved over time, so check the feed even if the review queue is empty. Reviewers can create a separate circle to try owner tools.

To prevent new joins, revoke the shared link. Existing members retain their access. If the link leaks, replace the link in App Store Connect after running `shared` again.

```sh
bun --conditions=react-server scripts/app-review-circle.ts revoke-link REVIEW-ID
```

## Optional single-use access

For a separate reviewer who needs a fresh circle, `create` generates a single-use invitation valid for seven days. The corresponding `revoke` command cancels that invite or removes its redeemed membership. It preserves the account, other memberships and posted material.

```sh
bun --conditions=react-server scripts/app-review-circle.ts create /tmp/single-review-notes.txt
bun --conditions=react-server scripts/app-review-circle.ts revoke REVIEW-ID
```

## Sleep and HealthKit

Describe both uses in App Review notes. Open **You → Sleep** on iPhone. The shared demo can browse but cannot import a reviewer's private Health data. For an import, use a personal test account with a new private test circle and synthetic Sleep records. Enable the circle switch, review the full-history disclosure, then grant read access to Sleep. Check the daily stage timeline and history. Turn the switch off to revoke access. The app never writes to Health.

The personal site owner's account has a separate, default-off option to publish completed sessions at zaydkrunz.com/sleep independently of any circle. Disclose it and provide a recording with synthetic data showing the confirmation, automatic import, public result and revocation. Never share the owner's login. See [Sleep](sleep.md) for the device checks.

## Local mobile workflow check

Start the disposable backend with `bun run test:fixture`. From `mobile/`, start Metro with `bunx expo start --web --port 8097`. From the repository root, run `bun run test:browser expo-task-proof`. Set `EXPO_FIXTURE_PORT` when running Metro on another port. The test creates a private fixture circle, uploads a JPEG through the Expo interface, approves it from a second account and checks the saved verdict. Phone-width screenshots are written to `/private/tmp/pb-app-review/`.
