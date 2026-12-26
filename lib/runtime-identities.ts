import config from '../config/runtime-identities.json' with { type: 'json' };

export type RuntimeIdentityProfile = 'legacy' | 'transition' | 'separated';
const profiles: RuntimeIdentityProfile[] = ['legacy','transition','separated'];

export function runtimeIdentityProfile():RuntimeIdentityProfile {
    if(!profiles.includes(config.profile as RuntimeIdentityProfile))throw new Error('Invalid AIO-GI runtime identity profile');
    return config.profile as RuntimeIdentityProfile;
}

/** Local development keeps working with the current deployed account until the explicit cutover. */
export function requiredUploadReaders(scope:string,profile=runtimeIdentityProfile()):string[] {
    if(profile==='legacy')return [`user-${config.legacy}`];
    if(profile!=='transition'&&profile!=='separated')throw new Error('Invalid runtime identity profile');
    const readers=profile==='transition'?[config.legacy,config.web]:[config.web];
    // Python reads only actual, ownership- and generation-verified EMT submissions.
    if(scope==='EMT')readers.push(config.analysis);
    return readers.map(email=>`user-${email}`);
}

export function usesDedicatedUploadReaders(){return runtimeIdentityProfile()!=='legacy';}
