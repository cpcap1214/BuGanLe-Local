import fs from 'node:fs';
import {createRequire} from 'node:module';
const require=createRequire(new URL('../Website/package.json',import.meta.url));
const ts=require('typescript');
for(const name of ['recommendation','job_search','resume_recommendation']){
 const src=fs.readFileSync(new URL(`../supabase/functions/_shared/${name}.ts`,import.meta.url),'utf8');
 const out=ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022}}).outputText.replaceAll('.ts"','.mjs"');
 fs.writeFileSync(new URL(`../recommendation-runtime/${name}.mjs`,import.meta.url),out);
}
