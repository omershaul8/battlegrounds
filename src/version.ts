declare const __APP_VERSION__: string;

/** Site version, "1.<commit count>", worked out at build time (see vite.config.ts). */
export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '1.0';
