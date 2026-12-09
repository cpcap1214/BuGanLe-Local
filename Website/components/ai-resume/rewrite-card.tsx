import { Check, Sparkles } from 'lucide-react';
import './rewrite-card.css';

/* HTML recreation of the single-line rewrite panel: same directions, labels and buttons. */
export function RewriteCard() {
  return (
    <div className="st-batch ai-rewrite">
      <p className="st-sr">示意：選一行經歷，AI 依職缺提出改寫建議，你決定採用建議或保留原文。</p>
      <div aria-hidden="true">
        <div className="st-batch-head">
          <strong>
            <Sparkles size={15} /> AI 優化這一行
          </strong>
        </div>
        <div className="ai-rewrite-modes">
          <span data-on>依職缺調整</span>
          <span>文字精簡</span>
          <span>強化成果表達</span>
        </div>
        <div className="ai-rewrite-box">
          <small>原文</small>
          <p>Built a job board with Python and PostgreSQL. Created REST endpoints for searching and saving jobs.</p>
        </div>
        <div className="ai-rewrite-box ai-rewrite-new">
          <small>AI 建議</small>
          <p>Developed Python REST APIs backed by PostgreSQL to support job search and saved-job workflows.</p>
        </div>
        <p className="ai-rewrite-note">僅使用已提供的成果與數字。</p>
        <div className="ai-rewrite-actions">
          <span className="st-batch-zip">
            <Check size={14} /> 採用建議
          </span>
          <span className="ai-rewrite-keep">保留原文</span>
        </div>
      </div>
    </div>
  );
}
