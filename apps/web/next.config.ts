import type { NextConfig } from 'next';

const config: NextConfig = {
  poweredByHeader: false,
  // A verification build writes to its own folder, so it never touches the one the dev server is using.
  distDir: process.env.NEXT_DIST_DIR || '.next',
};

export default config;
