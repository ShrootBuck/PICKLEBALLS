# App Review access

App Review gets a real, isolated circle in production: a reviewer account joins it through a single-use invite, alongside a sample peer and a pending proof. Never provide a personal account, development session cookie, or production administrative credential.

## Create a review invitation

After deploying this release, run the command below from the repository root in the worker's environment. The worker image includes the script, image, and database connection. The output path must be new and private. Generate the invitation shortly before submission. Invites expire after seven days, and pending task proof needs one fewer approval for each full day since submission.

```sh
bun --conditions=react-server scripts/app-review-circle.ts create /tmp/app-review-notes.txt
```

Copy the reviewer portion of this private file into App Store Connect review notes. The command prints a review ID and writes the actual invitation only to the new file (mode 0600). Save the ID for revocation. Use a fresh path and circle for each reviewer or re-review.

The reviewer signs in normally, pastes the link into **Your circles → Have an invitation?**, and chooses **Join circle**. This admits one reviewer as a regular member of a new isolated circle with a sample peer and pending proof. Their account can create another circle to test ownership. The script creates no session or provider login. The sample peer uses an unverified, unique address under the reserved .invalid domain, and the authentication server rejects account-link and session creation for its user ID.

To revoke an unused invite or remove the redeemed membership, run:

```sh
bun --conditions=react-server scripts/app-review-circle.ts revoke REVIEW-ID
```

Revocation preserves the reviewer's account, other memberships, and posted material. For confidential team use, delete the local credential file when it is no longer needed.

## Local mobile workflow check

Start the disposable backend with `bun run test:fixture`. From `mobile/`, start Metro with `bunx expo start --web --port 8097`. From the repository root, run `bun run test:browser expo-task-proof`. Set `EXPO_FIXTURE_PORT` when running Metro on another port. The test creates a private fixture circle, uploads a JPEG through the Expo interface, approves it from a second account and checks the saved verdict. Phone-width screenshots are written to `artifacts/app-review/`.
