"""Assemble reusable rig deliverables. Exclude raw imports, session data, backups and temporary files."""
from pathlib import Path
from zipfile import ZipFile,ZIP_DEFLATED
import json,hashlib
base=Path('release/IronRig')
out=base.parent/'XC-IronRig-0.17.0.zip'
manifest=json.loads((base/'actions.json').read_text())
files=[base/f for f in ['XC-Animator.blend','XC-Suit.glb','XC-Animated.glb','XC-Deform.fbx',
    'README.md','actions.json','inspection.json','verified.json','three-check.json','XC-Motion.png']]
files.extend(base/'Clips'/(name+'.glb') for name in manifest)
assert len(manifest)==106 and json.loads((base/'three-check.json').read_text())['uniqueSampleSets']==106
sources=['iron-actions.json','iron-snap.py','iron-artist.py','iron-inspect.py','iron-check.py','iron_rig.py','iron_motion.py','rig-suit.py','check-iron.mjs','check-suit.cjs','pack-iron.py']
checks={}
with ZipFile(out,'w',ZIP_DEFLATED,compresslevel=2) as archive:
    for src in files+[Path('tools')/p for p in sources]:
        rel=src.relative_to(base).as_posix() if src.is_relative_to(base) else src.as_posix()
        content=src.read_bytes()
        checks[rel]=hashlib.sha256(content).hexdigest()
        archive.writestr(rel,content)
    archive.writestr('SHA256SUMS.txt',''.join(f'{k}  {n}\n' for n,k in checks.items()))
with ZipFile(out) as archive:
    for n,k in checks.items():assert hashlib.sha256(archive.read(n)).hexdigest()==k
    print('Verified',len(checks),'files,',out.stat().st_size,'bytes')
