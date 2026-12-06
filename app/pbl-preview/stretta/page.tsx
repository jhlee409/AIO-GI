import { notFound } from 'next/navigation';
import { StrettaPreview } from './StrettaPreview';

export const dynamic = 'force-dynamic';

export default function Page() {
    if (process.env.NODE_ENV !== 'development' || !process.env.PBL_STRETTA_SOURCE_DIR) notFound();
    return <StrettaPreview />;
}
