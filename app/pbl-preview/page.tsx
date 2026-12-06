import { notFound } from 'next/navigation';
import { PblCaseCatalog } from '@/components/pbl/PblCaseCatalog';
import { localPblDirectory } from '@/lib/pbl-f2-publication';

export const dynamic = 'force-dynamic';

export default function Page() {
    if (!localPblDirectory()) notFound();
    return <main className="min-h-screen bg-slate-100 p-4 sm:p-8"><PblCaseCatalog preview canManage /></main>;
}
