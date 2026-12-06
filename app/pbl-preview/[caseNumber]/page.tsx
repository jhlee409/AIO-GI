import { notFound } from 'next/navigation';
import { localPblDirectory, resolvePblCase } from '@/lib/pbl-f2-publication';
import { PblPreview } from '../PblPreview';

export const dynamic = 'force-dynamic';

export default async function Page({ params }: { params: Promise<{ caseNumber: string }> }) {
    const local = localPblDirectory();
    if (!local) notFound();
    const result = await resolvePblCase((await params).caseNumber, local);
    if (!result) notFound();
    return <PblPreview {...result} />;
}
