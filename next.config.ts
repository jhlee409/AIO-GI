import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";
import path from "path";

const nextConfig: NextConfig = {
  // Keep optional native WebSocket modules resolved by Node.js.
  serverExternalPackages: ["ws"],
  async redirects() {
    return [{
      source: '/courses/:category(advanced|advanced-f2)/pbl-f2-:caseNumber(0[1-9]|1[0-4])',
      destination: '/courses/advanced?selectedItem=problem-oriented-learning&pblCase=:caseNumber',
      permanent: false,
    }];
  },
  typescript: {
    ignoreBuildErrors: false,
  },
  eslint: {
    // eslint-config-next 15 runs during `next build`; this repo has many pre-existing lint issues.
    ignoreDuringBuilds: true,
  },
  // Fix Next.js workspace root detection issue
  // This ensures Next.js uses the correct root directory for node_modules resolution
  outputFileTracingRoot: path.join(__dirname),
  // Increase body size limit for file uploads (EMT videos and images can be large)
  experimental: {
    serverActions: {
      bodySizeLimit: '250mb',
    },
  },
  // Fix Windows/OneDrive symlink issues
  // outputFileTracingIncludes 제거 - Next.js가 자동으로 필요한 파일만 추적
  // 이 설정이 메모리 과다 사용의 주요 원인이므로 제거
  // outputFileTracingIncludes: {
  //   '/**/*': ['./**/*'],
  // },
  // Disable symlink resolution for Windows compatibility
  webpack: (config) => {
    if (process.platform === 'win32') {
      config.resolve.symlinks = false;
    }

    return config;
  },
};

export default function config(phase: string): NextConfig {
  // Keep a running development server independent of the Firebase production build.
  return { ...nextConfig, distDir: phase === PHASE_DEVELOPMENT_SERVER ? ".next-dev" : ".next" };
}
