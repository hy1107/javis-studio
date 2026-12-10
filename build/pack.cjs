// 用法：npm i -D @electron/packager 之後 node build/pack.cjs darwin arm64
const { packager } = require('@electron/packager');
(async () => {
  const paths = await packager({
    dir: process.env.PJ_SRC || require('path').join(__dirname, '..'), out: require('path').join(__dirname, '..', 'out'), overwrite: true,
    platform: process.argv[2] || 'darwin', arch: process.argv[3] || 'arm64', electronVersion: '45.6.1',
    name: 'Javis Studio', executableName: 'Javis Studio', appBundleId: 'com.javisstudio.app',
    appCategoryType: 'public.app-category.productivity', appVersion: '1.11.0', buildVersion: '1',
    appCopyright: 'Javis Studio', icon: (process.argv[2]==='win32'?undefined:require('path').join(__dirname, 'icon.icns')), asar: true, prune: true, ignore: [/^\/build($|\/)/, /^\/out($|\/)/, /^\/\.git/, /^\/README\.md$/], quiet: false,
    extendInfo: { NSHumanReadableCopyright: 'Javis Studio' },
  });
  console.log(paths);
})().catch(e => { console.error(e); process.exit(1); });
