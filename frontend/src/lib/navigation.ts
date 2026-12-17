import type { Href } from "expo-router";

type BackRouter = {
  canGoBack: () => boolean;
  back: () => void;
  replace: (href: Href) => void;
};

// router.back() does nothing when a screen was opened directly (a browser
// reload or a pasted URL leaves no earlier screen in history), so fall back
// to the screen's natural parent instead of leaving the user stuck.
export function goBack(router: BackRouter, fallback: Href): void {
  if (router.canGoBack()) router.back();
  else router.replace(fallback);
}
