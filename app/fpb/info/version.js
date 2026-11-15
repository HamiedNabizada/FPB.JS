import pkg from '../../../package.json';

/**
 * The version of FPB.js for "About" (033): read from package.json when
 * building, so web app and library (as in the plugin) name the same.
 */
export const VERSION = pkg.version;
