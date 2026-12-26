import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const profiles=['legacy','transition','separated'];
const accountLine=/^([ \t]*_RUNTIME_SERVICE_ACCOUNT:[ \t]*)\S+[ \t]*\r?$/m;

/** Generate a matched local source profile and deployment settings without cloud access. */
export function renderRuntimeProfile(config,firebase,cloudbuild,profile){
    if(!profiles.includes(profile))throw new Error('Choose legacy, transition or separated');
    const next=structuredClone(firebase);
    const site=next.hosting.find(item=>item.site===config.project);
    if(!site?.frameworksBackend)throw new Error('Existing Hosting frameworksBackend not found');
    if(profile==='legacy')delete site.frameworksBackend.serviceAccount;
    else site.frameworksBackend.serviceAccount=config.web;
    if((cloudbuild.match(/^[ \t]*_RUNTIME_SERVICE_ACCOUNT:/gm)??[]).length!==1||!accountLine.test(cloudbuild))throw new Error('Cloud Build identity substitution is missing or ambiguous');
    const analysisAccount=profile==='legacy'?config.legacy:config.analysis;
    const nextBuild=cloudbuild.replace(accountLine,(_,prefix)=>`${prefix}${analysisAccount}`);
    return {config:{...config,profile},firebase:next,cloudbuild:nextBuild,webAccount:profile==='legacy'?config.legacy:config.web,analysisAccount};
}

export function main(args=process.argv.slice(2),directory=root){
    let profile='',apply=false;
    for(let index=0;index<args.length;index++){
        if(args[index]==='--profile')profile=args[++index]??'';
        else if(args[index]==='--apply-local')apply=true;
        else throw new Error(`Unknown option: ${args[index]}`);
    }
    const files=['config/runtime-identities.json','firebase.json','python-server/cloudbuild.yaml'].map(name=>path.join(directory,name));
    const originals=files.map(file=>fs.readFileSync(file,'utf8'));
    const config=JSON.parse(originals[0]),firebase=JSON.parse(originals[1]);
    const selected=renderRuntimeProfile(config,firebase,originals[2],profile);
    if(apply){
        if(config.profile==='legacy'&&profile==='separated')throw new Error('Select transition first to preserve existing uploads during the service handover.');
        const replacements=[JSON.stringify(selected.config,null,2)+'\n',JSON.stringify(selected.firebase,null,4)+'\n',selected.cloudbuild];
        const written=[];
        try{for(let i=0;i<files.length;i++){written.push(i);fs.writeFileSync(files[i],replacements[i]);}}
        catch(error){for(const i of written)fs.writeFileSync(files[i],originals[i]);throw error;}
    }
    console.log(JSON.stringify({dryRun:!apply,previousProfile:config.profile,profile,webAccount:selected.webAccount,analysisAccount:selected.analysisAccount,deploy:false},null,2));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){try{main();}catch(error){console.error(error.message);process.exitCode=1;}}
