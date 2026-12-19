/** The platforms a helper is built for, by `${process.platform}-${process.arch}`. */
export const PLATFORMS = ['darwin-arm64', 'darwin-x64', 'linux-arm64', 'linux-x64'] as const;
export type PlatformKey = (typeof PLATFORMS)[number];

export const PACKAGE_NAME = '@lamalibre/lamaste-tls';

/** The npm package that carries the helper for `key`. */
export function platformPackageName(key: PlatformKey): string {
  return `${PACKAGE_NAME}-${key}`;
}

/** This process's platform key, or `null` where no helper is built. */
export function platformKey(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
): PlatformKey | null {
  const key = `${platform}-${arch}`;
  return (PLATFORMS as readonly string[]).includes(key) ? (key as PlatformKey) : null;
}
