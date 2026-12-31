'use client';
import {useEffect} from 'react';
import type {User} from 'firebase/auth';
import {auth} from '@/lib/firebase-client';
import {clientIncidentAsset} from '@/lib/client-incident-policy';
import {createClientOperationsReporter,setClientOperationsReporter} from '@/lib/client-operations-reporter';
export default function ClientOperationsMonitor({user}:{user:User|null}) {
    useEffect(()=>{
        if(!user||new URLSearchParams(window.location.search).get('readOnly')==='1')return;
        let storage:Storage|undefined;try{storage=window.localStorage;}catch{}
        const reporter=createClientOperationsReporter({owner:user.uid,storage,readOnly:()=>new URLSearchParams(window.location.search).get('readOnly')==='1',route:()=>window.location.pathname,online:()=>navigator.onLine,
            send:async report=>{
                const token=await user.getIdToken();
                if(auth?.currentUser?.uid!==user.uid)return 403;
                if(new URLSearchParams(window.location.search).get('readOnly')==='1')return 0;
                return (await fetch('/api/operations/client-incidents',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify(report),signal:AbortSignal.timeout(3000),keepalive:true})).status;
            }});
        setClientOperationsReporter(reporter);
        const error=(event:Event)=>{
            if(event instanceof ErrorEvent){
                const asset=clientIncidentAsset(event.filename,window.location.origin);
                if(event.filename&&!asset)return; // Browser extensions and third-party scripts are outside the app.
                reporter.report(event.error??event.message,{source:'runtime',asset,line:event.lineno,column:event.colno});
            }else if(event.target instanceof HTMLScriptElement||event.target instanceof HTMLLinkElement){
                const asset=clientIncidentAsset(event.target instanceof HTMLScriptElement?event.target.src:event.target.href,window.location.origin);
                if(asset)reporter.report(undefined,{source:'resource',asset});
            }
        };
        const rejection=(event:PromiseRejectionEvent)=>reporter.report(event.reason,{source:'promise'});
        const flush=()=>{void reporter.flush();};
        window.addEventListener('error',error,true);window.addEventListener('unhandledrejection',rejection);window.addEventListener('online',flush);
        const timer=window.setInterval(flush,30000);flush();
        return()=>{window.clearInterval(timer);window.removeEventListener('error',error,true);window.removeEventListener('unhandledrejection',rejection);window.removeEventListener('online',flush);setClientOperationsReporter(undefined);reporter.dispose();};
    },[user]);
    return null;
}
