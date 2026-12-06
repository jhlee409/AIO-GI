'use client';

import { useAuth } from '@/components/AuthProvider';
import CustomVideoPlayer from '@/components/viewers/CustomVideoPlayer';
import { useUserProfile } from '@/lib/hooks/useUserProfile';
import { GENERAL_VIDEO_REPORT_CATEGORY } from '@/lib/report-watch-time';

export default function VideoViewer({ url, contentId }: { url: string; contentId: string }) {
    const { user } = useAuth();
    const { userInfo } = useUserProfile();

    return (
        <CustomVideoPlayer
            videoUrl={url}
            videoTitle={contentId}
            category={GENERAL_VIDEO_REPORT_CATEGORY}
            userEmail={user?.email}
            userName={userInfo?.name}
            userPosition={userInfo?.position}
            userHospital={userInfo?.hospital}
            inline
        />
    );
}
