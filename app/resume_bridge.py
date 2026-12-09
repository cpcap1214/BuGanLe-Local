"""Run the original resume engine; replace only the external identity boundary."""
import sys,os,importlib.util
from .db import ROOT
service_dir=ROOT/'Website/resume-service'
os.environ.setdefault('RESUME_MODE','local')
os.environ.setdefault('RESUME_DATA_DIR',str(ROOT/'resume-data'))
os.environ.setdefault('BUGANLE_LOCAL','1')
sys.path.insert(0,str(service_dir))
spec=importlib.util.spec_from_file_location('buganle_resume_api',service_dir/'app.py')
module=importlib.util.module_from_spec(spec);sys.modules[spec.name]=module;spec.loader.exec_module(module)
service=module.app
class Forward:
 async def __call__(self,scope,receive,send):
  scope=dict(scope);scope['root_path']=''
  await service(scope,receive,send)
