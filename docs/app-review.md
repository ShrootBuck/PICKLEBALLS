# App Review access

Apple reviewers use **Continue with Apple** with their own test account. They join **Sunday Studio · App Review** as regular members. This production circle is isolated from personal circles. Its sample owner, Riley, has no login. Never provide a personal account, development session cookie, or production administrative credential.

## Reuse the App Review circle

Run the command from the repository root in the deployed worker environment. Supply a new private output path each time. The command returns the existing link while it is active. On first use or after revocation, it creates a fresh isolated circle, disables its single-use invitation and creates one reusable link. The database requires an expiry date, so this operator-only link expires in December 9999. Ordinary group links keep their normal time limits.

```sh
bun --conditions=react-server scripts/app-review-circle.ts shared /tmp/app-review-notes.txt
```

The command prints a review ID for revocation. The link goes only into the private file (mode 0600). Copy the reviewer portion into **App Store Connect → App Review Information → Notes**. Omit the operator reference. Verify that the link appears only in the private notes, then delete the temporary copy. Check that the current version has these notes before each submission.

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

## Local mobile workflow check

Start the disposable backend with `bun run test:fixture`. From `mobile/`, start Metro with `bunx expo start --web --port 8097`. From the repository root, run `bun run test:browser expo-task-proof`. Set `EXPO_FIXTURE_PORT` when running Metro on another port. The test creates a private fixture circle, uploads a JPEG through the Expo interface, approves it from a second account and checks the saved verdict. Phone-width screenshots are written to `/private/tmp/pb-app-review/`.
