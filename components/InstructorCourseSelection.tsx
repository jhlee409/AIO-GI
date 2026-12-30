import type { Dispatch, SetStateAction } from 'react';

const f2CategoryOrder = [
    ['egd lesion dx f2'],
    ['eus', '진단 eus 강의'],
    ['pbl f2'],
];

function f2CategoryIndex(course: string) {
    const normalized = course.trim().toLowerCase().replace(/\s+/g, ' ');
    return f2CategoryOrder.findIndex(names => names.includes(normalized));
}

export function groupInstructorCourses(courses: string[]) {
    return [
        { id: 'general', courses: courses.filter(course => f2CategoryIndex(course) < 0) },
        {
            id: 'f2',
            courses: f2CategoryOrder.flatMap((_, index) => courses.filter(course => f2CategoryIndex(course) === index)),
        },
    ];
}

export function setCourseGroupSelection(previous: ReadonlySet<string>, courses: string[], checked: boolean) {
    const next = new Set(previous);
    for (const course of courses) {
        if (checked) next.add(course);
        else next.delete(course);
    }
    return next;
}

interface Props {
    courses: string[];
    selectedCourses: ReadonlySet<string>;
    setSelectedCourses: Dispatch<SetStateAction<Set<string>>>;
}

const checkboxClass = 'w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500';

export default function InstructorCourseSelection({ courses, selectedCourses, setSelectedCourses }: Props) {
    return (
        <div className="border border-gray-300 rounded-lg p-4">
            <h3 className="text-lg font-semibold text-gray-900 mb-3">교육 과정</h3>
            {groupInstructorCourses(courses).map(group => {
                const isF2 = group.id === 'f2';
                const allSelected = group.courses.length > 0 && group.courses.every(course => selectedCourses.has(course));
                return (
                    <div key={group.id} className={isF2 ? 'border-t border-gray-300 mt-4 pt-3' : undefined}>
                        {isF2 && <h4 className="font-semibold text-gray-900 mb-2">F2</h4>}
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                            <label className="flex items-center space-x-2 cursor-pointer">
                                <input
                                    type="checkbox"
                                    aria-label={isF2 ? 'F2 전체 선택' : '상단 교육 과정 전체 선택'}
                                    checked={allSelected}
                                    disabled={group.courses.length === 0}
                                    onChange={event => {
                                        const checked = event.currentTarget.checked;
                                        setSelectedCourses(previous => setCourseGroupSelection(previous, group.courses, checked));
                                    }}
                                    className={checkboxClass}
                                />
                                <span className="text-gray-700">all</span>
                            </label>
                            {group.courses.map(course => (
                                <label key={course} className="flex items-center space-x-2 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={selectedCourses.has(course)}
                                        onChange={event => {
                                            const checked = event.currentTarget.checked;
                                            setSelectedCourses(previous => setCourseGroupSelection(previous, [course], checked));
                                        }}
                                        className={checkboxClass}
                                    />
                                    <span className="text-gray-700">{course === 'AI Hx. taking training' ? 'AI Hx. taking training (CPX)' : course}</span>
                                </label>
                            ))}
                        </div>
                    </div>
                );
            })}
        </div>
    );
}
