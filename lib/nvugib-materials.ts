/** The original lecture titles are the keys used by the F1 watch-time report. */
export const NVUGIB_OVERVIEW_LECTURES = [
    { id: 'Fundamentals_of_NVUGIB_Management', title: '내과전공의를 위한 NVUGIB Mx의 기초', requiresIntro: false },
    { id: 'NVUGIB_overview', title: 'NVUGIB 총론 강의', requiresIntro: true },
] as const;

export type NvugibOverviewLecture = typeof NVUGIB_OVERVIEW_LECTURES[number];
