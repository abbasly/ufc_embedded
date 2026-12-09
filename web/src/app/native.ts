// Whether the site is running inside the iPhone app (a separate repo, ufc_embedded_ios: the site
// in a Capacitor shell). The shell puts a `Capacitor` object on the page, so no Capacitor code is
// needed here: the website itself never has it.

export const inNativeApp = (): boolean =>
  typeof window !== "undefined" &&
  !!(window as Window & { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.();
