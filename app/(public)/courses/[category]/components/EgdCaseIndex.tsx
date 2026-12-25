import { Search, X } from 'lucide-react';
import { displayEgdMonthCode } from '@/lib/egd-completion';

interface Props {
    cases: string[];
    total: number;
    query: string;
    busy: boolean;
    canComplete: boolean;
    onQuery: (value: string) => void;
    onOpen: (name: string) => void;
}

export default function EgdCaseIndex({ cases, total, query, busy, canComplete, onQuery, onOpen }: Props) {
    return <>
        <div className="mb-5 flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-700">
                <Search aria-hidden="true" className="size-4 shrink-0" />
                <input type="text" inputMode="search" aria-label="증례 코드 검색" title="현재 학습 월의 코드명으로 검색합니다." value={query} onChange={event => onQuery(event.target.value)}
                    placeholder="증례 코드 검색" className="min-w-0 w-40 bg-transparent outline-offset-2 sm:w-56" />
                {query && <button type="button" onClick={() => onQuery('')} aria-label="검색 지우기"
                    className="rounded p-1 hover:bg-slate-100"><X aria-hidden="true" className="size-4" /></button>}
            </div>
            <span className="text-sm font-medium text-slate-700" role="status">{cases.length}/{total}개</span>
        </div>
        {cases.length ? (
            <div className="mb-8 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
                {cases.map(name => <button key={name} type="button" title={canComplete ? '현재 월 증례를 열고 진행 버튼을 누르면 학습 실적에 반영됩니다.' : '증례의 질문과 답변을 확인할 수 있으며 수료 실적은 기록하지 않습니다.'} disabled={busy}
                    onClick={event => { event.stopPropagation(); onOpen(name); }}
                    className="rounded-lg border border-blue-600 bg-blue-600 p-6 text-left text-xl font-semibold text-white shadow-sm hover:bg-blue-700 disabled:cursor-wait disabled:opacity-70">
                    {displayEgdMonthCode(name)}
                </button>)}
            </div>
        ) : <p className="py-12 text-center text-slate-600">{total ? '검색에 일치하는 증례가 없습니다.' : '게시된 증례가 없습니다.'}</p>}
    </>;
}
