/** Teacher / student test board: a chip in the evaluation panel asks the
 *  live Smartboard to place that value in the sensor cell. */
export const PLACE_FLOATING_TOKEN = "mathgpl:place-floating-token";

export const requestPlaceFloatingToken = (token: string): void => {
  const value = String(token ?? "").trim();
  if (!value || typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(PLACE_FLOATING_TOKEN, { detail: { token: value } }));
};

export const onPlaceFloatingToken = (handler: (token: string) => void): (() => void) => {
  if (typeof window === "undefined") return () => {};
  const listener = (event: Event) => {
    const token = String((event as CustomEvent<{ token?: string }>).detail?.token ?? "").trim();
    if (token) handler(token);
  };
  window.addEventListener(PLACE_FLOATING_TOKEN, listener);
  return () => window.removeEventListener(PLACE_FLOATING_TOKEN, listener);
};
