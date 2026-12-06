import { notFound, redirect } from 'next/navigation';
import { localPblDirectory } from '@/lib/pbl-f2-publication';

export const dynamic = 'force-dynamic';

export default function Page() {
    if (!localPblDirectory()) notFound();
    redirect('/pbl-preview/02');
}
