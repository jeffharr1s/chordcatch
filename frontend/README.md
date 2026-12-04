# ChordCatch frontend

The frontend is an Expo SDK 54 / React Native application using Expo Router.
Routes are in `app/`; reusable UI and API helpers are in `src/`.

From this directory, install with the repository's declared Yarn version and
start the browser preview:

```powershell
corepack yarn install
corepack yarn web
```

For Expo Go on a phone, configure `EXPO_PUBLIC_BACKEND_URL` in `.env` to a
backend URL reachable from that phone, then run:

```powershell
corepack yarn start --tunnel
```

The current web route is a UI preview; recording is disabled on web. Read the
root [README](../README.md) for backend setup, audio limitations, environment
configuration, and test commands.

**Do not run `npm run reset-project` for normal setup.** That script moves the
existing app screens into `app-example` and replaces `app/` with a blank
starter screen.
