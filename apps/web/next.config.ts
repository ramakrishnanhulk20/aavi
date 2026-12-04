import type { NextConfig } from 'next';
import { createMDX } from 'fumadocs-mdx/next';

const config: NextConfig = {
  poweredByHeader: false,
  // A verification build writes to its own folder, so it never touches the one the dev server is using.
  distDir: process.env.NEXT_DIST_DIR || '.next',
};

const withMDX = createMDX();

export default withMDX(config);
