import assert from 'node:assert/strict';
import test from 'node:test';
import { isInstitutionHospital } from '../lib/institution-match.ts';

test('isInstitutionHospital matches exact names and configured hospital aliases', () => {
    assert.equal(isInstitutionHospital('AMC', '서울아산병원'), true);
    assert.equal(isInstitutionHospital('Asan Medical Center', '아산병원'), true);
    assert.equal(isInstitutionHospital('세브란스', '신촌세브란스'), true);
    assert.equal(isInstitutionHospital('한림대성심병원', '한림대평촌성심'), true);
    assert.equal(isInstitutionHospital('AMC', '세브란스'), false);
    assert.equal(isInstitutionHospital('서울대학교병원', '서울대학교병원'), true);
});
