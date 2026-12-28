// Compare built files, including names transformed by mobile packaging tools.
// Run after dist:win, assembleDebug and cap:sync:ios.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const asar=require('@electron/asar'),{execFileSync}=require('node:child_process');
const {version}=require('../package.json');
const base=path.resolve(__dirname,'..');
const file=(...parts)=>path.join(base,...parts);
const read=(...parts)=>fs.readFileSync(file(...parts));
const build=file('release',version,'win-unpacked');
const archive=path.join(build,'resources','app.asar');
function files(dir){
  return fs.readdirSync(file(dir),{recursive:true}).filter(n=>fs.statSync(file(dir,n)).isFile());
}
function checkAPK(){
  // Use ZIP's central directory so Android path rewrites cannot be missed.
  const code=`
from pathlib import Path
import sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as apk:
    for p in Path('www').rglob('*'):
        if p.is_file() and apk.read('assets/public/'+p.relative_to('www').as_posix()) != p.read_bytes():
            raise ValueError('Different APK asset '+str(p))
    if any(n.endswith(('/.env','.enc')) for n in apk.namelist()):
        raise ValueError('Unexpected private state file')
    if apk.testzip() is not None:
        raise ValueError('Invalid APK checksum')
`;
  execFileSync(process.platform==='win32'?'python':'python3',
    ['-c',code,file('release','XC-'+version+'-debug.apk')],{cwd:base,stdio:'inherit',windowsHide:true});
}
function verify(){
  const web=files('www');
  assert.equal(JSON.parse(asar.extractFile(archive,'package.json')).version,version);
  assert(!asar.listPackage(archive).some(n=>n.endsWith('.env')||n.endsWith('.enc')));
  for(const name of ['server.js',...files('electron').map(n=>path.join('electron',n)),...web.map(n=>path.join('www',n))]){
    assert(read(name).equals(asar.extractFile(archive,name)),'Different Windows asset '+name);
  }
  for(const n of web)assert(read('www',n).equals(read('ios/App/App/public',n)),'Different iOS source asset '+n);
  console.log('Verified Electron and iOS sources. Checking the Android archive.');
  checkAPK();
  const master=read('docs/XC-icon-4K.png');
  assert.equal(master.readUInt32BE(16),4096);assert.equal(master.readUInt32BE(20),4096);
  console.log('XC '+version+' verified '+web.length+' web files across Windows, Android and iOS source, plus desktop code and 4096px icon.');
}
verify();
