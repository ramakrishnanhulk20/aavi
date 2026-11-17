import { fileURLToPath } from 'node:url';

// Tests run from test/helpers/, two levels below the package folder.
export const PACKAGE_FOLDER = fileURLToPath(new URL('../..', import.meta.url));
