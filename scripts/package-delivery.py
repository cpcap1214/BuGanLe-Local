"""Build a source delivery with prebuilt web assets; exclude credentials and private state."""
from pathlib import Path
import os,zipfile,json,hashlib
root=Path(__file__).resolve().parents[1];target=root.parent/'BuGanLe-Local-delivery.zip';temp=target.with_suffix('.tmp.zip')
excluded={'node_modules','.git','.venv','.runtime','__pycache__','backups','resume-data','.DS_Store'}
evidence={'api-verification.json','ai-env-verification.json','full-site-api-verification.json','full-site-browser-verification.json','full-site-persistence-verification.json','full-site-route-verification.json','full-site-template-verification.json','original-ui-source-comparison.json','index-usage-verification.json','global-index-verification.json'}
secrets=[]
for line in (root/'.env').read_text().splitlines() if (root/'.env').exists() else []:
 if '=' in line:
  name,value=line.split('=',1)
  if 'KEY' in name and len(value.strip())>12:secrets.append(value.strip().encode())
files=[]
for base,dirs,names in os.walk(root):
 rel=Path(base).relative_to(root)
 dirs[:]=[d for d in dirs if d not in excluded and not (rel==Path('Website') and d in {'dist','outputs','work'}) and not (rel==Path('Website/public') and d=='email')]
 for name in names:
  p=Path(base)/name;r=p.relative_to(root)
  if name in excluded or name.endswith(('.pyc','.tsbuildinfo')):continue
  if name.startswith('.env') and r!=Path('.env.example'):continue
  if r.parts[0]=='artifacts' and name not in evidence:continue
  if p.is_symlink():continue
  data=p.read_bytes()
  assert not any(secret in data for secret in secrets),f'Credential found in {r}'
  files.append((p,r))
with zipfile.ZipFile(temp,'w',zipfile.ZIP_DEFLATED,compresslevel=6) as z:
 for p,r in files:z.write(p,'BuGanLe-Local/'+str(r))
with zipfile.ZipFile(temp) as z:
 assert z.testzip() is None
 names=set(z.namelist());prefix='BuGanLe-Local/'
 for required in ['Dockerfile','compose.yaml','requirements.txt','app/main.py','web-dist/index.html','web-dist/app.html','Website/resume-service/app.py','recommendation-runtime/rank.mjs','.env.example','README.md','start.sh']:
  assert prefix+required in names,required
 assert prefix+'.env' not in names
 assert not any('/node_modules/' in n or '/backups/' in n or '/.runtime/' in n for n in names)
 for n in names:
  assert not any(secret in z.read(n) for secret in secrets),f'Credential in archive: {n}'
os.replace(temp,target)
proof={'archive':str(target),'bytes':target.stat().st_size,'files':len(files),'sha256':hashlib.sha256(target.read_bytes()).hexdigest(),'credentials_excluded':True,'required_runtime_files_present':True}
(root/'artifacts/delivery-verification.json').write_text(json.dumps(proof,indent=2));print(json.dumps(proof,indent=2))
