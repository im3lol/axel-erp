import {state} from '../core.js';
import{routeParams}from'../components/links.js';
import {table} from './table.js';
export async function finance(root,name){const params=routeParams();return table(root,name,{entry:false,extra:name==='monthly'?{}:{from:params.get('from')||state.from,to:params.get('to')||state.to,...(name==='report-details'?{report:params.get('report'),metric:params.get('metric')}:{})}});}
