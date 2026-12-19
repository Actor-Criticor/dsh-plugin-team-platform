/**
 * platform 统一导出。
 * 这是全仓唯一允许直接接触 node:fs / os / child_process 的地方（含本目录内部）。
 */
export * from './path.js';
export * from './encoding.js';
export * from './file.js';
export * from './process.js';
export * from './clock.js';
export * from './net.js';

export const PLATFORM_NAME = (()         => {
  if (process.platform === 'win32') return 'windows';
  if (process.platform === 'darwin') return 'macos';
  return process.platform;
})();
