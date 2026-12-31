let isOn = (): boolean => false;

/** For the player (W2): how the rest of the app knows whether something can be heard now. */
export const soundIsOn = (says: () => boolean): void => void (isOn = says);

/** Nothing may load the page anew then (LSN-12). */
export const isPlaying = (): boolean => isOn();
