import{state}from'../core.js';
export function scopedHref(page,extra={},account=state.account?.id||'all'){
 return '#'+page+'?'+new URLSearchParams({workspace:state.workspace.id,account,...extra});
}
export function reportHref(report,metric,account=state.account?.id||'all',from=state.from,to=state.to){return scopedHref('report-details',{report,metric,from,to},account);}
export function filteredHref(page,rules){return scopedHref(page,{filters:JSON.stringify({match:'all',rules})});}
