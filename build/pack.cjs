const { packager } = require('@electron/packager');
(async () => {
  const paths = await packager({
    dir: process.env.PJ_SRC || require('path').join(__dirname, '..'), out: '/tmp/build/out', overwrite: true,
    platform: process.argv[2] || 'darwin', arch: process.argv[3] || 'arm64', electronVersion: '45.6.1',
    name: 'Paper Javis', executableName: 'Paper Javis', appBundleId: 'com.paperjavis.app',
    appCategoryType: 'public.app-category.productivity', appVersion: '1.0.0', buildVersion: '1',
    appCopyright: 'Paper Javis', icon: (process.argv[2]==='win32'?undefined:'/tmp/icon/icon.icns'), asar: true, prune: true, quiet: false,
    extendInfo: { NSHumanReadableCopyright: 'Paper Javis' },
  });
  console.log(paths);
})().catch(e => { console.error(e); process.exit(1); });
