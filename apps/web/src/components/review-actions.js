import {esc,fmt} from '../core.js';
export function renderReviewActions(actions){
 return actions?.length?'<section class="review-actions" aria-label="نواقص هذا التقرير">'+actions.map(a=>`<a class="review-action" href="${esc(a.href)}"><span class="review-action-count">${fmt(a.count)}</span><span><strong>${esc(a.label)}</strong><small>${esc(a.description)}</small></span><span class="review-action-open">فتح الحالات ←</span></a>`).join('')+'</section>':'';
}
