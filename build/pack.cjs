// 用法：npm install 之後 node build/pack.cjs darwin arm64
const path = require('node:path');
const { packager } = require('@electron/packager');
(async () => {
  const dir = path.resolve(process.env.PJ_SRC || path.join(__dirname, '..'));
  const { build } = await import('vite');
  await build({ root: dir, configFile: path.join(dir, 'vite.config.mjs') });
  const paths = await packager({
    dir, out: path.join(__dirname, '..', 'out'), overwrite: true,
    platform: process.argv[2] || 'darwin', arch: process.argv[3] || 'arm64', electronVersion: '45.6.1',
    name: 'Javis Studio', executableName: 'Javis Studio', appBundleId: 'com.javisstudio.app',
    appCategoryType: 'public.app-category.productivity', appVersion: '1.12.0', buildVersion: '1',
    appCopyright: 'Javis Studio',
    icon: process.argv[2] === 'win32' ? undefined : path.join(__dirname, 'icon.icns'),
    asar: true,
    prune: true,
    ignore: [
      /^\/tests($|\/)/, /^\/src\/renderer($|\/)/, /^\/vite\.config\.mjs$/,
      /^\/build($|\/)/, /^\/out($|\/)/, /^\/\.git/, /^\/README\.md$/,
    ],
    quiet: false,
    extendInfo: { NSHumanReadableCopyright: 'Javis Studio' },
  });
  console.log(paths);
})().catch(e => { console.error(e); process.exit(1); });
