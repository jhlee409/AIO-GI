import {isInstitutionHospital} from './institution-match.ts';
export function filterSubmittedVideos<T extends {hospital:string;name?:string;ownerEmail?:string}>(videos:T[],hospital:string,name:string) {
    return videos.filter(video=>(!hospital||isInstitutionHospital(hospital,video.hospital))&&(!name||video.name===name||video.ownerEmail===name));
}