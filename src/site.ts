import site from '../site.json';

/** Name, address, repository and contact of the site: one place, shared with the build scripts (site.json). */
export const SITE = site;

/** Where readers send corrections and suggestions. Shown in the About window and at the foot of the index. */
export const CONTACT_EMAIL = site.contact;

/** Version of the site, from package.json (set at build time in vite.config.ts). */
export const VERSION: string = __APP_VERSION__;
