export const pblCaseNumber = /^(?:0[1-9]|[1-9]\d)$/;

export function pblSourceNumber(folder: string) {
    return /^PBL_amc_F2_(0[1-9]|[1-9]\d)_[^/\\]+$/i.exec(folder)?.[1];
}

export function isPblWorkbook(name: string, number: string) {
    return name.toLowerCase().startsWith('pbl_amc_f2_' + number + '_') &&
        /^PBL_amc_F2_\d{2}_[^/\\]+\.xlsx$/i.test(name);
}
