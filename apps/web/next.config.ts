import type { NextConfig } from 'next';
import { createMDX } from 'fumadocs-mdx/next';
import { CONTENT_SECURITY_POLICY } from './src/securityHeaders';

const config: NextConfig = {
  poweredByHeader: false,
  // A verification build writes to its own folder, so it never touches the one the dev server is using.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  async headers() {
    return [{ source: '/:path*', headers: [{ key: 'Content-Security-Policy', value: CONTENT_SECURITY_POLICY }] }];
  },
};

const withMDX = createMDX();

export default withMDX(config);
