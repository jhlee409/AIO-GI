import type { ResultMailStatus } from './simulator-result-mail';

export function resultMailMessage(notification?:ResultMailStatus): string {
    if(!notification||notification.state==='not_planned')return '';
    switch(notification.state){
        case 'sent':return `결과 이메일 발송 완료 (${notification.sentCount}명)`;
        case 'local':return '로컬 시험에서는 실제 이메일을 발송하지 않습니다.';
        case 'needs_review':return '결과 이메일 일부의 전송 확인이 필요합니다. 관리자에게 문의해 주세요.';
        default:return notification.reason==='no_authorized_recipient'?'결과 메일 수신자를 확인 중입니다. 관리자에게 문의해 주세요.':'결과 이메일은 서버에서 자동 발송됩니다. 화면을 닫아도 계속 처리됩니다.';
    }
}
