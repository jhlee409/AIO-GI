'use client';

import { useEffect, useRef, useState } from 'react';
import { ROSTER_FIELD_DESCRIPTIONS, ROSTER_MAIL_RECEIPT_FIELD } from '@/lib/user-roster';

const defaults = {
    합류일: '', 이름: '', 이메일: '', 비밀번호: '', 병원: '', 직위: '', 년도: '',
    활성상태: 'yes', 교육자: 'no', [ROSTER_MAIL_RECEIPT_FIELD]: 'no',
};
export type RosterFormFields = typeof defaults;

interface Props {
    initial: Partial<RosterFormFields>;
    editing: boolean;
    protectedAccount?: boolean;
    busy: boolean;
    error?: string;
    onCancel: () => void;
    onSubmit: (fields: RosterFormFields) => Promise<void>;
}

export default function RosterEntryForm({ initial, editing, protectedAccount = false, busy, error, onCancel, onSubmit }: Props) {
    const dialog = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        const element = dialog.current;
        element?.showModal();
        return () => element?.close();
    }, []);
    const [fields, setFields] = useState({ ...defaults, ...initial });
    const inputs = ['이름', '이메일', '비밀번호', '병원', '직위', '년도', '합류일'] as const;
    const choices = ['활성상태', '교육자', ROSTER_MAIL_RECEIPT_FIELD] as const;

    return (
        <dialog ref={dialog} aria-labelledby="roster-entry-title"
            onCancel={event => { event.preventDefault(); if (!busy) onCancel(); }}
            className="m-auto w-[min(90vw,720px)] max-h-[90vh] overflow-y-auto rounded-xl border bg-white shadow-xl backdrop:bg-black/50">
        <form className="p-5" onSubmit={event => { event.preventDefault(); if (!busy) void onSubmit(fields); }}>
            <h2 id="roster-entry-title" className="mb-3 font-semibold text-gray-900">{editing ? '사용자 정보 수정' : '사용자 한 줄 추가'}</h2>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                {inputs.map(key => (
                    <label key={key} className="text-sm font-medium text-gray-900">
                        {key}
                        <input className="mt-1 block w-full rounded-md border border-gray-300 px-2 py-1"
                            type={key === '비밀번호' ? 'password' : key === '이메일' ? 'email' : key === '합류일' ? 'date' : 'text'}
                            autoComplete={key === '비밀번호' ? 'new-password' : undefined}
                            minLength={key === '비밀번호' ? 6 : undefined}
                            readOnly={editing && key === '이메일'}
                            required={key !== '합류일' && key !== '년도' && (key !== '비밀번호' || !editing)}
                            placeholder={editing && key === '비밀번호' ? (protectedAccount ? '관리자 인증 계정 보호' : '비워 두면 기존 값 유지') : undefined}
                            title={protectedAccount && key === '비밀번호' ? '관리자 인증 비밀번호는 명단 미러링 대상이 아닙니다.' : ROSTER_FIELD_DESCRIPTIONS[key]}
                            value={fields[key]}
                            disabled={busy || (protectedAccount && key === '비밀번호')}
                            onChange={event => setFields(previous => ({ ...previous, [key]: event.target.value }))} />
                    </label>
                ))}
                {choices.map(key => (
                    <label key={key} className="text-sm font-medium text-gray-900"
                        title={ROSTER_FIELD_DESCRIPTIONS[key]}>
                        {key}
                        <select title={ROSTER_FIELD_DESCRIPTIONS[key]} className="mt-1 block w-full rounded-md border border-gray-300 px-2 py-1"
                            value={fields[key]} disabled={busy}
                            onChange={event => setFields(previous => ({ ...previous, [key]: event.target.value }))}>
                            <option value="yes">예</option>
                            <option value="no">아니오</option>
                        </select>
                    </label>
                ))}
            </div>
            <p className="mt-3 text-sm text-slate-600">합류일은 선택 사항입니다. 비워 두면 최초 명단 등록일을 사용합니다. 그 전에 마감된 모듈은 리포트에서 회색 비활성으로 표시되며 기존 성적은 보존합니다.</p>
            {error && <p role="alert" className="mt-3 rounded bg-red-50 p-2 text-sm text-red-800">{error}</p>}
            <div className="mt-4 flex gap-2">
                <button title={editing ? (protectedAccount ? "수정한 관리자 명단 정보를 저장합니다." : "수정한 명단을 저장합니다. Auth 변경은 미러링에서 반영합니다.") : "새 사용자 정보를 명단에 저장하고 Firebase Auth에 등록합니다."} type="submit" disabled={busy} className="rounded-lg bg-blue-600 px-4 py-2 text-white disabled:opacity-50">
                    {editing ? '명단에 저장' : '명단 저장 및 Auth 등록'}
                </button>
                <button title="입력 창을 닫습니다." type="button" disabled={busy} onClick={onCancel} className="rounded-lg border px-4 py-2 text-gray-900">닫기</button>
            </div>
        </form>
        </dialog>
    );
}
