// 用法：npm i -D resedit pe-library 之後 node build/seticon.cjs "out/Javis Studio-win32-x64/Javis Studio.exe"
const fs = require('fs'); const ResEdit = require('resedit'); const PE = require('pe-library');
const exePath = process.argv[2];
const exe = PE.NtExecutable.from(fs.readFileSync(exePath), { ignoreCert: true });
const res = PE.NtExecutableResource.from(exe);
const ico = ResEdit.Data.IconFile.from(fs.readFileSync(require('path').join(__dirname, 'icon.ico')));
const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
const gid = groups.length ? groups[0].id : 1, lang = groups.length ? groups[0].lang : 1033;
ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, gid, lang, ico.icons.map(i => i.data));
const vi = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0];
if (vi) {
  const l = { lang: 1033, codepage: 1200 };
  vi.setStringValues(l, { ProductName: 'Javis Studio', FileDescription: 'Javis Studio', CompanyName: 'Javis Studio', OriginalFilename: 'Javis Studio.exe', InternalName: 'Javis Studio', LegalCopyright: 'Javis Studio' });
  const version = require('../package.json').version.split('-')[0].split('.').map(Number);
  vi.setFileVersion(...version, 0, 1033); vi.setProductVersion(...version, 0, 1033);
  vi.outputToResourceEntries(res.entries);
}
res.outputResource(exe);
fs.writeFileSync(exePath, Buffer.from(exe.generate()));
console.log('icon+version set');
