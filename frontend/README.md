# ChordCatch frontend

The frontend is an Expo SDK 58 / React Native application using Expo Router.
Routes are in `app/`; reusable UI and API helpers are in `src/`.

From this directory, install with the repository's declared Yarn version and
start the browser preview:

```powershell
corepack yarn install
corepack yarn web
```

The lockfile temporarily overrides Expo fingerprint's minimatch to 11.0.10 to
address security advisories. Yarn warns because Expo currently requests
minimatch 10; remove the override when Expo supports a patched version.

For Expo Go on a phone, configure `EXPO_PUBLIC_BACKEND_URL` in `.env` to a
backend URL reachable from that phone, keep the phone and computer on the same
local network, and run:

```powershell
corepack yarn start --lan
```

The current web route is a UI preview; recording is disabled on web. Read the
root [README](../README.md) for backend setup, audio limitations, environment
configuration, upload recovery limitations, storage retention, and test
commands. The updated backend is required for safe mobile uploads.

**Do not run `npm run reset-project` for normal setup.** That script moves the
existing app screens into `app-example` and replaces `app/` with a blank
starter screen.
